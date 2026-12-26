import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { type WebSocket, WebSocketServer } from 'ws';
import { registrarUso } from '../../comun/avisos.js';
import { bd, json, sql } from '../../comun/bd.js';
import { sumarMinutos } from '../../comun/fechas.js';
import { buscarSesion, COOKIE, origenPermitido, type UsuarioSesion } from '../../comun/sesion.js';
import { abierta, finalizarTutoria, MINUTOS_ANTES, participaEn, type Tutoria } from '../agenda/servicio.js';
import { servidoresDeHielo } from './hielo.js';
import { Pizarra } from './pizarra.js';

/** Códigos con los que el servidor cierra la conexión. El navegador los traduce a un mensaje. */
export const CIERRE = { sin_sesion: 4401, sin_acceso: 4403, no_abierta: 4425, reemplazada: 4409, terminada: 4410 } as const;

interface Participante {
  id: string;
  usuario_id: string;
  nombre: string;
  apellido: string;
  tiene_foto: boolean;
  es_tutor: boolean;
  microfono: boolean;
  camara: boolean;
  mano: boolean;
  /** No quiere recibir video: los demás dejan de enviárselo. */
  ahorro: boolean;
}

interface Conexion {
  socket: WebSocket;
  participante: Participante;
  viva: boolean;
  /** Mensajes que puede enviar en este segundo. Protege la sala de un navegador que se descontrole. */
  credito: number;
}

interface Mensaje {
  id: number;
  usuario_id: string;
  nombre: string;
  texto: string;
  creado_en: Date;
}

class Sala {
  readonly conexiones = new Map<string, Conexion>();
  private guardado: NodeJS.Timeout | undefined;

  constructor(
    readonly tutoria: Tutoria,
    readonly pizarra: Pizarra,
    readonly archivos: Set<string>,
    readonly mensajes: Mensaje[],
    public grabando: boolean,
  ) {}

  difundir(mensaje: object, excepto?: string) {
    const texto = JSON.stringify(mensaje);
    for (const [id, c] of this.conexiones) if (id !== excepto && c.socket.readyState === c.socket.OPEN) c.socket.send(texto);
  }

  /** Guarda la pizarra dos segundos después del último cambio, no en cada trazo. */
  programarGuardado() {
    this.guardado ??= setTimeout(() => {
      this.guardar().catch((error) => console.error('No se pudo guardar la pizarra:', error.message));
    }, 2000);
  }

  async guardar() {
    clearTimeout(this.guardado);
    this.guardado = undefined;
    await bd.ejecutar(sql`
      INSERT INTO pizarras (tutoria_id, elementos) VALUES (${this.tutoria.id}, ${json(this.pizarra.visibles())}::jsonb)
      ON CONFLICT (tutoria_id) DO UPDATE SET elementos = EXCLUDED.elementos, actualizada_en = now()`);
  }
}

const MENSAJES = 200;
const salas = new Map<string, Promise<Sala>>();

function obtenerSala(tutoria: Tutoria): Promise<Sala> {
  let sala = salas.get(tutoria.id);
  if (!sala) {
    sala = (async () => {
      const [pizarra, archivos, mensajes, grabacion] = await Promise.all([
        bd.fila<{ elementos: unknown[] }>(sql`SELECT elementos FROM pizarras WHERE tutoria_id = ${tutoria.id}`),
        bd.filas<{ archivo_id: string }>(sql`SELECT archivo_id FROM pizarra_archivos WHERE tutoria_id = ${tutoria.id}`),
        bd.filas<Mensaje>(sql`
          SELECT s.id, s.usuario_id, u.nombre || ' ' || u.apellido AS nombre, s.texto, s.creado_en FROM mensajes_sala s JOIN usuarios u ON u.id = s.usuario_id
          WHERE s.tutoria_id = ${tutoria.id} ORDER BY s.id DESC LIMIT ${MENSAJES}`),
        bd.fila(sql`SELECT 1 AS si FROM grabaciones WHERE tutoria_id = ${tutoria.id} AND estado = 'grabando'`),
      ]);
      return new Sala(tutoria, new Pizarra(pizarra?.elementos), new Set(archivos.map((a) => a.archivo_id)), mensajes.reverse(), Boolean(grabacion));
    })();
    salas.set(tutoria.id, sala);
    sala.catch(() => salas.delete(tutoria.id));
  }
  return sala;
}

/** Avisa a la sala, si hay alguien conectado. Lo usan las rutas de grabación y de archivos de la pizarra. */
export async function avisarSala(tutoriaId: string, mensaje: { tipo: string; [dato: string]: unknown }) {
  const sala = await salas.get(tutoriaId);
  if (!sala) return;
  if (mensaje.tipo === 'grabacion') sala.grabando = Boolean(mensaje.activa);
  if (mensaje.tipo === 'archivo') sala.archivos.add(String(mensaje.id));
  sala.difundir(mensaje);
}

