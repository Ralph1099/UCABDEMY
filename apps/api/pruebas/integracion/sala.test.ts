import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { App } from '../../src/app.js';
import { bd, sql } from '../../src/comun/bd.js';
import { conectarSalas } from '../../src/modulos/tutorias-en-linea/sala.js';
import { almacen, cola, iniciar, materia, persona, type Persona } from '../apoyo.js';

let app: App;
let cerrar: () => Promise<void>;
let puerto: number;
beforeAll(async () => {
  app = await iniciar();
  cerrar = conectarSalas(app.server);
  await app.listen({ port: 0, host: '127.0.0.1' });
  puerto = (app.server.address() as AddressInfo).port;
});
afterAll(async () => {
  await cerrar();
  await app.close();
});

type Mensaje = { tipo: string; [dato: string]: any };

/** Navegador simulado: guarda lo que recibe y permite esperar un mensaje. */
class Navegador {
  recibidos: Mensaje[] = [];
  cierre?: number;
  private avisar = () => {};
  constructor(readonly socket: WebSocket) {
    socket.on('message', (d) => {
      this.recibidos.push(JSON.parse(String(d)));
      this.avisar();
    });
    socket.on('close', (codigo) => {
      this.cierre = codigo;
      this.avisar();
    });
    socket.on('error', () => {});
  }
  async hasta<T>(condicion: () => T | undefined | false, que: string): Promise<T> {
    const limite = Date.now() + 4000;
    for (;;) {
      const valor = condicion();
      if (valor) return valor;
      if (Date.now() > limite) throw new Error(`No llegó: ${que}. Recibidos: ${this.recibidos.map((m) => m.tipo).join(', ')} cierre=${this.cierre}`);
      await new Promise<void>((r) => {
        this.avisar = r;
        setTimeout(r, 100);
      });
    }
  }
  mensaje = (tipo: string, filtro: (m: Mensaje) => boolean = () => true) => this.hasta(() => this.recibidos.find((m) => m.tipo === tipo && filtro(m)), tipo);
  enviar = (m: object) => this.socket.send(JSON.stringify(m));
}
const entrar = (tutoria: string, quien?: Persona, origen = 'http://localhost:3100') =>
  new Navegador(new WebSocket(`ws://127.0.0.1:${puerto}/ws/sala/${tutoria}`, { headers: { origin: origen, ...(quien ? { cookie: quien.cookie } : {}) } }));

async function preparar(minutos = 0, estudiantes = 1) {
  const tutor = await persona(app, { materias: ['FING-02003'], nombre: 'Tutora' });
  const { datos } = await tutor.pedir<{ id: string }>('POST', '/tutorias', {
    modalidad: 'en_linea', materia_id: await materia('FING-02003'), titulo: 'Derivadas en vivo', inicio: new Date(Date.now() + 3_600_000).toISOString(), minutos: 60, cupo: 5,
  });
  const alumnos = await Promise.all(Array.from({ length: estudiantes }, () => persona(app)));
  for (const a of alumnos) await a.pedir('POST', `/tutorias/${datos.id}/inscripcion`);
  await bd.ejecutar(sql`UPDATE tutorias SET inicio = now() - make_interval(mins => ${minutos}), fin = now() + interval '1 hour' WHERE id = ${datos.id}`);
  return { id: datos.id, tutor, alumnos };
}
const trazo = (id: string, version = 1, mas = {}) => ({ id, type: 'freedraw', version, versionNonce: 5, index: id, points: [[0, 0]], ...mas });

