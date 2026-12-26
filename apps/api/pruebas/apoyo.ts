import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { InjectOptions } from 'fastify';
import { type App, crearApp } from '../src/app.js';
import type { Almacen, ObjetoLeido, ParteSubida } from '../src/comun/almacen.js';
import { bd, sql } from '../src/comun/bd.js';
import type { Cola, NombreTrabajo, Trabajos } from '../src/comun/cola.js';
import { crearToken, hashDe } from '../src/comun/secretos.js';
import { configurarServicios } from '../src/comun/servicios.js';
import { carreraOfrecida, COOKIE } from '../src/comun/sesion.js';
import { DIMENSIONES, type Vectorizador } from '../src/comun/vectores.js';
import type { Peticion, ProveedorLenguaje } from '../src/modulos/asistente/lenguaje.js';

/** Almacenamiento en memoria con el mismo comportamiento que S3 para lo que usa el sistema. */
export class AlmacenDePrueba implements Almacen {
  readonly objetos = new Map<string, { cuerpo: Buffer; tipo: string }>();
  private readonly partes = new Map<string, { tipo: string; trozos: Map<number, Buffer> }>();

  async preparar() {}
  async guardar(clave: string, cuerpo: Buffer, tipo: string) {
    this.objetos.set(clave, { cuerpo, tipo });
  }
  async guardarArchivo(clave: string, ruta: string, tipo: string) {
    const trozos: Buffer[] = [];
    for await (const t of createReadStream(ruta)) trozos.push(t as Buffer);
    const cuerpo = Buffer.concat(trozos);
    this.objetos.set(clave, { cuerpo, tipo });
    return cuerpo.length;
  }
  async leer(clave: string, rango?: string): Promise<ObjetoLeido> {
    const o = this.objetos.get(clave);
    if (!o) throw new Error(`No existe ${clave}`);
    const r = /^bytes=(\d+)-(\d*)$/.exec(rango ?? '');
    if (!r) return { cuerpo: Readable.from([o.cuerpo]), tipo: o.tipo, tamano: o.cuerpo.length };
    const desde = Number(r[1]);
    const hasta = r[2] ? Math.min(Number(r[2]), o.cuerpo.length - 1) : o.cuerpo.length - 1;
    const trozo = o.cuerpo.subarray(desde, hasta + 1);
    return { cuerpo: Readable.from([trozo]), tipo: o.tipo, tamano: trozo.length, rango: `bytes ${desde}-${hasta}/${o.cuerpo.length}` };
  }
  async descargar(clave: string, ruta: string) {
    await writeFile(ruta, this.objetos.get(clave)!.cuerpo);
  }
  async tamano(clave: string) {
    return this.objetos.get(clave)!.cuerpo.length;
  }
  async copiar(origen: string, destino: string) {
    this.objetos.set(destino, this.objetos.get(origen)!);
  }
  async borrar(claves: string[]) {
    claves.forEach((c) => this.objetos.delete(c));
  }
  async enlaceDirecto(clave: string) {
    return `https://almacen.prueba/${clave}`;
  }
  async iniciarPartes(clave: string, tipo: string) {
    const id = `${clave}:${randomUUID()}`;
    this.partes.set(id, { tipo, trozos: new Map() });
    return id;
  }
  async subirParte(_clave: string, id: string, numero: number, cuerpo: Buffer) {
    this.partes.get(id)!.trozos.set(numero, cuerpo);
    return `etiqueta-${numero}`;
  }
  async unirPartes(clave: string, id: string, partes: ParteSubida[]) {
    const { tipo, trozos } = this.partes.get(id)!;
    this.objetos.set(clave, { cuerpo: Buffer.concat(partes.map((p) => trozos.get(p.numero)!)), tipo });
  }
  async descartarPartes(_clave: string, id: string) {
    this.partes.delete(id);
  }
}