/** Echa a todos y guarda la pizarra. Se usa al terminar la tutoría. */
export async function cerrarSala(tutoriaId: string) {
  const sala = await salas.get(tutoriaId);
  if (!sala) return;
  await sala.guardar();
  sala.difundir({ tipo: 'fin' });
  for (const { socket } of sala.conexiones.values()) socket.close(CIERRE.terminada);
  salas.delete(tutoriaId);
}

const leerCookie = (peticion: IncomingMessage) =>
  peticion.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);

/** Decide si el usuario puede entrar. Devuelve la tutoría o el código con el que se cierra la conexión. */
async function autorizar(tutoriaId: string, usuario: UsuarioSesion | null): Promise<Tutoria | number> {
  if (!usuario) return CIERRE.sin_sesion;
  const tutoria = await bd.fila<Tutoria>(sql`SELECT * FROM tutorias WHERE id = ${tutoriaId} AND modalidad = 'en_linea'`);
  if (!tutoria || !(await participaEn(tutoria, usuario))) return CIERRE.sin_acceso;
  if (!abierta(tutoria)) return CIERRE.terminada;
  // El tutor puede entrar antes para preparar la pizarra.
  const abre = sumarMinutos(tutoria.inicio, -MINUTOS_ANTES);
  if (tutoria.tutor_id !== usuario.id && abre > new Date()) return CIERRE.no_abierta;
  return tutoria;
}

async function registrarEntrada(tutoria: Tutoria, usuario: UsuarioSesion) {
  if (sumarMinutos(tutoria.inicio, -MINUTOS_ANTES) > new Date()) return;
  if (tutoria.tutor_id === usuario.id) {
    await bd.ejecutar(sql`UPDATE tutorias SET estado = 'en_curso', iniciada_en = coalesce(iniciada_en, now()) WHERE id = ${tutoria.id} AND estado = 'programada'`);
  } else {
    const primera = await bd.ejecutar(sql`
      UPDATE inscripciones SET asistencia_en = now(), metodo = 'sala'
      WHERE tutoria_id = ${tutoria.id} AND estudiante_id = ${usuario.id} AND estado = 'inscrito' AND asistencia_en IS NULL`);
    if (primera) registrarUso(usuario.id, 'asistencia', tutoria.id, { metodo: 'sala' });
  }
}

async function entrar(socket: WebSocket, tutoria: Tutoria, usuario: UsuarioSesion) {
  // Lo que el navegador envíe mientras se prepara la sala se atiende después, en orden.
  const pendientes: string[] = [];
  const acumular = (datos: Buffer) => pendientes.push(String(datos));
  socket.on('message', acumular);

  // La sala se borra de la memoria cuando sale el último. Si eso pasó mientras se esperaba, se pide otra vez.
  // De aquí hasta agregar la conexión no hay esperas, para que nadie quede en una sala que ya no existe.
  let promesa = obtenerSala(tutoria);
  let sala = await promesa;
  while (salas.get(tutoria.id) !== promesa) {
    promesa = obtenerSala(tutoria);
    sala = await promesa;
  }
  if (socket.readyState !== socket.OPEN) return;

  for (const [id, c] of sala.conexiones) {
    if (c.participante.usuario_id === usuario.id) {
      c.socket.close(CIERRE.reemplazada);
      sala.conexiones.delete(id);
      sala.difundir({ tipo: 'sale', id });
    }
  }

  const participante: Participante = {
    id: randomUUID(),
    usuario_id: usuario.id,
    nombre: usuario.nombre,
    apellido: usuario.apellido,
    tiene_foto: usuario.tiene_foto,
    es_tutor: tutoria.tutor_id === usuario.id,
    microfono: false,
    camara: false,
    mano: false,
    ahorro: false,
  };
  const conexion: Conexion = { socket, participante, viva: true, credito: 120 };
  socket.send(
    JSON.stringify({
      tipo: 'bienvenida',
      yo: participante.id,
      participantes: [...sala.conexiones.values()].map((c) => c.participante),
      elementos: sala.pizarra.todos(),
      archivos: [...sala.archivos],
      mensajes: sala.mensajes,
      hielo: servidoresDeHielo(usuario.id),
      grabando: sala.grabando,
    }),
  );
  sala.conexiones.set(participante.id, conexion);
  sala.difundir({ tipo: 'entra', participante }, participante.id);

  const atender = (texto: string) => recibir(sala, conexion, texto).catch((error) => console.error('Mensaje de sala no procesado:', error.message));
  socket.off('message', acumular);
  pendientes.forEach(atender);
  socket.on('message', (datos) => void atender(String(datos)));
  socket.on('pong', () => (conexion.viva = true));
  socket.on('close', () => {
    if (!sala.conexiones.delete(participante.id)) return;
    sala.difundir({ tipo: 'sale', id: participante.id });
    if (sala.conexiones.size === 0) {
      sala
        .guardar()
        .catch((error) => console.error('No se pudo guardar la pizarra:', error.message))
        .finally(() => {
          if (sala.conexiones.size === 0) salas.delete(tutoria.id);
        });
    }
  });
  await registrarEntrada(tutoria, usuario);
}

