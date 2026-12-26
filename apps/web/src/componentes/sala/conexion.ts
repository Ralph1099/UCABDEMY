import { type AlServidor, CIERRES, type DelServidor } from './protocolo';

/** Un número es el código con que el servidor cerró la sala: ver CIERRES. */
export type EstadoConexion = 'conectando' | 'dentro' | 'reconectando' | number;

/** WebSocket de la sala. Si se cae la red, vuelve a conectarse sola con esperas cada vez más largas. */
export class Conexion {
  private socket: WebSocket | null = null;
  private intentos = 0;
  private terminada = false;
  private espera: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly tutoriaId: string,
    private readonly alRecibir: (m: DelServidor) => void,
    private readonly alCambiar: (estado: EstadoConexion) => void,
  ) {
    window.addEventListener('online', this.reintentarYa);
    this.abrir();
  }

  private abrir() {
    const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws/sala/${this.tutoriaId}`);
    this.socket = socket;
    socket.onmessage = (e) => {
      const mensaje = JSON.parse(e.data as string) as DelServidor;
      if (mensaje.tipo === 'bienvenida') {
        this.intentos = 0;
        this.alCambiar('dentro');
      }
      this.alRecibir(mensaje);
    };
    socket.onclose = (e) => {
      if (this.terminada || this.socket !== socket) return;
      if (e.code in CIERRES) {
        this.cerrar();
        return this.alCambiar(e.code);
      }
      this.alCambiar('reconectando');
      this.espera = setTimeout(() => this.abrir(), Math.min(10_000, 1000 * 2 ** this.intentos++));
    };
  }

  private readonly reintentarYa = () => {
    if (this.terminada || this.socket?.readyState === WebSocket.OPEN) return;
    clearTimeout(this.espera);
    this.abrir();
  };

  /** Devuelve false si no hay conexión en ese momento. */
  enviar(mensaje: AlServidor): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(mensaje));
    return true;
  }

  cerrar() {
    this.terminada = true;
    clearTimeout(this.espera);
    window.removeEventListener('online', this.reintentarYa);
    this.socket?.close(1000);
  }
}
