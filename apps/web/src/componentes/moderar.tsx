'use client';
import { mutate as refrescar } from 'swr';
import { Dialogo } from '@/componentes/dialogo';
import { useAvisar } from '@/componentes/proveedores';
import { AreaTexto, Boton, NotaDeError } from '@/componentes/ui';
import { pedir } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';

export type TipoDeContenido = 'video' | 'material' | 'comentario';
export const TIPOS = { video: 'Video', material: 'Documento', comentario: 'Comentario' } as const;

export async function moderar(tipo: TipoDeContenido, id: string, accion: 'ocultar' | 'mostrar' | 'descartar', motivo = '') {
  await pedir('POST', '/admin/moderacion', { tipo, contenido_id: id, accion, motivo });
  await Promise.all(['/admin/resumen', '/admin/denuncias', '/admin/ocultos'].map((ruta) => refrescar(ruta)));
}

/** Pide el motivo, que le llega a quien publicó el contenido, y lo oculta. */
export function Ocultar({ tipo, id, autor, alCerrar, alOcultar }: { tipo: TipoDeContenido; id: string; autor: string; alCerrar: () => void; alOcultar?: () => Promise<unknown> }) {
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  return (
    <Dialogo titulo={`Ocultar este ${TIPOS[tipo].toLowerCase()}`} alCerrar={alCerrar}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          const { motivo } = valoresDe(e);
          enviar(async () => {
            await moderar(tipo, id, 'ocultar', motivo);
            avisar('Contenido oculto');
            await alOcultar?.();
            alCerrar();
          });
        }}
      >
        <p>{tipo === 'comentario' ? 'Los demás dejan de verlo.' : 'Deja de verse en la biblioteca y el asistente no lo usa.'} No se borra: lo puedes volver a mostrar.</p>
        <AreaTexto etiqueta="Motivo" name="motivo" required maxLength={500} ayuda={`Le llega a ${autor}.`} />
        <NotaDeError error={error} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" variante="peligro" cargando={enviando}>
            Ocultar
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
