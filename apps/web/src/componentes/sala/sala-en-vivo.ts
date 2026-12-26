import { ErrorApi } from '@/lib/api';
import { Conexion, type EstadoConexion } from './conexion';
import { Grabador } from './grabador';
import { type Enlace, Llamada } from './llamada';
import { PizarraCompartida } from './pizarra-compartida';
import type { AlServidor, DelServidor, MensajeDeSala, Participante } from './protocolo';

export interface EstadoDeSala {
  conexion: EstadoConexion;
  yo: string | null;
  participantes: Participante[];
  enlaces: ReadonlyMap<string, Enlace>;
  hablando: ReadonlySet<string>;
  mensajes: MensajeDeSala[];
  /** Hay una grabación en marcha, la haya empezado quien sea. */
  grabando: boolean;
  /** Esta pestaña es la que graba. */
  grabacion: 'no' | 'empezando' | 'activa' | 'guardando';
  microfono: boolean;
  camara: MediaStreamTrack | null;
  mano: boolean;
  ahorro: boolean;
  siguiendo: boolean;
  aviso: string | null;
}

export interface Entrada {
  microfono: boolean;
  camara: boolean;
  ahorro: boolean;
}

export const VIDEO = { width: { ideal: 480 }, height: { ideal: 270 }, frameRate: { ideal: 15, max: 20 } };
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

export function explicarFalloDeMedios(error: unknown, que: 'micrófono' | 'cámara'): string {
  const nombre = error instanceof DOMException ? error.name : '';
  if (!navigator.mediaDevices) return 'Este navegador solo permite usar el micrófono y la cámara en una dirección segura (https).';
  if (nombre === 'NotAllowedError') return `El navegador no tiene permiso para usar tu ${que}. Actívalo en el candado de la barra de direcciones.`;
  if (nombre === 'NotFoundError' || nombre === 'OverconstrainedError') return `No encontramos ${que === 'cámara' ? 'una cámara' : 'un micrófono'} en este equipo.`;
  if (nombre === 'NotReadableError') return `Otro programa está usando tu ${que}. Ciérralo e intenta de nuevo.`;
  return `No se pudo encender tu ${que}.`;
}

/**
 * Todo lo que pasa en la sala: quién está, la llamada, la pizarra, el chat y la grabación.
 * Vive fuera de React, que solo se suscribe a los cambios.
 */
export class SalaEnVivo {
  private estado: EstadoDeSala = {
    conexion: 'conectando', yo: null, participantes: [], enlaces: new Map(), hablando: new Set(), mensajes: [], grabando: false, grabacion: 'no',
    microfono: false, camara: null, mano: false, ahorro: false, siguiendo: true, aviso: null,
  };
  private readonly oyentes = new Set<() => void>();
  private readonly conexion: Conexion;
  private llamada: Llamada | null = null;
  private pistaDeMicrofono: MediaStreamTrack | null = null;
  private grabador: Grabador | null = null;
  /** La persona salió, o el servidor cerró la sala. */
  private cerrada = false;
  private readonly escucha: ReturnType<typeof setInterval>;
  readonly pizarra: PizarraCompartida;

  constructor(private readonly tutoriaId: string) {
    this.pizarra = new PizarraCompartida(tutoriaId, (m) => this.enviar(m));
    this.conexion = new Conexion(tutoriaId, (m) => this.recibir(m), (conexion) => this.cambiarConexion(conexion));
    this.escucha = setInterval(() => {
      const hablando = this.llamada?.hablando() ?? new Set<string>();
      const antes = this.estado.hablando;
      if (hablando.size !== antes.size || [...hablando].some((id) => !antes.has(id))) this.cambiar({ hablando });
    }, 400);
  }

  readonly suscribir = (oyente: () => void) => {
    this.oyentes.add(oyente);
    return () => this.oyentes.delete(oyente);
  };
  readonly leer = () => this.estado;

  private cambiar(parte: Partial<EstadoDeSala>) {
    this.estado = { ...this.estado, ...parte };
    for (const oyente of this.oyentes) oyente();
  }
  private enviar(m: AlServidor) {
    return this.conexion.enviar(m);
  }

