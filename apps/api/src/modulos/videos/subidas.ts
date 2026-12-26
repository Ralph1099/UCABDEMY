import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bd, sql } from '../../comun/bd.js';
import { conflicto } from '../../comun/errores.js';
import { leerParametros } from '../../comun/parametros.js';
import { quien } from '../../comun/sesion.js';
import { buscarSubida, descartarSubida, iniciarSubida, recibirParte, TAMANO_PARTE } from '../../comun/subidas.js';

const tags = ['Videos y cursos'];
const id = z.object({ id: z.uuid() });

/** Bytes que ocupa lo que publicó una persona y cuánto puede ocupar. Las grabaciones de tutorías no cuentan. */
async function espacioDe(usuarioId: string): Promise<{ usado: number; limite: number }> {
  const [{ espacio_por_persona_gb: gb }, uso] = await Promise.all([
    leerParametros(),
    bd.fila<{ usado: number }>(sql`
      SELECT (SELECT coalesce(sum(c.tamano), 0) FROM video_calidades c JOIN videos v ON v.id = c.video_id WHERE v.autor_id = ${usuarioId})
           + (SELECT coalesce(sum(tamano), 0) FROM materiales WHERE autor_id = ${usuarioId}) AS usado`),
  ]);
  return { usado: Number(uso!.usado), limite: gb * 1e9 };
}

/** Carga por partes: si la conexión se corta, solo se repite la parte que faltó. */
export const rutasSubidas: FastifyPluginAsyncZod = async (app) => {
  app.get('/espacio', { schema: { tags, summary: 'Espacio que ocupan los videos y documentos del usuario, y su límite' } }, async (peticion) => espacioDe(quien(peticion).id));

  app.post(
    '/subidas',
    {
      schema: {
        tags,
        summary: 'Iniciar la carga de un video o un PDF',
        body: z.object({
          proposito: z.enum(['video', 'material']),
          nombre: z.string().trim().min(1).max(255),
          tipo: z.string().max(100).default('application/octet-stream'),
          tamano: z.number().int().positive(),
        }),
      },
    },
    async (peticion, respuesta) => {
      const usuario = quien(peticion);
      const { usado, limite } = await espacioDe(usuario.id);
      if (usado + peticion.body.tamano > limite) {
        const gb = (bytes: number) => (bytes / 1e9).toLocaleString('es-VE', { maximumFractionDigits: 1 });
        throw conflicto(`No te queda espacio para este archivo: lo que publicaste ocupa ${gb(usado)} de ${gb(limite)} GB. Borra algo que ya no uses o pide más espacio a la administración.`, 'sin_espacio');
      }
      const subida = await iniciarSubida({ usuarioId: usuario.id, ...peticion.body });
      return respuesta.status(201).send({ id: subida, tamano_parte: TAMANO_PARTE });
    },
  );

  app.get('/subidas/:id', { schema: { tags, summary: 'Partes ya recibidas, para continuar una carga', params: id } }, async (peticion) => {
    const subida = await buscarSubida(peticion.params.id, quien(peticion).id);
    return { partes: subida.partes.map((p) => p.numero), tamano_parte: TAMANO_PARTE, completada: subida.completada_en !== null };
  });

  app.put(
    '/subidas/:id/partes/:numero',
    { schema: { tags, summary: 'Enviar una parte (application/octet-stream)', params: id.extend({ numero: z.coerce.number().int().min(1).max(10_000) }) } },
    async (peticion, respuesta) => {
      await recibirParte(peticion.params.id, quien(peticion).id, peticion.params.numero, peticion.body as Buffer);
      return respuesta.status(204).send();
    },
  );

  app.delete('/subidas/:id', { schema: { tags, summary: 'Cancelar una carga', params: id } }, async (peticion, respuesta) => {
    await descartarSubida(await buscarSubida(peticion.params.id, quien(peticion).id));
    return respuesta.status(204).send();
  });
};
