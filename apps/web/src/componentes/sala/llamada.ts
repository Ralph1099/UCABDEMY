import type { Senal } from './protocolo';

export interface Enlace {
  flujo: MediaStream;
  estado: RTCPeerConnectionState;
}

interface Par {
  pc: RTCPeerConnection;
  /** Solo ofrece quien llegó de último. Así nunca se cruzan dos ofertas. */
  ofrece: boolean;
  flujo: MediaStream;
  audio: RTCRtpSender | null;
  video: RTCRtpSender | null;
  sinVideo: boolean;
  candidatos: RTCIceCandidateInit[];
  /** Las señales de cada persona se atienden de una en una y en orden. */
  cola: Promise<void>;
  reinicio?: ReturnType<typeof setTimeout>;
}

/** Subida total que se reparte entre los participantes, en bits por segundo. */
const SUBIDA_DE_VIDEO = 900_000;
const VIDEO_MINIMO = 90_000;
const VIDEO_MAXIMO = 350_000;
const AUDIO_MAXIMO = 32_000;

/**
 * Videollamada directa entre navegadores (WebRTC en malla): el audio y el video no pasan por el servidor,
 * salvo que la red obligue a usar TURN. Apagar la cámara o el micrófono no renegocia nada, solo cambia la pista.
 */
export class Llamada {
  private readonly pares = new Map<string, Par>();
  private microfono: MediaStreamTrack | null = null;
  private camara: MediaStreamTrack | null = null;

  constructor(
    private readonly hielo: RTCIceServer[],
    private readonly enviar: (para: string, datos: Senal) => void,
    private readonly alCambiar: (id: string, enlace: Enlace | null) => void,
  ) {}

  /** Llama a alguien que ya estaba en la sala. Los que lleguen después llaman ellos. */
  llamar(id: string, sinVideo: boolean) {
    const par = this.crear(id, true, sinVideo);
    par.audio = par.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    par.video = par.pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
    this.encolar(par, () => this.ponerPistas(par));
  }

  recibir(id: string, datos: Senal, sinVideo: boolean) {
    const par = this.pares.get(id) ?? this.crear(id, false, sinVideo);
    this.encolar(par, async () => {
      const { pc } = par;
      if ('reiniciar' in datos) {
        if (par.ofrece) pc.restartIce();
        return;
      }
      if ('candidato' in datos) {
        if (pc.remoteDescription) await pc.addIceCandidate(datos.candidato);
        else par.candidatos.push(datos.candidato);
        return;
      }
      await pc.setRemoteDescription(datos.descripcion);
      for (const c of par.candidatos.splice(0)) await pc.addIceCandidate(c);
      if (datos.descripcion.type !== 'offer') return;
      for (const t of pc.getTransceivers()) {
        t.direction = 'sendrecv';
        if (t.receiver.track.kind === 'audio') par.audio = t.sender;
        else par.video = t.sender;
      }
      await this.ponerPistas(par);
      await pc.setLocalDescription();
      this.enviar(id, { descripcion: pc.localDescription! });
    });
  }

  private crear(id: string, ofrece: boolean, sinVideo: boolean): Par {
    const pc = new RTCPeerConnection({ iceServers: this.hielo, bundlePolicy: 'max-bundle' });
    const par: Par = { pc, ofrece, flujo: new MediaStream(), audio: null, video: null, sinVideo, candidatos: [], cola: Promise.resolve() };
    this.pares.set(id, par);
    pc.onicecandidate = ({ candidate }) => candidate && this.enviar(id, { candidato: candidate.toJSON() });
    pc.ontrack = ({ track }) => {
      par.flujo.addTrack(track);
      this.alCambiar(id, { flujo: par.flujo, estado: pc.connectionState });
    };
    pc.onnegotiationneeded = () => {
      if (!ofrece) return;
      this.encolar(par, async () => {
        if (pc.signalingState !== 'stable') return;
        await pc.setLocalDescription();
        this.enviar(id, { descripcion: pc.localDescription! });
      });
    };
    pc.onconnectionstatechange = () => {
      clearTimeout(par.reinicio);
      const reiniciar = () => (ofrece ? pc.restartIce() : this.enviar(id, { reiniciar: true }));
      if (pc.connectionState === 'failed') reiniciar();
      // Un corte breve suele arreglarse solo. Si pasa de cinco segundos, se busca otro camino.
      if (pc.connectionState === 'disconnected') par.reinicio = setTimeout(reiniciar, 5000);
      this.alCambiar(id, { flujo: par.flujo, estado: pc.connectionState });
    };
    this.alCambiar(id, { flujo: par.flujo, estado: 'new' });
    this.repartirSubida();
    return par;
  }

  private encolar(par: Par, tarea: () => Promise<void>) {
    par.cola = par.cola.then(tarea).catch((error) => {
      if (par.pc.signalingState !== 'closed') console.warn('Videollamada:', error);
    });
  }

  private async ponerPistas(par: Par) {
    await par.audio?.replaceTrack(this.microfono);
    await par.video?.replaceTrack(par.sinVideo ? null : this.camara);
    await this.limitar(par);
  }

  /** Con más gente, cada copia del video va más liviana, para no pasar de lo que sube una conexión de casa. */
  private repartirSubida() {
    for (const par of this.pares.values()) void this.limitar(par);
  }
  private async limitar(par: Par) {
    const video = Math.round(Math.min(VIDEO_MAXIMO, Math.max(VIDEO_MINIMO, SUBIDA_DE_VIDEO / this.pares.size)));
    for (const [sender, maxBitrate] of [[par.audio, AUDIO_MAXIMO], [par.video, video]] as const) {
      const parametros = sender?.getParameters();
      if (!sender || !parametros?.encodings?.[0]) continue;
      parametros.encodings[0].maxBitrate = maxBitrate;
      await sender.setParameters(parametros).catch(() => {});
    }
  }

  ponerMicrofono(pista: MediaStreamTrack | null) {
    this.microfono = pista;
    for (const par of this.pares.values()) this.encolar(par, async () => par.audio?.replaceTrack(pista));
  }
  ponerCamara(pista: MediaStreamTrack | null) {
    this.camara = pista;
    for (const par of this.pares.values()) this.encolar(par, () => this.ponerPistas(par));
  }
  /** Alguien activó o quitó el ahorro de datos: se le deja de enviar video, o se retoma. */
  cambiarAhorro(id: string, sinVideo: boolean) {
    const par = this.pares.get(id);
    if (!par || par.sinVideo === sinVideo) return;
    par.sinVideo = sinVideo;
    this.encolar(par, () => this.ponerPistas(par));
  }

  /** Quiénes están hablando, según el volumen de lo que llega. */
  hablando(): Set<string> {
    const ids = new Set<string>();
    for (const [id, { pc }] of this.pares) {
      const audio = pc.getReceivers().find((r) => r.track.kind === 'audio');
      if ((audio?.getSynchronizationSources()[0]?.audioLevel ?? 0) > 0.02) ids.add(id);
    }
    return ids;
  }

  colgar(id: string) {
    const par = this.pares.get(id);
    if (!par) return;
    clearTimeout(par.reinicio);
    par.pc.onconnectionstatechange = null;
    par.pc.close();
    this.pares.delete(id);
    this.alCambiar(id, null);
    this.repartirSubida();
  }
  colgarTodo() {
    for (const id of [...this.pares.keys()]) this.colgar(id);
  }
}
