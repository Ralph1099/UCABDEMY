import { bd, type Sql, sql } from '../../comun/bd.js';
import { servicios } from '../../comun/servicios.js';
import { descartarSubida } from '../../comun/subidas.js';

/**
 * Borra las cuentas que cumplen la condición, todo lo que publicaron y sus archivos. No se puede deshacer.
 * La aplicación solo suspende cuentas; esto lo usan las herramientas de consola.
 */
export async function borrarCuentas(condicion: Sql): Promise<number> {
  const suyas = sql`SELECT id FROM usuarios WHERE ${condicion}`;
  const impartidas = sql`SELECT id FROM tutorias WHERE tutor_id IN (${suyas})`;
  const aMedias = await bd.filas<{ id: string; clave: string; id_multiparte: string }>(sql`
    SELECT id, clave, id_multiparte FROM subidas WHERE usuario_id IN (${suyas}) AND completada_en IS NULL`);
  for (const subida of aMedias) await descartarSubida(subida);
  const archivos = await bd.filas<{ clave: string | null }>(sql`
    SELECT clave FROM video_calidades WHERE video_id IN (SELECT id FROM videos WHERE autor_id IN (${suyas}))
    UNION SELECT unnest(ARRAY[clave_original, clave_miniatura]) FROM videos WHERE autor_id IN (${suyas})
    UNION SELECT clave FROM materiales WHERE autor_id IN (${suyas})
    UNION SELECT clave FROM subidas WHERE usuario_id IN (${suyas})
    UNION SELECT foto_clave FROM usuarios WHERE id IN (${suyas})
    UNION SELECT constancia_clave FROM solicitudes_tutor WHERE usuario_id IN (${suyas})
    UNION SELECT clave FROM grabaciones WHERE tutoria_id IN (${impartidas})
    UNION SELECT clave FROM pizarra_archivos WHERE tutoria_id IN (${impartidas})`);
  const borradas = await bd.transaccion(async (tx) => {
    await tx.ejecutar(sql`DELETE FROM eventos_uso WHERE usuario_id IN (${suyas})`);
    await tx.ejecutar(sql`DELETE FROM bitacora WHERE administrador_id IN (${suyas})`);
    await tx.ejecutar(sql`DELETE FROM tutorias WHERE tutor_id IN (${suyas})`);
    return tx.ejecutar(sql`DELETE FROM usuarios WHERE id IN (${suyas})`);
  });
  await servicios.almacen.borrar(archivos.flatMap((a) => a.clave ?? []));
  return borradas;
}