/** Anota los trabajos en vez de ejecutarlos. */
export class ColaDePrueba implements Cola {
  trabajos: { nombre: NombreTrabajo; datos: Trabajos[NombreTrabajo] }[] = [];
  async encolar<N extends NombreTrabajo>(nombre: N, datos: Trabajos[N]) {
    this.trabajos.push({ nombre, datos });
  }
  de<N extends NombreTrabajo>(nombre: N) {
    return this.trabajos.filter((t) => t.nombre === nombre).map((t) => t.datos as Trabajos[N]);
  }
  /** Último código de seis dígitos enviado a un correo. */
  codigoPara(correo: string) {
    const mensaje = this.de('correo').findLast((c) => c.para === correo);
    return /\b\d{6}\b/.exec(mensaje?.parrafos.join(' ') ?? '')?.[0];
  }
}

const VACIAS = new Set('de la el los las un una en que y a por para con del al se es como cual cuando query passage'.split(' '));

/** Vectores sencillos: textos con palabras en común quedan cerca. Bastan para probar el recorrido completo. */
export class VectorizadorDePrueba implements Vectorizador {
  private calcular(texto: string) {
    const v = new Array<number>(DIMENSIONES).fill(0);
    const palabras = texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[a-z0-9]+/g) ?? [];
    for (const p of palabras) {
      if (VACIAS.has(p)) continue;
      let h = 7;
      for (const c of p.slice(0, 6)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      v[h % DIMENSIONES]! += 1;
    }
    const norma = Math.hypot(...v) || 1;
    return v.map((x) => x / norma);
  }
  async pregunta(texto: string) {
    return this.calcular(texto);
  }
  async pasajes(textos: string[]) {
    return textos.map((t) => this.calcular(t));
  }
}

/** Modelo de lenguaje que devuelve lo que la prueba le indique y recuerda qué se le pidió. */
export class LenguajeDePrueba implements ProveedorLenguaje {
  readonly nombre = 'anthropic';
  readonly modelo = 'claude-opus-5-6';
  respuesta: string | Error = 'Fíjate en la función de afuera y en la de adentro [1].';
  recibidas: Peticion[] = [];
  async generar(peticion: Peticion) {
    this.recibidas.push(peticion);
    if (this.respuesta instanceof Error) throw this.respuesta;
    for (const trozo of this.respuesta.match(/.{1,7}/gs) ?? []) peticion.alEscribir?.(trozo);
    return { texto: this.respuesta, uso: { modelo: this.modelo, entrada: 1000, salida: 100, costo_usd: 0.006 } };
  }
}

export const almacen = new AlmacenDePrueba();
export const cola = new ColaDePrueba();
export const lenguaje = new LenguajeDePrueba();

export async function iniciar(): Promise<App> {
  configurarServicios({ almacen, cola, vectores: new VectorizadorDePrueba(), lenguaje });
  const app = await crearApp();
  await app.ready();
  return app;
}

let numero = 0;

export interface Persona {
  id: string;
  correo: string;
  cookie: string;
  pedir: <T = Record<string, never>>(metodo: InjectOptions['method'], ruta: string, cuerpo?: unknown, extra?: InjectOptions) => Promise<{ estado: number; datos: T; texto: string; encabezados: Record<string, unknown> }>;
}

/** Crea una cuenta activa con sesión abierta y devuelve cómo hacer peticiones en su nombre. */
export async function persona(app: App, datos: { rol?: 'estudiante' | 'tutor' | 'administrador'; materias?: string[]; semestre?: number; nombre?: string } = {}): Promise<Persona> {
  const n = ++numero;
  const correo = `persona${n}@est.ucab.edu.ve`;
  const rol = datos.rol ?? (datos.materias?.length ? 'tutor' : 'estudiante');
  const { id } = (await bd.fila<{ id: string }>(sql`
    INSERT INTO usuarios (nombre, apellido, correo, clave_hash, rol, estado, carrera_id, semestre)
    VALUES (${datos.nombre ?? `Persona${n}`}, 'Prueba', ${correo}, 'x', ${rol}, 'activo', ${carreraOfrecida}, ${datos.semestre ?? 2}) RETURNING id`))!;
  for (const codigo of datos.materias ?? []) {
    await bd.ejecutar(sql`INSERT INTO tutor_materias (usuario_id, materia_id) SELECT ${id}, id FROM materias WHERE codigo = ${codigo}`);
  }
  const token = crearToken();
  await bd.ejecutar(sql`INSERT INTO sesiones (token_hash, usuario_id, expira_en) VALUES (${hashDe(token)}, ${id}, now() + interval '1 day')`);
  const cookie = `${COOKIE}=${token}`;
  return { id, correo, cookie, pedir: pedirCon(app, cookie) };
}