async function recibir(sala: Sala, conexion: Conexion, texto: string) {
  if (conexion.credito-- <= 0) return;
  const m = JSON.parse(texto) as { tipo?: string; [dato: string]: unknown };
  const { participante } = conexion;
  switch (m.tipo) {
    // La videollamada va directo entre navegadores: el servidor solo pasa los mensajes para acordar la conexión.
    case 'senal': {
      const destino = sala.conexiones.get(String(m.para));
      destino?.socket.send(JSON.stringify({ tipo: 'senal', de: participante.id, datos: m.datos }));
      return;
    }
    case 'estado': {
      for (const campo of ['microfono', 'camara', 'mano', 'ahorro'] as const) {
        if (typeof m[campo] === 'boolean') participante[campo] = m[campo];
      }
      sala.difundir({ tipo: 'estado', participante }, participante.id);
      return;
    }
    case 'pizarra': {
      const elementos = sala.pizarra.aplicar(m.elementos);
      if (elementos.length === 0) return;
      sala.difundir({ tipo: 'pizarra', elementos }, participante.id);
      sala.programarGuardado();
      return;
    }
    case 'puntero': {
      if (typeof m.x !== 'number' || typeof m.y !== 'number') return;
      sala.difundir({ tipo: 'puntero', id: participante.id, x: m.x, y: m.y, laser: m.laser === true }, participante.id);
      return;
    }
    case 'mensaje': {
      const contenido = String(m.texto ?? '').trim().slice(0, 1000);
      if (!contenido) return;
      const fila = await bd.fila<{ id: number; creado_en: Date }>(sql`
        INSERT INTO mensajes_sala (tutoria_id, usuario_id, texto) VALUES (${sala.tutoria.id}, ${participante.usuario_id}, ${contenido}) RETURNING id, creado_en`);
      const mensaje = { ...fila!, usuario_id: participante.usuario_id, nombre: `${participante.nombre} ${participante.apellido}`, texto: contenido };
      sala.mensajes.push(mensaje);
      if (sala.mensajes.length > MENSAJES) sala.mensajes.shift();
      sala.difundir({ tipo: 'mensaje', mensaje });
      return;
    }
    case 'terminar': {
      if (!participante.es_tutor || sala.tutoria.inicio > new Date()) return;
      await finalizarTutoria(sala.tutoria.id);
      await cerrarSala(sala.tutoria.id);
      return;
    }
  }
}

/** Atiende las conexiones WebSocket de las salas en /ws/sala/:id sobre el mismo servidor de la API. */
export function conectarSalas(servidor: Server): () => Promise<void> {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  const alSubir = async (peticion: IncomingMessage, enchufe: Duplex, cabeza: Buffer) => {
    const ruta = /^\/ws\/sala\/([0-9a-f-]{36})$/.exec(new URL(peticion.url ?? '/', 'http://sala').pathname);
    if (!ruta || !peticion.headers.origin || !origenPermitido(peticion.headers.origin)) {
      enchufe.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    enchufe.on('error', () => {});
    try {
      const usuario = await buscarSesion(leerCookie(peticion));
      const acceso = await autorizar(ruta[1]!, usuario);
      wss.handleUpgrade(peticion, enchufe, cabeza, (socket) => {
        socket.on('error', () => {});
        if (typeof acceso === 'number') return socket.close(acceso);
        entrar(socket, acceso, usuario!).catch((error) => {
          console.error('No se pudo entrar a la sala:', error);
          socket.close(1011);
        });
      });
    } catch (error) {
      console.error('Falló la conexión a la sala:', error);
      enchufe.destroy();
    }
  };
  servidor.on('upgrade', alSubir);

  const abiertas = async () => (await Promise.allSettled(salas.values())).flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));

  // Detecta a quien perdió la conexión sin despedirse, por ejemplo al quedarse sin señal.
  const pulso = setInterval(async () => {
    for (const sala of await abiertas()) {
      for (const c of sala.conexiones.values()) {
        if (!c.viva) c.socket.terminate();
        else {
          c.viva = false;
          c.socket.ping();
        }
      }
    }
  }, 15_000);
  const recarga = setInterval(async () => {
    for (const sala of await abiertas()) for (const c of sala.conexiones.values()) c.credito = 120;
  }, 1000);

  return async () => {
    clearInterval(pulso);
    clearInterval(recarga);
    servidor.off('upgrade', alSubir);
    for (const sala of await abiertas()) {
      await sala.guardar().catch(() => {});
      for (const c of sala.conexiones.values()) c.socket.close(1001);
    }
    salas.clear();
    wss.close();
  };
}
