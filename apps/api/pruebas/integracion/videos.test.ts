import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { App } from '../../src/app.js';
import { bd, json, sql } from '../../src/comun/bd.js';
import { mantener } from '../../src/comun/mantenimiento.js';
import { ffmpeg } from '../../src/comun/medios.js';
import { completarSubida } from '../../src/comun/subidas.js';
import { convertirVideo, indexarMaterial, indexarVideo, videoFallido } from '../../src/modulos/videos/proceso.js';
import { almacen, cola, iniciar, materia, persona, type Persona, subir, tema, videoListo } from '../apoyo.js';

let app: App;
let autor: Persona;
let otro: Persona;
let carpeta: string;
let clip: Buffer;

beforeAll(async () => {
  app = await iniciar();
  [autor, otro] = [await persona(app, { nombre: 'Autora' }), await persona(app)];
  carpeta = await mkdtemp(path.join(os.tmpdir(), 'ucabdemy-'));
  // Dos segundos de video HD con un tono, hechos con el mismo ffmpeg que usa el sistema.
  const ruta = path.join(carpeta, 'clip.mp4');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-pix_fmt', 'yuv420p', '-shortest', ruta]);
  clip = await readFile(ruta);
});
afterAll(() => rm(carpeta, { recursive: true, force: true }));

const publicar = async (contenido: Buffer, titulo = 'Regla de la cadena paso a paso') => {
  const subida_id = await subir(autor, 'video', contenido, 'clase.mp4');
  const { datos } = await autor.pedir<{ id: string }>('POST', '/videos', {
    subida_id, titulo, materia_id: await materia('FING-02003'), tema_id: await tema('FING-02003', 'Regla de la cadena'),
  });
  return datos.id;
};

