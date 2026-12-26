import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { registrarUso } from '../../comun/avisos.js';
import { bd, sql, todas } from '../../comun/bd.js';
import { noEncontrado, prohibido } from '../../comun/errores.js';
import { servirMedio } from '../../comun/medios.js';
import { servicios } from '../../comun/servicios.js';
import { puedeEditar, quien, type UsuarioSesion } from '../../comun/sesion.js';
import { completarSubida } from '../../comun/subidas.js';
import { buscarContenido, fichaDeMaterial, tablasDeMaterial } from './consultas.js';
import { datosDeContenido, validarUbicacion } from './videos.js';

const tags = ['Videos y cursos'];
const id = z.object({ id: z.uuid() });

async function materialVisible(materialId: string, usuario: UsuarioSesion) {
  const material = await bd.fila<{ id: string; autor_id: string; estado: string; clave: string; nombre_archivo: string }>(sql`
    SELECT id, autor_id, estado, clave, nombre_archivo FROM materiales WHERE id = ${materialId}`);
  if (!material || (material.estado !== 'publicado' && !puedeEditar(usuario, material.autor_id))) throw noEncontrado('Ese documento no existe.');
  return material;
}

/** Documentos PDF: guías, apuntes y ejercicios resueltos. */
export const rutasMateriales: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/materiales',
    {
      schema: {
        tags,
        summary: 'Buscar y listar documentos',
        querystring: z.object({
          buscar: z.string().trim().max(200).optional(),
          materia: z.coerce.number().int().optional(),
          tema: z.coerce.number().int().optional(),
          autor: z.uuid().optional(),
        }),
      },
    },
    async (peticion) => {
      const { query } = peticion;
      if (query.buscar) {
        const encontrados = await buscarContenido({ texto: query.buscar, tipo: 'material', materiaId: query.materia, temaId: query.tema });
        const ids = [...encontrados.keys()];
        const materiales = await bd.filas<{ id: string }>(sql`
          SELECT ${fichaDeMaterial} FROM ${tablasDeMaterial} WHERE d.id = ANY(${ids}::uuid[]) ORDER BY array_position(${ids}::uuid[], d.id)`);
        return { materiales: materiales.map((d) => ({ ...d, coincidencia: encontrados.get(d.id) })) };
      }
      const condiciones = [];
      if (!query.autor || !puedeEditar(quien(peticion), query.autor)) condiciones.push(sql`d.estado = 'publicado'`);
      if (query.autor) condiciones.push(sql`d.autor_id = ${query.autor}`);
      if (query.materia) condiciones.push(sql`d.materia_id = ${query.materia}`);
      if (query.tema) condiciones.push(sql`d.tema_id = ${query.tema}`);
      return { materiales: await bd.filas(sql`SELECT ${fichaDeMaterial} FROM ${tablasDeMaterial} WHERE ${todas(condiciones)} ORDER BY d.creado_en DESC LIMIT 100`) };
    },
  );

  app.post(
    '/materiales',
    { schema: { tags, summary: 'Publicar un PDF ya cargado', body: datosDeContenido.extend({ subida_id: z.uuid() }) } },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { body } = peticion;
      await validarUbicacion(body.materia_id, body.tema_id);
      const subida = await completarSubida(body.subida_id, usuario.id, 'material');
      const repetido = await bd.fila(sql`SELECT id FROM materiales WHERE clave = ${subida.clave}`);
      if (repetido) return respuesta.send(repetido);
      const material = (await bd.fila<{ id: string }>(sql`
        INSERT INTO materiales (autor_id, materia_id, tema_id, titulo, descripcion, clave, nombre_archivo, tamano)
        VALUES (${usuario.id}, ${body.materia_id}, ${body.tema_id}, ${body.titulo}, ${body.descripcion}, ${subida.clave}, ${subida.nombre_archivo}, ${subida.tamano})
        RETURNING id`))!;
      await servicios.cola.encolar('indexar-material', { materialId: material.id });
      registrarUso(usuario.id, 'documento_subido', material.id);
      return respuesta.status(201).send(material);
    },
  );

  app.get('/materiales/:id', { schema: { tags, summary: 'Datos de un documento', params: id } }, async (peticion) => {
    const usuario = quien(peticion);
    const { autor_id } = await materialVisible(peticion.params.id, usuario);
    const ficha = await bd.fila(sql`SELECT ${fichaDeMaterial} FROM ${tablasDeMaterial} WHERE d.id = ${peticion.params.id}`);
    return { ...ficha, puede_editar: puedeEditar(usuario, autor_id) };
  });

  app.get('/materiales/:id/archivo', { schema: { tags, summary: 'Abrir el PDF', params: id } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const material = await materialVisible(peticion.params.id, usuario);
    if (!peticion.headers.range) registrarUso(usuario.id, 'documento_abierto', material.id);
    return servirMedio(peticion, respuesta, material.clave, { nombre: material.nombre_archivo });
  });

  app.patch('/materiales/:id', { schema: { tags, summary: 'Cambiar los datos de un documento', params: id, body: datosDeContenido } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const material = await materialVisible(peticion.params.id, usuario);
    if (!puedeEditar(usuario, material.autor_id)) throw prohibido();
    const { body } = peticion;
    await validarUbicacion(body.materia_id, body.tema_id);
    await bd.ejecutar(sql`
      UPDATE materiales SET titulo = ${body.titulo}, descripcion = ${body.descripcion}, materia_id = ${body.materia_id}, tema_id = ${body.tema_id}
      WHERE id = ${material.id}`);
    await servicios.cola.encolar('indexar-material', { materialId: material.id });
    return respuesta.status(204).send();
  });

  app.delete('/materiales/:id', { schema: { tags, summary: 'Borrar un documento', params: id } }, async (peticion, respuesta) => {
    const usuario = quien(peticion);
    const material = await materialVisible(peticion.params.id, usuario);
    if (!puedeEditar(usuario, material.autor_id)) throw prohibido();
    await bd.ejecutar(sql`DELETE FROM materiales WHERE id = ${material.id}`);
    await servicios.almacen.borrar([material.clave]);
    return respuesta.status(204).send();
  });
};