export const pedirCon =
  (app: App, cookie?: string): Persona['pedir'] =>
  async (metodo, ruta, cuerpo, extra) => {
    const r = await app.inject({
      method: metodo!,
      url: `/api${ruta}`,
      ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
      ...extra,
      headers: { ...(cookie ? { cookie } : {}), ...extra?.headers },
    });
    let datos: unknown = null;
    if (String(r.headers['content-type']).includes('json')) datos = r.json();
    return { estado: r.statusCode, datos: datos as never, texto: r.body, encabezados: r.headers };
  };

export const materia = async (codigo: string) => (await bd.fila<{ id: number }>(sql`SELECT id FROM materias WHERE codigo = ${codigo}`))!.id;
export const tema = async (codigo: string, nombre: string) =>
  (await bd.fila<{ id: number }>(sql`SELECT t.id FROM temas t JOIN materias m ON m.id = t.materia_id WHERE m.codigo = ${codigo} AND t.nombre = ${nombre}`))!.id;

/** Sube un archivo por partes, como lo hace el navegador, y devuelve el id de la carga. */
export async function subir(quien: Persona, proposito: 'video' | 'material', contenido: Buffer, nombre: string): Promise<string> {
  const { datos } = await quien.pedir<{ id: string; tamano_parte: number }>('POST', '/subidas', { proposito, nombre, tipo: 'application/octet-stream', tamano: contenido.length });
  for (let i = 0, n = 1; i < contenido.length; i += datos.tamano_parte, n++) {
    const r = await quien.pedir('PUT', `/subidas/${datos.id}/partes/${n}`, contenido.subarray(i, i + datos.tamano_parte), { headers: { 'content-type': 'application/octet-stream' } });
    if (r.estado !== 204) throw new Error(`La parte ${n} respondió ${r.estado}: ${r.texto}`);
  }
  return datos.id;
}

/** Publica un video directo en la base, sin pasar por la conversión. */
export async function videoListo(autor: Persona, datos: { codigo: string; tema?: string; titulo: string; hace?: number; votos?: number[]; introductorio?: boolean }) {
  const { id } = (await bd.fila<{ id: string }>(sql`
    INSERT INTO videos (autor_id, materia_id, tema_id, titulo, introductorio, estado, duracion_s, clave_original, publicado_en)
    VALUES (${autor.id}, ${await materia(datos.codigo)}, ${datos.tema ? await tema(datos.codigo, datos.tema) : null}, ${datos.titulo}, ${datos.introductorio ?? false}, 'publicado', 120, ${randomUUID()},
            now() - make_interval(days => ${datos.hace ?? 0})) RETURNING id`))!;
  for (const puntaje of datos.votos ?? []) {
    const { id: votante } = (await bd.fila<{ id: string }>(sql`
      INSERT INTO usuarios (nombre, apellido, correo, clave_hash, estado) VALUES ('Vota', 'Uno', ${`${randomUUID()}@est.ucab.edu.ve`}, 'x', 'activo') RETURNING id`))!;
    await bd.ejecutar(sql`INSERT INTO valoraciones (video_id, usuario_id, puntaje) VALUES (${id}, ${votante}, ${puntaje})`);
  }
  return id;
}

export const leerArchivo = readFile;