describe('carga y conversión', () => {
  it('sube por partes, convierte a dos resoluciones y audio, y publica', async () => {
    const id = await publicar(clip);
    expect(cola.de('convertir-video')).toContainEqual({ videoId: id });
    // Mientras se convierte solo lo ve su autora.
    expect((await otro.pedir('GET', `/videos/${id}`)).estado).toBe(404);
    expect((await autor.pedir<{ estado: string }>('GET', `/videos/${id}`)).datos.estado).toBe('en_proceso');

    await convertirVideo({ videoId: id });
    const { datos } = await otro.pedir<{ estado: string; duracion_s: number; calidades: { calidad: string }[]; puede_editar: boolean }>('GET', `/videos/${id}`);
    expect(datos).toMatchObject({ estado: 'publicado', puede_editar: false });
    expect(datos.duracion_s).toBeCloseTo(2, 0);
    expect(datos.calidades.map((c) => c.calidad).sort()).toEqual(['360p', '720p', 'audio']);
    expect(cola.de('transcribir-video')).toContainEqual({ videoId: id });
    expect([...almacen.objetos.keys()].filter((c) => c.startsWith('subidas/'))).toEqual([]);

    const parte = await otro.pedir('GET', `/videos/${id}/medios/360p`, undefined, { headers: { range: 'bytes=0-99' } });
    expect(parte.estado).toBe(206);
    expect(parte.encabezados['content-range']).toMatch(/^bytes 0-99\/\d+$/);
    expect((await otro.pedir('GET', `/videos/${id}/miniatura`)).encabezados['content-type']).toBe('image/jpeg');
  });

  it('rechaza un archivo que no es un video aunque tenga extensión .mp4', async () => {
    await expect(subir(autor, 'video', Buffer.from('MZ esto es un programa disfrazado'), 'virus.mp4')).rejects.toThrow('no parece un video');
  });

  it('avisa con una razón clara si el archivo está dañado', async () => {
    const id = await publicar(Buffer.concat([Buffer.from('\0\0\0\x20ftypisom', 'latin1'), Buffer.alloc(500)]), 'Archivo dañado');
    await convertirVideo({ videoId: id });
    const { datos } = await autor.pedir<{ estado: string; error: string }>('GET', `/videos/${id}`);
    expect(datos).toMatchObject({ estado: 'error', error: 'El archivo no tiene imagen de video, o está dañado.' });
  });

  it('si la conversión se interrumpe se repite, y al agotar los intentos lo explica sin tocar lo ya publicado', async () => {
    const [aMedias, listo] = [await publicar(clip, 'Interrumpido'), await videoListo(autor, { codigo: 'FING-02003', titulo: 'Ya convertido' })];
    const { clave_original } = (await bd.fila<{ clave_original: string }>(sql`SELECT clave_original FROM videos WHERE id = ${aMedias}`))!;
    const original = almacen.objetos.get(clave_original)!;
    almacen.objetos.delete(clave_original);
    await expect(convertirVideo({ videoId: aMedias })).rejects.toThrow(); // el almacenamiento todavía no responde
    expect((await autor.pedir<{ estado: string }>('GET', `/videos/${aMedias}`)).datos.estado).toBe('en_proceso');
    almacen.objetos.set(clave_original, original);
    await convertirVideo({ videoId: aMedias });
    expect((await autor.pedir<{ estado: string }>('GET', `/videos/${aMedias}`)).datos.estado).toBe('publicado');

    // El equipo se apagó justo después de publicar: repetir el trabajo no lo daña, aunque el original ya no exista.
    await convertirVideo({ videoId: aMedias });
    await videoFallido({ videoId: listo });
    for (const id of [aMedias, listo]) expect((await otro.pedir<{ estado: string }>('GET', `/videos/${id}`)).datos.estado).toBe('publicado');

    const perdido = await publicar(clip, 'Sin remedio');
    await videoFallido({ videoId: perdido });
    expect((await autor.pedir('GET', `/videos/${perdido}`)).datos).toMatchObject({ estado: 'error', error: 'No se pudo convertir el video. Prueba con otro archivo o formato.' });
    expect((await autor.pedir('GET', '/notificaciones')).texto).toContain('No se pudo publicar \\"Sin remedio\\"');
  });

  it('cada persona tiene un límite de espacio, que fija la administración', async () => {
    const [admin, nueva] = [await persona(app, { rol: 'administrador' }), await persona(app)];
    const pedir = (tamano: number) => nueva.pedir<{ id: string }>('POST', '/subidas', { proposito: 'video', nombre: 'clase.mp4', tamano });
    const { datos } = await autor.pedir<{ usado: number; limite: number }>('GET', '/espacio');
    expect(datos.usado).toBeGreaterThan(0);
    expect(datos.limite).toBe(5e9);
    await admin.pedir('PATCH', '/admin/parametros', { espacio_por_persona_gb: 0.001 });
    expect((await pedir(900_000)).estado).toBe(201);
    const lleno = await pedir(1_100_000);
    expect(lleno.estado).toBe(409);
    expect(lleno.texto).toContain('No te queda espacio');
    await admin.pedir('PATCH', '/admin/parametros', { espacio_por_persona_gb: 5 });
  });

  it('no publica si faltan partes, y permite continuar la carga', async () => {
    const grande = Buffer.concat([clip, Buffer.alloc(6 * 1024 * 1024)]);
    const { datos } = await autor.pedir<{ id: string; tamano_parte: number }>('POST', '/subidas', { proposito: 'video', nombre: 'a.mp4', tamano: grande.length });
    const enviar = (n: number) =>
      autor.pedir('PUT', `/subidas/${datos.id}/partes/${n}`, grande.subarray((n - 1) * datos.tamano_parte, n * datos.tamano_parte), { headers: { 'content-type': 'application/octet-stream' } });
    await enviar(1);
    const ficha = { subida_id: datos.id, titulo: 'Incompleto', materia_id: await materia('FING-02003') };
    expect((await autor.pedir('POST', '/videos', ficha)).estado).toBe(409);
    expect((await autor.pedir<{ partes: number[] }>('GET', `/subidas/${datos.id}`)).datos.partes).toEqual([1]);
    expect((await otro.pedir('GET', `/subidas/${datos.id}`)).estado).toBe(404);
    await enviar(2);
    expect((await autor.pedir('POST', '/videos', ficha)).estado).toBe(201);
    // Repetir la petición, por ejemplo si se perdió la respuesta, no crea otro video.
    expect((await autor.pedir('POST', '/videos', ficha)).estado).toBe(200);
  });
});

