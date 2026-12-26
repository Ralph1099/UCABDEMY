'use client';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { MOTIVOS } from '@/componentes/denunciar';
import { moderar, Ocultar, type TipoDeContenido, TIPOS } from '@/componentes/moderar';
import { useAvisar } from '@/componentes/proveedores';
import { Tabla } from '@/componentes/tabla';
import { Boton, enlace, Espera, Nota, NotaDeError, Opciones, Panel, Vacio } from '@/componentes/ui';
import { useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { hace } from '@/lib/fechas';
import { numero, plural } from '@/lib/textos';

interface Contenido {
  tipo: TipoDeContenido;
  contenido_id: string;
  resumen: string;
  video_id: string | null;
  autor_id: string;
  autor: string;
}
interface Denunciado extends Contenido {
  cantidad: number;
  desde: string;
  motivos: { motivo: keyof typeof MOTIVOS; detalle: string; por: string }[];
}
interface Oculto extends Contenido {
  motivo: string | null;
  oculto_desde: string | null;
}

export default function PaginaDeContenido() {
  const [ver, setVer] = useState<'denunciado' | 'oculto' | 'falta'>('denunciado');
  return (
    <div className="max-w-4xl">
      <Opciones etiqueta="Qué mostrar" oculta valor={ver} alCambiar={setVer} opciones={[['denunciado', 'Denunciado'], ['oculto', 'Oculto'], ['falta', 'Lo que falta']]} className="mb-5" />
      {ver === 'denunciado' ? <Denunciados /> : ver === 'oculto' ? <Ocultos /> : <Busquedas />}
    </div>
  );
}

function Ficha({ c, nota, children }: { c: Contenido; nota: ReactNode; children: ReactNode }) {
  const direccion = c.tipo === 'material' ? `/api/materiales/${c.contenido_id}/archivo` : `/videos/${c.video_id}${c.tipo === 'comentario' ? '#comentarios' : ''}`;
  return (
    <article className="rounded-lg border border-linea bg-white p-5">
      <p className="text-gris">
        {TIPOS[c.tipo]} de{' '}
        <Link href={`/usuarios/${c.autor_id}`} className="hover:underline">
          {c.autor}
        </Link>
        . {nota}
      </p>
      <h2 className="mt-1 text-xl">
        <a href={direccion} target="_blank" rel="noreferrer" className="hover:underline">
          <span className="line-clamp-4 break-words">{c.tipo === 'comentario' ? `«${c.resumen}»` : c.resumen}</span>
          <span className="mt-1 flex items-center gap-1 font-cuerpo text-base font-medium text-verde">
            <ExternalLink aria-hidden className="size-4" /> Verlo en otra pestaña
          </span>
        </a>
      </h2>
      {children}
    </article>
  );
}

function Denunciados() {
  const { data, error, mutate } = useDatos<{ denuncias: Denunciado[] }>('/admin/denuncias');
  if (!data) return <Espera error={error} alReintentar={() => mutate()} alto="h-48" filas={2} />;
  if (data.denuncias.length === 0) return <Vacio titulo="No hay contenido denunciado">Cuando alguien reporte un video, un documento o un comentario, aparece aquí.</Vacio>;
  return (
    <ul className="space-y-5">
      {data.denuncias.map((d) => (
        <li key={d.tipo + d.contenido_id}>
          <Denuncia d={d} />
        </li>
      ))}
    </ul>
  );
}

function Denuncia({ d }: { d: Denunciado }) {
  const [ocultando, setOcultando] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  return (
    <Ficha
      c={d}
      nota={
        <>
          {plural(d.cantidad, 'denuncia', 'denuncias')}, la primera {hace(d.desde)}
        </>
      }
    >
      <ul className="mt-3 space-y-2">
        {d.motivos.map((m, i) => (
          <li key={i} className="border-l-4 border-amarillo pl-3">
            <span className="font-medium">{MOTIVOS[m.motivo]}</span> <span className="text-gris">({m.por})</span>
            {m.detalle && <span className="block break-words whitespace-pre-line">{m.detalle}</span>}
          </li>
        ))}
      </ul>
      <NotaDeError error={error} className="mt-3" />
      <div className="mt-4 flex flex-wrap gap-2">
        <Boton variante="peligro" tamano="chico" disabled={enviando} onClick={() => setOcultando(true)}>
          Ocultar
        </Boton>
        <Boton
          variante="secundario"
          tamano="chico"
          cargando={enviando}
          onClick={() =>
            enviar(async () => {
              await moderar(d.tipo, d.contenido_id, 'descartar');
              avisar('Se queda como está');
            })
          }
        >
          Dejarlo como está
        </Boton>
      </div>
      {ocultando && <Ocultar tipo={d.tipo} id={d.contenido_id} autor={d.autor} alCerrar={() => setOcultando(false)} />}
    </Ficha>
  );
}

function Ocultos() {
  const { data, error, mutate } = useDatos<{ ocultos: Oculto[] }>('/admin/ocultos');
  const { enviando, error: fallo, enviar } = useEnvio();
  const avisar = useAvisar();
  if (!data) return <Espera error={error} alReintentar={() => mutate()} alto="h-36" filas={2} />;
  if (data.ocultos.length === 0) return <Vacio titulo="No hay contenido oculto" />;
  return (
    <>
      <NotaDeError error={fallo} className="mb-4" />
      <ul className="space-y-5">
        {data.ocultos.map((o) => (
          <li key={o.tipo + o.contenido_id}>
            <Ficha c={o} nota={o.oculto_desde && `Oculto ${hace(o.oculto_desde)}`}>
              {o.motivo && (
                <Nota tipo="cuidado" titulo="Motivo que se le dio" className="mt-3">
                  {o.motivo}
                </Nota>
              )}
              <Boton
                variante="secundario"
                tamano="chico"
                className="mt-4"
                disabled={enviando}
                onClick={() =>
                  enviar(async () => {
                    await moderar(o.tipo, o.contenido_id, 'mostrar');
                    avisar('Se muestra otra vez');
                  })
                }
              >
                Volver a mostrar
              </Boton>
            </Ficha>
          </li>
        ))}
      </ul>
    </>
  );
}

function Busquedas() {
  const { data, error, mutate } = useDatos<{ busquedas: { texto: string; veces: number; ultima: string }[] }>('/admin/busquedas');
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  return (
    <Panel titulo="Se buscó y no apareció">
      <p className="mb-3 max-w-prose text-gris">
        Búsquedas de los últimos 90 días que no encontraron ningún video. Sirven para decidir qué grabar. Se guardan sin el nombre de quien buscó. Los pedidos de tutoría por materia están en{' '}
        <Link href="/reportes" className={enlace}>
          Reportes
        </Link>
        .
      </p>
      {data.busquedas.length === 0 ? (
        <p>Hasta ahora todas las búsquedas encontraron algo.</p>
      ) : (
        <Tabla
          nombre="Búsquedas sin resultados"
          filas={data.busquedas}
          clave={(b) => b.texto}
          columnas={[
            { titulo: 'Se buscó', celda: (b) => <span className="break-words">«{b.texto}»</span> },
            { titulo: 'Veces', celda: (b) => numero(b.veces), numero: true },
            { titulo: 'La última', celda: (b) => <span className="whitespace-nowrap">{hace(b.ultima)}</span>, className: 'hidden sm:table-cell' },
          ]}
        />
      )}
    </Panel>
  );
}