  private cambiarConexion(conexion: EstadoConexion) {
    this.cambiar({ conexion });
    // Sin conexión no se sabe quién sigue en la sala. Al volver, la llamada se arma de nuevo.
    if (conexion !== 'dentro') {
      this.llamada?.colgarTodo();
      this.ponerParticipantes([]);
    }
    if (typeof conexion === 'number') void this.apagarMedios();
  }

  private recibir(m: DelServidor) {
    switch (m.tipo) {
      case 'bienvenida': {
        this.llamada?.colgarTodo();
        this.llamada = new Llamada(m.hielo, (para, datos) => this.enviar({ tipo: 'senal', para, datos }), (id, enlace) => this.cambiarEnlace(id, enlace));
        this.llamada.ponerMicrofono(this.pistaDeMicrofono);
        this.llamada.ponerCamara(this.estado.camara);
        this.cambiar({ yo: m.yo, mensajes: m.mensajes, grabando: m.grabando });
        this.ponerParticipantes(m.participantes);
        this.anunciar();
        this.pizarra.iniciar(m.elementos, m.archivos);
        for (const p of m.participantes) this.llamada.llamar(p.id, p.ahorro);
        return;
      }
      case 'entra':
        this.ponerParticipantes([...this.estado.participantes, m.participante]);
        return;
      case 'estado':
        this.ponerParticipantes(this.estado.participantes.map((p) => (p.id === m.participante.id ? m.participante : p)));
        this.llamada?.cambiarAhorro(m.participante.id, m.participante.ahorro);
        return;
      case 'sale':
        this.llamada?.colgar(m.id);
        this.ponerParticipantes(this.estado.participantes.filter((p) => p.id !== m.id));
        return;
      case 'senal':
        this.llamada?.recibir(m.de, m.datos, this.estado.participantes.find((p) => p.id === m.de)?.ahorro ?? false);
        return;
      case 'pizarra':
        return this.pizarra.recibir(m.elementos);
      case 'archivo':
        return this.pizarra.traerArchivo(m.id);
      case 'puntero':
        return this.pizarra.recibirPuntero(m.id, m.x, m.y, m.laser);
      case 'mensaje':
        return this.cambiar({ mensajes: [...this.estado.mensajes.slice(-199), m.mensaje] });
      case 'grabacion':
        return this.cambiar({ grabando: m.activa });
      case 'fin':
        return;
    }
  }

  private ponerParticipantes(participantes: Participante[]) {
    this.cambiar({ participantes });
    this.pizarra.ponerParticipantes(participantes);
    this.actualizarSeguimiento();
  }

  private cambiarEnlace(id: string, enlace: Enlace | null) {
    const enlaces = new Map(this.estado.enlaces);
    if (enlace) enlaces.set(id, enlace);
    else enlaces.delete(id);
    this.cambiar({ enlaces });
    this.grabador?.ponerVoces(this.voces());
  }

  /** Les cuenta a los demás cómo tengo el micrófono, la cámara y la mano. */
  private anunciar() {
    const { microfono, camara, mano, ahorro } = this.estado;
    this.enviar({ tipo: 'estado', microfono, camara: camara !== null, mano, ahorro });
  }

  // --- Micrófono, cámara y ahorro de datos -----------------------------------------

  /** Enciende lo que la persona eligió en la antesala. La sala no espera por esto: el audio se suma al estar listo. */
  async entrar({ microfono, camara, ahorro }: Entrada) {
    this.cambiar({ ahorro });
    if (microfono) await this.cambiarMicrofono(true);
    if (camara) await this.cambiarCamara(true);
  }

  async cambiarMicrofono(encender: boolean) {
    if (encender && this.pistaDeMicrofono?.readyState !== 'live') {
      try {
        const pista = (await navigator.mediaDevices.getUserMedia({ audio: AUDIO })).getAudioTracks()[0]!;
        if (this.cerrada) return pista.stop();
        this.pistaDeMicrofono = pista;
        this.llamada?.ponerMicrofono(this.pistaDeMicrofono);
        this.grabador?.ponerVoces(this.voces());
      } catch (error) {
        return this.cambiar({ aviso: explicarFalloDeMedios(error, 'micrófono') });
      }
    }
    if (this.pistaDeMicrofono) this.pistaDeMicrofono.enabled = encender;
    this.cambiar({ microfono: encender, aviso: null });
    this.anunciar();
  }