describe('búsqueda por materia, tema y transcripción', () => {
  let cadena: string;
  let arreglos: string;
  beforeAll(async () => {
    cadena = await videoListo(autor, { codigo: 'FING-02003', tema: 'Regla de la cadena', titulo: 'Derivar funciones compuestas' });
    arreglos = await videoListo(autor, { codigo: 'FING-02008', tema: 'Arreglos', titulo: 'Recorrer una lista de números' });
    const guion: Record<string, string[]> = {
      [cadena]: ['Hoy vamos a ver cómo se deriva una función dentro de otra función.', 'Primero derivamos la función externa.', 'Después multiplicamos por la derivada de la función interna.'],
      [arreglos]: ['Para encontrar el elemento máximo usamos un ciclo.', 'La variable mayor guarda el valor más grande encontrado.'],
    };
    for (const [id, frases] of Object.entries(guion)) {
      const segmentos = frases.map((texto, i) => ({ inicio: 60 + i * 50, fin: 60 + i * 50 + 45, texto }));
      await bd.ejecutar(sql`INSERT INTO transcripciones (video_id, modelo, segmentos) VALUES (${id}, 'prueba', ${json(segmentos)}::jsonb)`);
      await indexarVideo({ videoId: id });
    }
  });
  type Lista = { videos: { id: string; coincidencia: { inicio_s: number; extracto: string } | null }[] };
  const buscar = async (consulta: string) => (await otro.pedir<Lista>('GET', `/videos?${consulta}`)).datos.videos;

  it('encuentra por lo que se dice en el video y señala el minuto', async () => {
    const [primero] = await buscar(`buscar=${encodeURIComponent('elemento máximo')}`);
    expect(primero!.id).toBe(arreglos);
    expect(primero!.coincidencia!.inicio_s).toBe(60);
    expect(primero!.coincidencia!.extracto).toContain('⟦máximo⟧');
  });
  it('no distingue acentos y tolera un error al escribir', async () => {
    expect((await buscar(`buscar=${encodeURIComponent('elemento maximo')}`))[0]!.id).toBe(arreglos);
    expect((await buscar(`buscar=${encodeURIComponent('regla de la cadna')}`)).map((v) => v.id)).toContain(cadena);
  });
  it('lo que no aparece queda anotado para la administración, sin decir quién lo buscó', async () => {
    for (const buscar of ['Fotosíntesis', 'fotosintesis']) expect((await otro.pedir<{ total: number }>('GET', `/videos?buscar=${encodeURIComponent(buscar)}`)).datos.total).toBe(0);
    const admin = await persona(app, { rol: 'administrador' });
    await vi.waitFor(async () => {
      const { busquedas } = (await admin.pedir<{ busquedas: object[] }>('GET', '/admin/busquedas')).datos;
      expect(busquedas).toEqual([{ texto: expect.stringMatching(/^fotos[ií]ntesis$/i), veces: 2, ultima: expect.any(String) }]);
    });
  });

  it('filtra por materia y tema', async () => {
    const programacion = await materia('FING-02008');
    expect((await buscar(`materia=${programacion}`)).map((v) => v.id)).toEqual([arreglos]);
    expect((await buscar(`tema=${await tema('FING-02003', 'Regla de la cadena')}`)).map((v) => v.id)).toContain(cadena);
    expect(await buscar(`buscar=derivada&materia=${programacion}`)).toEqual([]);
  });
  it('corregir la transcripción cambia los resultados; un desconocido no puede hacerlo', async () => {
    const { segmentos } = (await autor.pedir<{ segmentos: { texto: string }[] }>('GET', `/videos/${arreglos}/transcripcion`)).datos;
    const textos = segmentos.map((s) => s.texto.replace('máximo', 'pivote'));
    expect((await otro.pedir('PUT', `/videos/${arreglos}/transcripcion`, { textos })).estado).toBe(403);
    expect((await autor.pedir('PUT', `/videos/${arreglos}/transcripcion`, { textos })).estado).toBe(204);
    await indexarVideo({ videoId: arreglos });
    expect((await buscar('buscar=pivote'))[0]!.id).toBe(arreglos);
    expect((await otro.pedir('GET', `/videos/${arreglos}/subtitulos.vtt`)).texto).toContain('00:01:00.000 --> 00:01:45.000\nPara encontrar el elemento pivote');
  });
});