describe('acceso a la sala', () => {
  it('solo entran el tutor y los inscritos, desde la propia aplicación', async () => {
    const { id, tutor } = await preparar();
    const intruso = entrar(id, await persona(app));
    await intruso.hasta(() => intruso.cierre === 4403, 'cierre 4403');
    const anonimo = entrar(id);
    await anonimo.hasta(() => anonimo.cierre === 4401, 'cierre 4401');
    const otroSitio = entrar(id, tutor, 'https://malicioso.com');
    await otroSitio.hasta(() => otroSitio.cierre === 1006, 'rechazo');
  });

  it('abre quince minutos antes; el tutor puede entrar antes a preparar la pizarra', async () => {
    const { id, tutor, alumnos } = await preparar(-40);
    const alumno = entrar(id, alumnos[0]);
    await alumno.hasta(() => alumno.cierre === 4425, 'cierre 4425');
    const t = entrar(id, tutor);
    await t.mensaje('bienvenida');
    expect((await tutor.pedir('GET', `/tutorias/${id}`)).datos).toMatchObject({ estado: 'programada' });
    t.socket.close();
  });

  it('registra la asistencia al entrar y abre la sesión cuando llega el tutor', async () => {
    const { id, tutor, alumnos } = await preparar();
    const [t, a] = [entrar(id, tutor), entrar(id, alumnos[0])];
    const hola = await a.mensaje('bienvenida');
    expect(hola.hielo[0]).toMatchObject({ urls: ['turn:localhost:3478'], username: expect.stringContaining(alumnos[0]!.id), credential: expect.any(String) });
    await t.mensaje('bienvenida');
    await expect.poll(async () => (await alumnos[0]!.pedir<{ mi_asistencia: string | null }>('GET', `/tutorias/${id}`)).datos).toMatchObject({ estado: 'en_curso', mi_asistencia: expect.any(String) });
    // Abrir la sala en otra pestaña reemplaza a la anterior.
    const otra = entrar(id, alumnos[0]);
    await otra.mensaje('bienvenida');
    await a.hasta(() => a.cierre === 4409, 'cierre 4409');
    t.socket.close();
    otra.socket.close();
  });
});

describe('trabajo en la sala', () => {
  it('tutor y estudiante escriben en la misma pizarra, y se conserva al salir', async () => {
    const { id, tutor, alumnos } = await preparar();
    const [t, a] = [entrar(id, tutor), entrar(id, alumnos[0])];
    await Promise.all([t.mensaje('bienvenida'), a.mensaje('bienvenida')]);
    t.enviar({ tipo: 'pizarra', elementos: [trazo('a1')] });
    expect((await a.mensaje('pizarra')).elementos[0].id).toBe('a1');
    a.enviar({ tipo: 'pizarra', elementos: [trazo('a1', 2, { x: 9 }), trazo('b1')] });
    expect((await t.mensaje('pizarra')).elementos.map((e: { id: string }) => e.id)).toEqual(['a1', 'b1']);

    t.socket.close();
    a.socket.close();
    const leer = async () => (await alumnos[0]!.pedir<{ elementos: { id: string; x?: number }[] }>('GET', `/tutorias/${id}/pizarra`)).datos.elementos;
    await expect.poll(leer).toMatchObject([{ id: 'a1', x: 9 }, { id: 'b1' }]);
    const vuelve = entrar(id, alumnos[0]);
    expect((await vuelve.mensaje('bienvenida')).elementos).toHaveLength(2);
    vuelve.socket.close();
  });

  it('pasa la señalización de la videollamada solo a su destinatario', async () => {
    const { id, tutor, alumnos } = await preparar(0, 2);
    const [t, a, b] = [entrar(id, tutor), entrar(id, alumnos[0]), entrar(id, alumnos[1])];
    const [, yoA] = await Promise.all([t.mensaje('bienvenida'), a.mensaje('bienvenida'), b.mensaje('bienvenida')]);
    t.enviar({ tipo: 'senal', para: yoA.yo, datos: { sdp: 'oferta' } });
    expect((await a.mensaje('senal')).datos).toEqual({ sdp: 'oferta' });
    t.enviar({ tipo: 'estado', camara: true, microfono: true, ahorro: 'dato raro' });
    expect((await b.mensaje('estado')).participante).toMatchObject({ camara: true, microfono: true, ahorro: false, es_tutor: true });
    expect(b.recibidos.some((m) => m.tipo === 'senal')).toBe(false);
    for (const n of [t, a, b]) n.socket.close();
  });

  it('guarda el chat y las imágenes de la pizarra', async () => {
    const { id, tutor, alumnos } = await preparar();
    const [t, a] = [entrar(id, tutor), entrar(id, alumnos[0])];
    await Promise.all([t.mensaje('bienvenida'), a.mensaje('bienvenida')]);
    a.enviar({ tipo: 'mensaje', texto: '  ¿Puedes repetir?  ' });
    expect((await t.mensaje('mensaje')).mensaje).toMatchObject({ texto: '¿Puedes repetir?', usuario_id: alumnos[0]!.id });

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const ruta = `/tutorias/${id}/pizarra/archivos/ecuacion-1`;
    expect((await alumnos[0]!.pedir('PUT', ruta, svg, { headers: { 'content-type': 'image/svg+xml' } })).estado).toBe(204);
    expect((await t.mensaje('archivo')).id).toBe('ecuacion-1');
    const leida = await tutor.pedir('GET', ruta);
    expect(leida.encabezados).toMatchObject({ 'content-type': 'image/svg+xml', 'content-security-policy': expect.stringContaining('sandbox') });
    expect((await (await persona(app)).pedir('GET', ruta)).estado).toBe(403);
    t.socket.close();
    a.socket.close();
    const c = entrar(id, alumnos[0]);
    expect(await c.mensaje('bienvenida')).toMatchObject({ mensajes: [{ texto: '¿Puedes repetir?' }], archivos: ['ecuacion-1'] });
    c.socket.close();
  });

  it('al terminar saca a todos y ya no se puede entrar', async () => {
    const { id, tutor, alumnos } = await preparar(5);
    const [t, a] = [entrar(id, tutor), entrar(id, alumnos[0])];
    await Promise.all([t.mensaje('bienvenida'), a.mensaje('bienvenida')]);
    a.enviar({ tipo: 'terminar' }); // un estudiante no puede
    t.enviar({ tipo: 'mensaje', texto: 'sigo aquí' });
    await a.mensaje('mensaje');
    t.enviar({ tipo: 'terminar' });
    await a.hasta(() => a.cierre === 4410, 'cierre 4410');
    const tarde = entrar(id, alumnos[0]);
    await tarde.hasta(() => tarde.cierre === 4410, 'cierre 4410');
  });
});

