import type { AppState, BinaryFileData, Collaborator, ExcalidrawImperativeAPI, SocketId } from '@excalidraw/excalidraw/types';
import { pedir } from '@/lib/api';
import { type Excalidraw, type ExcalidrawElement, leerArchivoDePizarra, restaurar } from '@/lib/excalidraw';
import type { AlServidor, Participante } from './protocolo';

const COLORES = ['#14618a', '#b3261e', '#7a5700', '#0b5d3b', '#7b3fa0', '#c2410c', '#0f766e', '#a21caf'];
const marca = (e: ExcalidrawElement) => `${e.version}:${e.versionNonce}`;

/**
 * Mantiene igual la pizarra de todos. Cada cambio sube la versión del elemento; se envían solo los elementos
 * que el servidor no conoce y, si dos personas tocan lo mismo, gana la versión más nueva en todas partes.
 */
export class PizarraCompartida {
  private api: ExcalidrawImperativeAPI | null = null;
  private lib: Excalidraw | null = null;
  /** Última versión de cada elemento que se envió o se recibió. */
  private readonly conocidas = new Map<string, string>();
  private readonly subidos = new Set<string>();
  private readonly pedidos = new Set<string>();
  private readonly punteros = new Map<string, { x: number; y: number; laser: boolean }>();
  private participantes = new Map<string, Participante>();
  private inicial: { elementos: ExcalidrawElement[]; archivos: string[] } | null = null;
  private envio: ReturnType<typeof setTimeout> | undefined;
  private cuadro = 0;
  private ultimoPuntero = 0;
  private miPuntero: { x: number; y: number; en: number } | null = null;
  /** Persona a la que se sigue: la vista se mueve cuando su puntero sale de la pantalla. */
  siguiendo: string | null = null;

  constructor(
    private readonly tutoriaId: string,
    private readonly enviar: (m: AlServidor) => boolean,
  ) {}

  /** Excalidraw terminó de cargar. Si la sala ya mandó su contenido, se dibuja ahora. */
  conectar(api: ExcalidrawImperativeAPI, lib: Excalidraw) {
    this.api = api;
    this.lib = lib;
    // La letra a mano se pide de una vez. Si se escribe antes de tenerla, Excalidraw mide mal el texto y lo recorta.
    document.fonts.load('20px Excalifont', 'aá').catch(() => {});
    if (this.inicial) this.iniciar(this.inicial.elementos, this.inicial.archivos);
  }