  async cambiarCamara(encender: boolean) {
    this.estado.camara?.stop();
    let camara: MediaStreamTrack | null = null;
    let aviso: string | null = null;
    if (encender) {
      try {
        camara = (await navigator.mediaDevices.getUserMedia({ video: VIDEO })).getVideoTracks()[0]!;
        if (this.cerrada) return camara.stop();
        camara.contentHint = 'motion';
      } catch (error) {
        aviso = explicarFalloDeMedios(error, 'cámara');
      }
    }
    this.llamada?.ponerCamara(camara);
    this.grabador?.ponerCamara(camara);
    this.cambiar({ camara, aviso, ahorro: camara ? false : this.estado.ahorro });
    this.anunciar();
  }

  /** Con el ahorro activo no se envía ni se recibe video. Quedan el audio y la pizarra. */
  async cambiarAhorro(ahorro: boolean) {
    this.cambiar({ ahorro });
    if (ahorro && this.estado.camara) await this.cambiarCamara(false);
    else this.anunciar();
  }

  cambiarMano(mano: boolean) {
    this.cambiar({ mano });
    this.anunciar();
  }
  cerrarAviso() {
    this.cambiar({ aviso: null });
  }

  // --- Chat y vista de la pizarra --------------------------------------------------

  escribir(texto: string) {
    return this.enviar({ tipo: 'mensaje', texto });
  }

  seguirAlTutor(siguiendo: boolean) {
    if (siguiendo === this.estado.siguiendo) return;
    this.cambiar({ siguiendo });
    this.actualizarSeguimiento();
  }
  private actualizarSeguimiento() {
    this.pizarra.siguiendo = this.estado.siguiendo ? (this.estado.participantes.find((p) => p.es_tutor)?.id ?? null) : null;
  }

  // --- Grabación -------------------------------------------------------------------

  private voces() {
    const voces = new Map<string, MediaStreamTrack>();
    if (this.pistaDeMicrofono) voces.set(`yo:${this.pistaDeMicrofono.id}`, this.pistaDeMicrofono);
    for (const [id, { flujo }] of this.estado.enlaces) {
      const pista = flujo.getAudioTracks()[0];
      if (pista) voces.set(id, pista);
    }
    return voces;
  }

  async grabar(fuentes: ConstructorParameters<typeof Grabador>[1]) {
    if (this.grabador) return;
    this.cambiar({ grabacion: 'empezando', aviso: null });
    const grabador = new Grabador(this.tutoriaId, fuentes, (error) => {
      console.error('Grabación:', error);
      this.cambiar({ aviso: 'La grabación se interrumpió: no se pudo guardar una parte. Detenla y empieza otra.' });
    });
    try {
      await grabador.empezar(this.voces(), this.estado.camara);
      this.grabador = grabador;
      this.cambiar({ grabacion: 'activa' });
    } catch (error) {
      this.cambiar({ grabacion: 'no', aviso: error instanceof ErrorApi ? error.message : 'No se pudo empezar a grabar en este navegador.' });
    }
  }

  async dejarDeGrabar() {
    const { grabador } = this;
    if (!grabador) return;
    this.grabador = null;
    this.cambiar({ grabacion: 'guardando' });
    try {
      await grabador.terminar();
      this.cambiar({ grabacion: 'no' });
    } catch (error) {
      this.cambiar({ grabacion: 'no', aviso: error instanceof ErrorApi ? error.message : 'No se pudo guardar el final de la grabación.' });
    }
  }

  // --- Salida ----------------------------------------------------------------------

  /** Solo el tutor: guarda la grabación y cierra la sala para todos. */
  async terminar() {
    await this.dejarDeGrabar();
    this.enviar({ tipo: 'terminar' });
  }

  private async apagarMedios() {
    this.cerrada = true;
    await this.dejarDeGrabar();
    this.pistaDeMicrofono?.stop();
    this.estado.camara?.stop();
  }

  salir() {
    clearInterval(this.escucha);
    this.pizarra.soltar();
    this.llamada?.colgarTodo();
    void this.apagarMedios();
    this.conexion.cerrar();
    this.oyentes.clear();
  }
}