describe('comunidad', () => {
  it('valora una vez por persona, y nadie valora su propio video', async () => {
    const id = await videoListo(autor, { codigo: 'FING-02009', titulo: 'Tablas de verdad' });
    expect((await autor.pedir('PUT', `/videos/${id}/valoracion`, { puntaje: 5 })).estado).toBe(403);
    await otro.pedir('PUT', `/videos/${id}/valoracion`, { puntaje: 2 });
    const r = await otro.pedir('PUT', `/videos/${id}/valoracion`, { puntaje: 4 });
    expect(r.datos).toEqual({ votos: 1, valoracion: 4 });
    expect((await otro.pedir('PUT', `/videos/${id}/valoracion`, { puntaje: null })).datos).toEqual({ votos: 0, valoracion: null });
  });

  it('comenta, responde y avisa a quien corresponde', async () => {
    const id = await videoListo(autor, { codigo: 'FING-02009', titulo: 'Cuantificadores' });
    const { datos } = await otro.pedir<{ id: number }>('POST', `/videos/${id}/comentarios`, { texto: '¿Por qué en 1:20 cambia el signo?', segundo: 80 });
    await autor.pedir('POST', `/videos/${id}/comentarios`, { texto: 'Por la negación', respuesta_a: datos.id });
    const lista = (await otro.pedir<{ comentarios: { respuesta_a: number | null; segundo: number | null }[] }>('GET', `/videos/${id}/comentarios`)).datos.comentarios;
    expect(lista.map((c) => [c.respuesta_a, c.segundo])).toEqual([[null, 80], [datos.id, null]]);
    const avisos = await otro.pedir<{ notificaciones: { titulo: string }[] }>('GET', '/notificaciones');
    expect(avisos.datos.notificaciones[0]!.titulo).toBe('Autora Prueba respondió tu comentario');
  });

  it('cuenta una vista por persona y recuerda dónde quedó', async () => {
    const id = await videoListo(autor, { codigo: 'FING-02009', titulo: 'Demostraciones' });
    for (const segundo of [10, 45]) await otro.pedir('PUT', `/videos/${id}/avance`, { segundo });
    expect((await otro.pedir('GET', `/videos/${id}`)).datos).toMatchObject({ vistas: 1, ultimo_segundo: 45 });
    expect((await otro.pedir<{ videos: { id: string }[] }>('GET', '/videos/continuar')).datos.videos[0]!.id).toBe(id);
  });

  it('la administración oculta un contenido denunciado y su autora recibe el motivo', async () => {
    const admin = await persona(app, { rol: 'administrador' });
    const id = await videoListo(autor, { codigo: 'FING-02009', titulo: 'Parcial resuelto' });
    expect((await otro.pedir('POST', '/denuncias', { tipo: 'video', contenido_id: id, motivo: 'evaluacion_vigente' })).estado).toBe(204);
    const { denuncias } = (await admin.pedir<{ denuncias: { contenido_id: string; resumen: string }[] }>('GET', '/admin/denuncias')).datos;
    expect(denuncias).toContainEqual(expect.objectContaining({ contenido_id: id, resumen: 'Parcial resuelto' }));
    expect((await admin.pedir('POST', '/admin/moderacion', { tipo: 'video', contenido_id: id, accion: 'ocultar', motivo: 'Es un parcial vigente' })).estado).toBe(204);
    expect((await otro.pedir('GET', `/videos/${id}`)).estado).toBe(404);
    expect((await autor.pedir<{ notificaciones: { cuerpo: string }[] }>('GET', '/notificaciones')).datos.notificaciones[0]!.cuerpo).toBe('Es un parcial vigente');
    expect((await admin.pedir<{ denuncias: { contenido_id: string }[] }>('GET', '/admin/denuncias')).datos.denuncias.some((d) => d.contenido_id === id)).toBe(false);

    // Queda en la lista de ocultos con su motivo, y se puede volver a mostrar.
    const ocultos = async () => (await admin.pedir<{ ocultos: { contenido_id: string; motivo: string }[] }>('GET', '/admin/ocultos')).datos.ocultos;
    expect(await ocultos()).toContainEqual(expect.objectContaining({ tipo: 'video', contenido_id: id, resumen: 'Parcial resuelto', motivo: 'Es un parcial vigente' }));
    expect((await admin.pedir('POST', '/admin/moderacion', { tipo: 'video', contenido_id: id, accion: 'mostrar' })).estado).toBe(204);
    expect((await otro.pedir('GET', `/videos/${id}`)).estado).toBe(200);
    expect(await ocultos()).toEqual([]);
  });

  it('solo la autora o la administración borran un video', async () => {
    const id = await videoListo(autor, { codigo: 'FING-02009', titulo: 'Para borrar' });
    expect((await otro.pedir('DELETE', `/videos/${id}`)).estado).toBe(403);
    expect((await autor.pedir('DELETE', `/videos/${id}`)).estado).toBe(204);
    expect((await autor.pedir('GET', `/videos/${id}`)).estado).toBe(404);
  });
});

