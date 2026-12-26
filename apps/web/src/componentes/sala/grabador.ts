import { pedir } from '@/lib/api';
import { subirParte } from '@/lib/subida';

const TIPOS = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
const [ANCHO, ALTO, CUADROS] = [1280, 720, 12];

interface Fuentes {
  /** Capas de la pizarra tal como las ve el tutor, de abajo hacia arriba. */
  capas: () => HTMLCanvasElement[];
  /** Punto que señala el tutor, en píxeles de la primera capa. */
  puntero: () => { x: number; y: number } | null;
}

/**
 * Graba la sesión en el navegador del tutor: la pizarra, su cámara y la voz de todos. Sube lo grabado por partes
 * mientras avanza, así que si el equipo se apaga solo se pierde el último minuto.
 */
export class Grabador {
  private readonly lienzo = document.createElement('canvas');
  private readonly trazo = this.lienzo.getContext('2d', { alpha: false })!;
  private readonly camara = document.createElement('video');
  private readonly audio = new AudioContext();
  private readonly mezcla = this.audio.createMediaStreamDestination();
  private readonly voces = new Map<string, MediaStreamAudioSourceNode>();
  private readonly corte = new AbortController();
  private medio: MediaRecorder | null = null;
  private reloj: ReturnType<typeof setInterval> | undefined;
  private grabacion: { id: string; subida_id: string; tamano_parte: number } | null = null;
  private pendiente = new Blob();
  private partes = 0;
  private envios: Promise<void> = Promise.resolve();
  private fallo: unknown = null;

  static disponible = () => typeof MediaRecorder !== 'undefined' && TIPOS.some((t) => MediaRecorder.isTypeSupported(t));

  constructor(
    private readonly tutoriaId: string,
    private readonly fuentes: Fuentes,
    private readonly alFallar: (error: unknown) => void,
  ) {
    this.lienzo.width = ANCHO;
    this.lienzo.height = ALTO;
    this.camara.muted = true;
    this.camara.playsInline = true;
  }

  async empezar(voces: Map<string, MediaStreamTrack>, camara: MediaStreamTrack | null) {
    const tipo = TIPOS.find((t) => MediaRecorder.isTypeSupported(t))!;
    this.grabacion = await pedir('POST', `/tutorias/${this.tutoriaId}/grabaciones`, { tipo });
    await this.audio.resume();
    this.ponerVoces(voces);
    this.ponerCamara(camara);
    this.dibujar();
    this.reloj = setInterval(() => this.dibujar(), 1000 / CUADROS);

    const flujo = this.lienzo.captureStream(CUADROS);
    for (const pista of this.mezcla.stream.getAudioTracks()) flujo.addTrack(pista);
    this.medio = new MediaRecorder(flujo, { mimeType: tipo, videoBitsPerSecond: 700_000, audioBitsPerSecond: 64_000 });
    this.medio.ondataavailable = ({ data }) => this.guardar(data, false);
    this.medio.onerror = (e) => this.alFallar((e as ErrorEvent).error);
    this.medio.start(4000);
  }

  /** Voces que hay que mezclar. Se actualiza cuando alguien entra, sale o cambia de micrófono. */
  ponerVoces(voces: Map<string, MediaStreamTrack>) {
    for (const [clave, nodo] of this.voces) {
      const pista = nodo.mediaStream.getAudioTracks()[0];
      if (voces.get(clave) === pista) continue;
      nodo.disconnect();
      this.voces.delete(clave);
    }
    for (const [clave, pista] of voces) {
      if (this.voces.has(clave)) continue;
      const nodo = this.audio.createMediaStreamSource(new MediaStream([pista]));
      nodo.connect(this.mezcla);
      this.voces.set(clave, nodo);
    }
  }

  ponerCamara(pista: MediaStreamTrack | null) {
    this.camara.srcObject = pista ? new MediaStream([pista]) : null;
    if (pista) this.camara.play().catch(() => {});
  }

  private dibujar() {
    const { trazo } = this;
    trazo.fillStyle = '#ffffff';
    trazo.fillRect(0, 0, ANCHO, ALTO);
    const capas = this.fuentes.capas();
    const base = capas[0];
    if (base?.width) {
      const escala = Math.min(ANCHO / base.width, ALTO / base.height);
      const [w, h] = [base.width * escala, base.height * escala];
      const [x, y] = [(ANCHO - w) / 2, (ALTO - h) / 2];
      for (const capa of capas) if (capa.width) trazo.drawImage(capa, x, y, w, h);
      const p = this.fuentes.puntero();
      if (p) {
        trazo.beginPath();
        trazo.arc(x + p.x * escala, y + p.y * escala, 7, 0, 2 * Math.PI);
        trazo.fillStyle = 'rgb(179 38 30 / 0.75)';
        trazo.fill();
      }
    }
    if (this.camara.srcObject && this.camara.videoWidth) {
      const ancho = 224;
      const alto = (ancho * this.camara.videoHeight) / this.camara.videoWidth;
      trazo.drawImage(this.camara, ANCHO - ancho - 16, ALTO - alto - 16, ancho, alto);
    }
  }

  /** Junta lo grabado hasta completar una parte y la sube. La última puede ser más pequeña. */
  private guardar(datos: Blob, ultima: boolean) {
    this.pendiente = new Blob([this.pendiente, datos]);
    const { subida_id, tamano_parte } = this.grabacion!;
    while (this.pendiente.size >= tamano_parte || (ultima && this.pendiente.size > 0)) {
      const parte = this.pendiente.slice(0, tamano_parte);
      this.pendiente = this.pendiente.slice(tamano_parte);
      const numero = ++this.partes;
      this.envios = this.envios
        .then(() => (this.fallo ? undefined : subirParte(subida_id, numero, parte, () => {}, this.corte.signal)))
        .catch((error) => {
          this.fallo = error;
          this.alFallar(error);
        });
    }
  }

  /** Detiene la grabación, espera a que suba lo que falta y avisa al servidor para que prepare el video. */
  async terminar() {
    const { medio } = this;
    if (medio && medio.state !== 'inactive') {
      await new Promise<void>((listo) => {
        medio.onstop = () => listo();
        medio.stop();
      });
    }
    this.soltar();
    if (!this.grabacion) return;
    this.guardar(new Blob(), true);
    await this.envios;
    await pedir('POST', `/grabaciones/${this.grabacion.id}/cierre`);
  }

  private soltar() {
    clearInterval(this.reloj);
    for (const nodo of this.voces.values()) nodo.disconnect();
    this.voces.clear();
    this.camara.srcObject = null;
    void this.audio.close().catch(() => {});
  }
}