  /** Contenido completo de la sala, al entrar o al recuperar la conexión. */
  iniciar(elementos: ExcalidrawElement[], archivos: string[]) {
    if (!this.api) {
      this.inicial = { elementos, archivos };
      return;
    }
    const primeraVez = this.inicial !== null || this.conocidas.size === 0;
    this.inicial = null;
    this.conocidas.clear();
    for (const a of archivos) this.subidos.add(a);
    this.recibir(elementos);
    for (const a of archivos) this.traerArchivo(a);
    if (primeraVez && elementos.length > 0) this.api.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.8, maxZoom: 1 });
    // Lo que se dibujó mientras no había conexión sale ahora.
    this.alCambiar();
  }

  recibir(remotos: ExcalidrawElement[]) {
    if (!this.api || !this.lib) return;
    const restaurados = restaurar(this.lib, remotos);
    for (const e of restaurados) this.conocidas.set(e.id, marca(e));
    const elementos = this.lib.reconcileElements(this.api.getSceneElementsIncludingDeleted(), restaurados as unknown as Parameters<Excalidraw['reconcileElements']>[1], this.api.getAppState());
    this.api.updateScene({ elements: elementos, captureUpdate: this.lib.CaptureUpdateAction.NEVER });
  }

  /** Algo cambió en la pizarra propia. Los cambios se agrupan para enviar unas quince veces por segundo. */
  alCambiar() {
    this.envio ??= setTimeout(() => {
      this.envio = undefined;
      this.difundir();
    }, 65);
  }

  private difundir() {
    if (!this.api || !this.lib) return;
    const todos = this.api.getSceneElementsIncludingDeleted();
    const nuevos = todos.filter((e) => this.conocidas.get(e.id) !== marca(e) && (e.isDeleted ? this.conocidas.has(e.id) : !this.lib!.isInvisiblySmallElement(e)));
    if (nuevos.length > 0 && this.enviar({ tipo: 'pizarra', elementos: nuevos })) for (const e of nuevos) this.conocidas.set(e.id, marca(e));
    this.subirArchivos(todos);
  }

  private subirArchivos(elementos: readonly ExcalidrawElement[]) {
    const archivos = this.api!.getFiles();
    for (const e of elementos) {
      if (e.type !== 'image' || e.isDeleted || !e.fileId || this.subidos.has(e.fileId)) continue;
      const archivo = archivos[e.fileId];
      if (!archivo) continue;
      const id = e.fileId;
      this.subidos.add(id);
      fetch(archivo.dataURL)
        .then((r) => r.blob())
        .then((blob) => pedir('PUT', `/tutorias/${this.tutoriaId}/pizarra/archivos/${id}`, new Blob([blob], { type: archivo.mimeType })))
        .catch((error) => {
          console.warn('No se pudo compartir la imagen:', error);
          // Se intenta de nuevo con el siguiente cambio.
          setTimeout(() => this.subidos.delete(id), 3000);
        });
    }
  }

  /** Otra persona agregó una imagen o una ecuación. */
  traerArchivo(id: string) {
    this.subidos.add(id);
    if (!this.api || this.pedidos.has(id) || this.api.getFiles()[id]) return;
    this.pedidos.add(id);
    leerArchivoDePizarra(this.tutoriaId, id)
      .then((a: BinaryFileData) => this.api?.addFiles([a]))
      .catch((error) => {
        this.pedidos.delete(id);
        console.warn('No se pudo cargar una imagen de la pizarra:', error);
      });
  }

  moverPuntero(x: number, y: number, laser: boolean) {
    const ahora = performance.now();
    this.miPuntero = { x, y, en: ahora };
    if (this.participantes.size === 0 || ahora - this.ultimoPuntero < 60) return;
    this.ultimoPuntero = ahora;
    this.enviar({ tipo: 'puntero', x: Math.round(x), y: Math.round(y), laser });
  }

  recibirPuntero(id: string, x: number, y: number, laser: boolean) {
    this.punteros.set(id, { x, y, laser });
    if (id === this.siguiendo) this.acercar(x, y);
    this.pintarPunteros();
  }

  ponerParticipantes(participantes: Participante[]) {
    this.participantes = new Map(participantes.map((p) => [p.id, p]));
    for (const id of this.punteros.keys()) if (!this.participantes.has(id)) this.punteros.delete(id);
    this.pintarPunteros();
  }

  private pintarPunteros() {
    this.cuadro ||= requestAnimationFrame(() => {
      this.cuadro = 0;
      const colaboradores = new Map<SocketId, Collaborator>();
      let i = 0;
      for (const p of this.participantes.values()) {
        const color = COLORES[i++ % COLORES.length]!;
        const puntero = this.punteros.get(p.id);
        colaboradores.set(p.id as SocketId, {
          id: p.usuario_id,
          socketId: p.id as SocketId,
          username: p.nombre,
          color: { background: color, stroke: color },
          ...(puntero ? { pointer: { x: puntero.x, y: puntero.y, tool: puntero.laser ? 'laser' : 'pointer' }, button: puntero.laser ? 'down' : 'up' } : {}),
        });
      }
      this.api?.updateScene({ collaborators: colaboradores });
    });
  }

  private acercar(x: number, y: number) {
    const v = this.api?.getAppState();
    if (!v) return;
    const [ancho, alto] = [v.width / v.zoom.value, v.height / v.zoom.value];
    const [dx, dy] = [x + v.scrollX, y + v.scrollY];
    const borde = 0.08;
    if (dx > ancho * borde && dx < ancho * (1 - borde) && dy > alto * borde && dy < alto * (1 - borde)) return;
    this.api!.updateScene({ appState: { scrollX: ancho / 2 - x, scrollY: alto / 2 - y } as Pick<AppState, 'scrollX' | 'scrollY'> });
  }

  /** Dónde señala el tutor, en píxeles del lienzo. Si lleva unos segundos quieto, no se muestra en la grabación. */
  punteroEnElLienzo(): { x: number; y: number } | null {
    const v = this.api?.getAppState();
    if (!v || !this.miPuntero || performance.now() - this.miPuntero.en > 4000) return null;
    const escala = v.zoom.value * devicePixelRatio;
    return { x: (this.miPuntero.x + v.scrollX) * escala, y: (this.miPuntero.y + v.scrollY) * escala };
  }

  /** Inserta una ecuación en el centro de la vista, o reemplaza la que se está editando. */
  ponerEcuacion({ latex, svg, ancho, alto }: { latex: string; svg: string; ancho: number; alto: number }, reemplaza?: string) {
    const { api, lib } = this;
    if (!api || !lib) return;
    const id = crypto.randomUUID() as BinaryFileData['id'];
    const dataURL = `data:image/svg+xml;base64,${btoa(String.fromCharCode(...new TextEncoder().encode(svg)))}` as BinaryFileData['dataURL'];
    api.addFiles([{ id, mimeType: 'image/svg+xml', dataURL, created: Date.now() }]);
    const todos = api.getSceneElementsIncludingDeleted();
    const v = api.getAppState();
    if (reemplaza) {
      api.updateScene({
        elements: todos.map((e) => (e.id === reemplaza && e.type === 'image' ? lib.newElementWith(e, { fileId: id, width: ancho, height: alto, customData: { latex } }) : e)),
        captureUpdate: lib.CaptureUpdateAction.IMMEDIATELY,
      });
      return;
    }
    const [nueva] = lib.convertToExcalidrawElements([
      { type: 'image', fileId: id, status: 'saved', width: ancho, height: alto, x: v.width / v.zoom.value / 2 - v.scrollX - ancho / 2, y: v.height / v.zoom.value / 2 - v.scrollY - alto / 2, customData: { latex } },
    ] as Parameters<Excalidraw['convertToExcalidrawElements']>[0]);
    api.updateScene({ elements: [...todos, nueva!], appState: { selectedElementIds: { [nueva!.id]: true } } as unknown as AppState, captureUpdate: lib.CaptureUpdateAction.IMMEDIATELY });
  }

  /** La ecuación seleccionada, si hay una sola y es una ecuación. */
  ecuacionElegida(): { id: string; latex: string } | null {
    const elegidos = Object.keys(this.api?.getAppState().selectedElementIds ?? {});
    const e = elegidos.length === 1 ? this.api!.getSceneElements().find((x) => x.id === elegidos[0]) : undefined;
    const latex: unknown = e?.customData?.latex;
    return e && typeof latex === 'string' ? { id: e.id, latex } : null;
  }

  get colorDelLapiz(): string {
    return this.api?.getAppState().currentItemStrokeColor ?? '#1e1e1e';
  }

  async descargar(titulo: string, inicio: string) {
    const { guardarPdf } = await import('@/lib/pizarra-pdf');
    await guardarPdf({ titulo, inicio, elementos: this.api?.getSceneElements() ?? [], archivos: this.api?.getFiles() ?? {} });
  }

  soltar() {
    clearTimeout(this.envio);
    cancelAnimationFrame(this.cuadro);
    this.difundir();
    this.api = null;
  }
}