it('arma un curso con videos en orden y muestra el avance', async () => {
  const [a, b] = [await videoListo(autor, { codigo: 'FING-02001', titulo: 'Matrices' }), await videoListo(autor, { codigo: 'FING-02001', titulo: 'Determinantes' })];
  const ficha = { titulo: 'Álgebra Lineal desde cero', materia_id: await materia('FING-02001'), videos: [b, a] };
  const { datos } = await autor.pedir<{ id: string }>('POST', '/cursos', ficha);
  await otro.pedir('PUT', `/videos/${b}/avance`, { segundo: 118, completado: true });
  const curso = (await otro.pedir<{ videos: { id: string; completado: boolean }[] }>('GET', `/cursos/${datos.id}`)).datos;
  expect(curso.videos.map((v) => [v.id, v.completado])).toEqual([[b, true], [a, false]]);
  expect((await otro.pedir('PUT', `/cursos/${datos.id}`, ficha)).estado).toBe(403);
  expect((await otro.pedir<{ cursos: { vistos: number; videos: number }[] }>('GET', '/cursos?buscar=algebra')).datos.cursos[0]).toMatchObject({ vistos: 1, videos: 2 });
});

it('nunca sirve un archivo como página web, aunque quien lo sube diga que es HTML', async () => {
  const trampa = Buffer.from('<html><script>alert(1)</script></html> %PDF-1.4');
  const { datos } = await autor.pedir<{ id: string }>('POST', '/subidas', { proposito: 'material', nombre: 'x.html', tipo: 'text/html', tamano: trampa.length });
  await autor.pedir('PUT', `/subidas/${datos.id}/partes/1`, trampa, { headers: { 'content-type': 'application/octet-stream' } });
  const { datos: material } = await autor.pedir<{ id: string }>('POST', '/materiales', { subida_id: datos.id, titulo: 'Trampa', materia_id: await materia('FING-02003') });
  const archivo = await autor.pedir('GET', `/materiales/${material.id}/archivo`);
  expect(archivo.encabezados).toMatchObject({ 'content-type': 'application/pdf', 'x-content-type-options': 'nosniff' });
});

it('publica un PDF, lo indexa por página y lo encuentra', async () => {
  const pdf = pdfDePrueba(['Guia de limites. Un limite describe el valor al que se acerca una funcion.', 'La derivada se define como el limite del cociente incremental cuando h tiende a cero.']);
  const subida_id = await subir(autor, 'material', pdf, 'guía 1.pdf');
  const { datos } = await autor.pedir<{ id: string }>('POST', '/materiales', { subida_id, titulo: 'Guía de límites', materia_id: await materia('FING-02003') });
  await indexarMaterial({ materialId: datos.id });
  const r = await otro.pedir<{ materiales: { id: string; paginas: number; coincidencia: { pagina: number } }[] }>('GET', `/materiales?buscar=${encodeURIComponent('cociente incremental')}`);
  expect(r.datos.materiales[0]).toMatchObject({ id: datos.id, paginas: 2, coincidencia: { pagina: 2 } });
  const archivo = await otro.pedir('GET', `/materiales/${datos.id}/archivo`);
  expect(archivo.encabezados).toMatchObject({ 'content-type': 'application/pdf', 'content-disposition': "inline; filename*=UTF-8''gu%C3%ADa%201.pdf" });
});

it('a los dos días borra los archivos que nadie publicó, y conserva los publicados', async () => {
  const pdf = pdfDePrueba(['Guia de integrales.']);
  const [publicada, olvidada] = [await subir(autor, 'material', pdf, 'a.pdf'), await subir(autor, 'material', pdf, 'b.pdf')];
  await autor.pedir('POST', '/materiales', { subida_id: publicada, titulo: 'Guía de integrales', materia_id: await materia('FING-02003') });
  await completarSubida(olvidada, autor.id, 'material');
  const claves = (await bd.filas<{ clave: string }>(sql`SELECT clave FROM subidas WHERE id IN (${publicada}, ${olvidada}) ORDER BY nombre_archivo`)).map((s) => s.clave);
  const guardadas = () => claves.map((c) => almacen.objetos.has(c));
  await mantener();
  expect(guardadas()).toEqual([true, true]);
  await bd.ejecutar(sql`UPDATE subidas SET completada_en = now() - interval '3 days' WHERE id IN (${publicada}, ${olvidada})`);
  await mantener();
  expect(guardadas()).toEqual([true, false]);
});

/** PDF mínimo con una línea de texto por página. */
function pdfDePrueba(paginas: string[]): Buffer {
  const objetos = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  paginas.forEach((texto, i) => {
    const flujo = `BT /F1 11 Tf 40 700 Td (${texto}) Tj ET`;
    objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${flujo.length} >>\nstream\n${flujo}\nendstream`);
  });
  let texto = '%PDF-1.4\n';
  const posiciones = objetos.map((o, i) => {
    const posicion = texto.length;
    texto += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return posicion;
  });
  const inicio = texto.length;
  texto += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posiciones.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicio}\n%%EOF`;
  return Buffer.from(texto, 'latin1');
}