describe('grabación', () => {
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200)]);
  it('solo graba el tutor, avisa a la sala y la ven los inscritos', async () => {
    const { id, tutor, alumnos } = await preparar();
    const a = entrar(id, alumnos[0]);
    await a.mensaje('bienvenida');
    expect((await alumnos[0]!.pedir('POST', `/tutorias/${id}/grabaciones`, { tipo: 'video/webm' })).estado).toBe(403);
    const { datos } = await tutor.pedir<{ id: string; subida_id: string }>('POST', `/tutorias/${id}/grabaciones`, { tipo: 'video/webm;codecs=vp9' });
    await a.mensaje('grabacion', (m) => m.activa === true);
    await tutor.pedir('PUT', `/subidas/${datos.subida_id}/partes/1`, webm, { headers: { 'content-type': 'application/octet-stream' } });
    expect((await tutor.pedir('POST', `/grabaciones/${datos.id}/cierre`)).datos).toEqual({ estado: 'en_proceso' });
    await a.mensaje('grabacion', (m) => m.activa === false);
    expect(cola.de('preparar-grabacion')).toContainEqual({ grabacionId: datos.id });

    // Se simula la conversión para probar los permisos.
    await almacen.guardar(`grabaciones/${datos.id}.mp4`, Buffer.from('video'), 'video/mp4');
    await bd.ejecutar(sql`UPDATE grabaciones SET estado = 'lista', clave = ${`grabaciones/${datos.id}.mp4`} WHERE id = ${datos.id}`);
    expect((await alumnos[0]!.pedir('GET', `/grabaciones/${datos.id}/medio`)).estado).toBe(200);
    expect((await (await persona(app)).pedir('GET', `/grabaciones/${datos.id}/medio`)).estado).toBe(403);
    expect((await alumnos[0]!.pedir<{ grabaciones: object[] }>('GET', `/tutorias/${id}/recursos`)).datos.grabaciones).toEqual([expect.objectContaining({ id: datos.id, estado: 'lista' })]);

    // Para llevarla a la biblioteca hace falta confirmar la autorización de los participantes.
    const ficha = { titulo: 'Clase grabada', materia_id: await materia('FING-02003') };
    expect((await tutor.pedir('POST', `/grabaciones/${datos.id}/publicacion`, ficha)).estado).toBe(400);
    expect((await tutor.pedir('POST', `/grabaciones/${datos.id}/publicacion`, { ...ficha, con_autorizacion: true })).estado).toBe(201);
    expect(almacen.objetos.has(`grabaciones/${datos.id}.mp4`)).toBe(true);
    a.socket.close();
  });
});
