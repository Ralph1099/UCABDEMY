'use client';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Cifra, Cifras, Columnas } from '@/componentes/graficos';
import { EnTabla, Tabla } from '@/componentes/tabla';
import { Espera, Nota, Panel } from '@/componentes/ui';
import { dolares, segundos } from '@/lib/evaluacion';
import { fecha } from '@/lib/fechas';
import { type Resumen, useResumen } from '@/lib/resumen';
import { numero, plural, porcentaje } from '@/lib/textos';

const horas = (s: number) => (s < 3600 ? plural(Math.round(s / 60), 'minuto', 'minutos') : `${numero(s / 3600, 1)} horas`);
/** La semana llega como 2026-12-21; al mediodía en Venezuela no cambia de día en ninguna zona. */
const semana = (clave: string) => fecha(`${clave}T12:00:00-04:00`).replace(/\sde\s\d{4}$|\s\d{4}$/, '');

const MEDIDAS = [
  ['usuarios', 'Personas que entraron'],
  ['videos_vistos', 'Videos vistos'],
  ['preguntas', 'Preguntas al asistente'],
  ['asistencias', 'Asistencias a tutorías'],
] as const;

export default function PaginaDeResumen() {
  const { data, error, mutate } = useResumen();
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  const { cifras: c, asistente: a } = data;
  return (
    <div className="space-y-8">
      <Pendientes p={data.pendientes} />

      <Cifras className="grid-cols-2 lg:grid-cols-3">
        <Cifra nombre="Cuentas activas" valor={numero(c.usuarios)} detalle={`${numero(c.activos_semana)} entraron en los últimos 7 días`} />
        <Cifra nombre="Tutores verificados" valor={numero(c.tutores)} />
        <Cifra nombre="Videos publicados" valor={numero(c.videos)} detalle={horas(c.segundos_video)} />
        <Cifra nombre="Documentos" valor={numero(c.documentos)} />
        <Cifra nombre="Tutorías dadas" valor={numero(c.tutorias_dadas)} detalle={c.tutorias_proximas > 0 && plural(c.tutorias_proximas, 'próxima', 'próximas')} />
        <Cifra nombre="Asistencias" valor={numero(c.asistencias)} />
      </Cifras>

      <section>
        <h2 className="mb-3 text-xl">Actividad de las últimas 12 semanas</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {MEDIDAS.map(([clave, titulo]) => (
            <Columnas key={clave} titulo={titulo} puntos={data.semanas.map((s) => ({ nombre: semana(s.semana), valor: s[clave] }))} />
          ))}
        </div>
        <EnTabla>
          <Tabla
            nombre="Actividad por semana"
            filas={data.semanas}
            clave={(s) => s.semana}
            columnas={[{ titulo: 'Semana del', celda: (s) => <span className="whitespace-nowrap">{semana(s.semana)}</span> }, ...MEDIDAS.map(([clave, titulo]) => ({ titulo, celda: (s: Resumen['semanas'][number]) => numero(s[clave]), numero: true }))]}
          />
        </EnTabla>
      </section>

      <Panel titulo="Asistente, últimos 30 días">
        {a.modelo ? (
          <p className="mb-4 text-gris">Responde {a.modelo}.</p>
        ) : (
          <Nota className="mb-4" titulo="No hay un modelo de lenguaje configurado">
            El asistente muestra los pasajes que encuentra, sin redactar una respuesta. El manual del sistema explica cómo activar uno.
          </Nota>
        )}
        <Cifras className="grid-cols-2 lg:grid-cols-4">
          <Cifra nombre="Preguntas" valor={numero(a.preguntas)} />
          <Cifra nombre="Sin contenido que las responda" valor={porcentaje(a.sin_resultados, a.preguntas)} detalle={a.sin_resultados > 0 && plural(a.sin_resultados, 'pregunta', 'preguntas')} />
          <Cifra nombre="Tiempo medio" valor={segundos(a.milisegundos)} />
          <Cifra nombre="Costo" valor={dolares(a.costo_usd)} />
        </Cifras>
      </Panel>
    </div>
  );
}

function Pendientes({ p }: { p: Resumen['pendientes'] }) {
  const lista = [
    { n: p.solicitudes_tutor, href: '/admin/tutores', texto: `${plural(p.solicitudes_tutor, 'solicitud', 'solicitudes')} para ser tutor` },
    { n: p.denuncias, href: '/admin/contenido', texto: plural(p.denuncias, 'contenido denunciado', 'contenidos denunciados') },
    { n: p.reportes_asistente, href: '/revision', texto: `${plural(p.reportes_asistente, 'respuesta', 'respuestas')} del asistente por revisar` },
    { n: p.solicitudes_tutoria, href: '/reportes', texto: `${plural(p.solicitudes_tutoria, 'pedido', 'pedidos')} de tutoría sin atender` },
  ].filter((x) => x.n > 0);
  return (
    <section>
      <h2 className="mb-3 text-xl">Por atender</h2>
      {lista.length === 0 ? (
        <p className="text-gris">No hay nada pendiente.</p>
      ) : (
        <ul className="divide-y divide-linea overflow-hidden rounded-lg border border-linea border-l-4 border-l-amarillo bg-white">
          {lista.map((x) => (
            <li key={x.href}>
              <Link href={x.href} className="flex items-center justify-between gap-3 px-4 py-3 font-medium hover:bg-verde-claro">
                {x.texto}
                <ChevronRight aria-hidden className="size-5 shrink-0 text-gris" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
