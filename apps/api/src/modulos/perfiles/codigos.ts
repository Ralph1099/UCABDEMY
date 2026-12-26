import { bd, sql } from '../../comun/bd.js';
import { demasiado, invalido } from '../../comun/errores.js';
import { crearCodigo, hashDe } from '../../comun/secretos.js';
import { servicios } from '../../comun/servicios.js';

export type TipoCodigo = 'verificar_correo' | 'restablecer_clave';

const MINUTOS = 15;
const INTENTOS = 5;

const TEXTOS: Record<TipoCodigo, { asunto: string; motivo: string }> = {
  verificar_correo: { asunto: 'Confirma tu correo', motivo: 'Usa este código para activar tu cuenta de UCABDEMY:' },
  restablecer_clave: { asunto: 'Cambia tu contraseña', motivo: 'Usa este código para crear una contraseña nueva:' },
};

const huella = (usuarioId: string, codigo: string) => hashDe(`${usuarioId}:${codigo}`);

/** Envía un código nuevo y anula los anteriores. Máximo uno cada 45 segundos. */
export async function enviarCodigo(usuarioId: string, correo: string, tipo: TipoCodigo): Promise<void> {
  const codigo = crearCodigo();
  await bd.transaccion(async (tx) => {
    await tx.fila(sql`SELECT id FROM usuarios WHERE id = ${usuarioId} FOR UPDATE`);
    const reciente = await tx.fila(sql`
      SELECT 1 AS hay FROM codigos_correo
      WHERE usuario_id = ${usuarioId} AND tipo = ${tipo} AND usado_en IS NULL AND creado_en > now() - interval '45 seconds'`);
    if (reciente) throw demasiado('Ya te enviamos un código. Espera un momento antes de pedir otro.');
    await tx.ejecutar(sql`DELETE FROM codigos_correo WHERE usuario_id = ${usuarioId} AND tipo = ${tipo}`);
    await tx.ejecutar(sql`
      INSERT INTO codigos_correo (usuario_id, tipo, codigo_hash, expira_en)
      VALUES (${usuarioId}, ${tipo}, ${huella(usuarioId, codigo)}, now() + make_interval(mins => ${MINUTOS}))`);
  });
  const { asunto, motivo } = TEXTOS[tipo];
  await servicios.cola.encolar('correo', {
    para: correo,
    asunto: `${asunto}: ${codigo}`,
    parrafos: [motivo, codigo, `El código vence en ${MINUTOS} minutos. Si no lo pediste, ignora este correo.`],
  });
}

/** Comprueba el código y lo marca como usado. Tras cinco intentos fallidos hay que pedir otro. */
export async function usarCodigo(usuarioId: string, codigo: string, tipo: TipoCodigo): Promise<void> {
  const fila = await bd.fila<{ id: number; codigo_hash: string; intentos: number }>(sql`
    UPDATE codigos_correo SET intentos = intentos + 1
    WHERE usuario_id = ${usuarioId} AND tipo = ${tipo} AND usado_en IS NULL AND expira_en > now()
    RETURNING id, codigo_hash, intentos`);
  if (!fila || fila.intentos > INTENTOS) throw invalido('El código venció. Pide uno nuevo.', 'codigo_vencido');
  if (fila.codigo_hash !== huella(usuarioId, codigo)) throw invalido('El código no es correcto.', 'codigo_incorrecto');
  await bd.ejecutar(sql`UPDATE codigos_correo SET usado_en = now() WHERE id = ${fila.id}`);
}
