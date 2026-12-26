import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';

export interface ParteSubida {
  numero: number;
  etiqueta: string;
  tamano: number;
}

export interface ObjetoLeido {
  cuerpo: Readable;
  tipo: string;
  tamano: number;
  /** Encabezado Content-Range cuando se pidió solo un trozo. */
  rango?: string;
}

/** Almacenamiento de objetos. Todo lo que sube un usuario pasa por aquí. */
export interface Almacen {
  preparar(): Promise<void>;
  guardar(clave: string, cuerpo: Buffer, tipo: string): Promise<void>;
  guardarArchivo(clave: string, ruta: string, tipo: string): Promise<number>;
  leer(clave: string, rango?: string): Promise<ObjetoLeido>;
  descargar(clave: string, ruta: string): Promise<void>;
  tamano(clave: string): Promise<number>;
  copiar(origen: string, destino: string): Promise<void>;
  borrar(claves: string[]): Promise<void>;
  enlaceDirecto(clave: string): Promise<string>;
  iniciarPartes(clave: string, tipo: string): Promise<string>;
  subirParte(clave: string, id: string, numero: number, cuerpo: Buffer): Promise<string>;
  unirPartes(clave: string, id: string, partes: ParteSubida[]): Promise<void>;
  descartarPartes(clave: string, id: string): Promise<void>;
}

/** Sirve para cualquier servicio compatible con S3: SeaweedFS en desarrollo; R2, S3, B2 u otro en la nube. */
export class AlmacenS3 implements Almacen {
  private readonly cliente = new S3Client({
    region: config.S3_REGION,
    ...(config.S3_URL ? { endpoint: config.S3_URL, forcePathStyle: true } : {}),
    credentials: { accessKeyId: config.S3_CLAVE_ACCESO, secretAccessKey: config.S3_CLAVE_SECRETA },
    // Varios servicios compatibles todavía no admiten las sumas de verificación nuevas de AWS.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  private readonly Bucket = config.S3_CONTENEDOR;

  async preparar() {
    try {
      await this.cliente.send(new HeadBucketCommand({ Bucket: this.Bucket }));
    } catch {
      await this.cliente.send(new CreateBucketCommand({ Bucket: this.Bucket }));
    }
  }

  async guardar(Key: string, Body: Buffer, ContentType: string) {
    await this.cliente.send(new PutObjectCommand({ Bucket: this.Bucket, Key, Body, ContentType }));
  }

  async guardarArchivo(Key: string, ruta: string, ContentType: string) {
    const { size } = await stat(ruta);
    await this.cliente.send(
      new PutObjectCommand({ Bucket: this.Bucket, Key, Body: createReadStream(ruta), ContentLength: size, ContentType }),
    );
    return size;
  }

  async leer(Key: string, Range?: string): Promise<ObjetoLeido> {
    const r = await this.cliente.send(new GetObjectCommand({ Bucket: this.Bucket, Key, Range }));
    return {
      cuerpo: r.Body as Readable,
      tipo: r.ContentType ?? 'application/octet-stream',
      tamano: r.ContentLength ?? 0,
      ...(r.ContentRange ? { rango: r.ContentRange } : {}),
    };
  }

  async descargar(clave: string, ruta: string) {
    const { cuerpo } = await this.leer(clave);
    await pipeline(cuerpo, createWriteStream(ruta));
  }

  async tamano(Key: string) {
    const r = await this.cliente.send(new HeadObjectCommand({ Bucket: this.Bucket, Key }));
    return r.ContentLength ?? 0;
  }

  async copiar(origen: string, Key: string) {
    await this.cliente.send(new CopyObjectCommand({ Bucket: this.Bucket, Key, CopySource: `${this.Bucket}/${origen}` }));
  }

  async borrar(claves: string[]) {
    // S3 admite hasta mil archivos por petición.
    for (let i = 0; i < claves.length; i += 1000) {
      const Objects = claves.slice(i, i + 1000).map((Key) => ({ Key }));
      await this.cliente.send(new DeleteObjectsCommand({ Bucket: this.Bucket, Delete: { Objects, Quiet: true } }));
    }
  }

  enlaceDirecto(Key: string) {
    return getSignedUrl(this.cliente, new GetObjectCommand({ Bucket: this.Bucket, Key }), { expiresIn: 4 * 3600 });
  }

  async iniciarPartes(Key: string, ContentType: string) {
    const r = await this.cliente.send(new CreateMultipartUploadCommand({ Bucket: this.Bucket, Key, ContentType }));
    if (!r.UploadId) throw new Error('El almacenamiento no devolvió un identificador de carga');
    return r.UploadId;
  }

  async subirParte(Key: string, UploadId: string, PartNumber: number, Body: Buffer) {
    const r = await this.cliente.send(new UploadPartCommand({ Bucket: this.Bucket, Key, UploadId, PartNumber, Body }));
    if (!r.ETag) throw new Error('El almacenamiento no confirmó la parte recibida');
    return r.ETag;
  }

  async unirPartes(Key: string, UploadId: string, partes: ParteSubida[]) {
    const Parts = [...partes]
      .sort((a, b) => a.numero - b.numero)
      .map((p) => ({ PartNumber: p.numero, ETag: p.etiqueta }));
    await this.cliente.send(
      new CompleteMultipartUploadCommand({ Bucket: this.Bucket, Key, UploadId, MultipartUpload: { Parts } }),
    );
  }

  async descartarPartes(Key: string, UploadId: string) {
    await this.cliente.send(new AbortMultipartUploadCommand({ Bucket: this.Bucket, Key, UploadId }));
  }
}
