'use client';
import { Flag } from 'lucide-react';
import { useState } from 'react';
import { pedir } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { Dialogo } from './dialogo';
import { useAvisar } from './proveedores';
import { AreaTexto, Boton, NotaDeError, Selector } from './ui';

export const MOTIVOS = {
  error_academico: 'Tiene un error de contenido',
  evaluacion_vigente: 'Muestra una evaluación que todavía se aplica',
  derechos_de_autor: 'Usa material sin permiso',
  inapropiado: 'Es ofensivo o no corresponde aquí',
  otro: 'Otro motivo',
} as const;

export function Denunciar({ tipo, id, corto }: { tipo: 'video' | 'material' | 'comentario'; id: string | number; corto?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-gris hover:bg-fondo hover:text-tinta">
        <Flag aria-hidden className="size-4" />
        {corto ? <span className="sr-only">Reportar este comentario</span> : 'Reportar'}
      </button>
      {abierto && (
        <Dialogo titulo="Reportar contenido" alCerrar={() => setAbierto(false)}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              const v = valoresDe(e);
              enviar(async () => {
                await pedir('POST', '/denuncias', { tipo, contenido_id: String(id), motivo: v.motivo, detalle: v.detalle });
                setAbierto(false);
                avisar('Gracias. La administración lo va a revisar.');
              });
            }}
          >
            <NotaDeError error={error} />
            <Selector etiqueta="¿Qué pasa?" name="motivo">
              {Object.entries(MOTIVOS).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </Selector>
            <AreaTexto etiqueta="Detalle" name="detalle" maxLength={1000} ayuda="Si es un error, di en qué minuto o página y cuál sería lo correcto." />
            <div className="flex justify-end gap-2">
              <Boton variante="secundario" onClick={() => setAbierto(false)}>
                Volver
              </Boton>
              <Boton type="submit" cargando={enviando}>
                Enviar reporte
              </Boton>
            </div>
          </form>
        </Dialogo>
      )}
    </>
  );
}
