'use client';
import { Check, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { dolares, METAS, type PreguntaDePrueba, type Proveedor, PROVEEDORES, type Ronda, type Rondas, segundos } from '@/lib/evaluacion';
import { fecha } from '@/lib/fechas';
import { esAdmin, useUsuario } from '@/lib/sesion';
import { agrupar, plural, porcentaje } from '@/lib/textos';
import { Confirmar, Dialogo } from './dialogo';
import { Medidor } from './graficos';
import { SelectorMateria } from './materias';
import { useAvisar } from './proveedores';
import { Tabla } from './tabla';
import { TextoRico } from './texto-rico';
import { AreaTexto, Barra, Boton, EnlaceBoton, Espera, Etiqueta, NotaDeError, Panel, Vacio } from './ui';

/** Conjunto de preguntas con respuesta conocida y rondas en las que cada modelo las responde. */
export function Evaluacion() {
  const rondas = useDatos<Rondas>('/evaluacion/rondas', { refreshInterval: (d) => (d?.rondas.some((r) => !r.terminada_en) ? 4000 : 0) });
  const conjunto = useDatos<{ preguntas: PreguntaDePrueba[] }>('/evaluacion/preguntas');
  if (!rondas.data || !conjunto.data) {
    return (
      <Espera
        error={rondas.error ?? conjunto.error}
        alReintentar={() => {
          rondas.mutate();
          conjunto.mutate();
        }}
      />
    );
  }
  return (
    <div className="space-y-6">
      <ListaDeRondas datos={rondas.data} hayPreguntas={conjunto.data.preguntas.length > 0} alEmpezar={() => rondas.mutate()} />
      <Conjunto preguntas={conjunto.data.preguntas} alCambiar={() => conjunto.mutate()} />
    </div>
  );
}

const exactitud = (r: Ronda) => (
  <span className="flex items-center justify-end gap-2.5">
    {r.calificadas > 0 && <Medidor valor={(100 * r.correctas) / r.calificadas} meta={METAS.exactitud} className="w-24" />}
    <span className="w-11">{porcentaje(r.correctas, r.calificadas)}</span>
  </span>
);

function ListaDeRondas({ datos, hayPreguntas, alEmpezar }: { datos: Rondas; hayPreguntas: boolean; alEmpezar: () => Promise<unknown> }) {
  const usuario = useUsuario();
  const [eligiendo, setEligiendo] = useState(false);
  const enMarcha = datos.rondas.some((r) => !r.terminada_en);
  return (
    <Panel
      titulo="Rondas"
      accion={
        esAdmin(usuario) && (
          <Boton variante="secundario" tamano="chico" disabled={!hayPreguntas || enMarcha} onClick={() => setEligiendo(true)}>
            <Play aria-hidden className="size-4" /> Empezar una ronda
          </Boton>
        )
      }
    >
      <p className="mb-4 max-w-prose text-gris">
        En cada ronda el asistente responde todas las preguntas del conjunto y los tutores califican lo que contestó. La meta es que acierte en {METAS.exactitud}&nbsp;% o más de {METAS.preguntas} preguntas.
      </p>
      {datos.rondas.length === 0 ? (
        <Vacio titulo="Todavía no hay rondas">{esAdmin(usuario) ? (hayPreguntas ? 'Empieza la primera cuando el conjunto esté completo.' : 'Primero agrega preguntas al conjunto.') : 'La administración las empieza cuando el conjunto está completo.'}</Vacio>
      ) : (
        <Tabla
          nombre="Rondas de evaluación"
          filas={datos.rondas}
          clave={(r) => r.id}
          columnas={[
            {
              titulo: 'Modelo',
              celda: (r) => (
                <>
                  <span className="font-medium">{r.modelo}</span>
                  <span className="block text-gris">
                    {PROVEEDORES[r.proveedor]}, {fecha(r.iniciada_en)}
                  </span>
                  {r.calificadas > 0 && <span className="block sm:hidden">{porcentaje(r.correctas, r.calificadas)} correctas</span>}
                </>
              ),
            },
            {
              titulo: 'Calificadas',
              celda: (r) =>
                !r.terminada_en ? (
                  <span role="status" className="block min-w-32 space-y-1 text-left">
                    <span className="block">
                      Respondiendo {r.respondidas} de {r.total}
                    </span>
                    <Barra valor={(100 * r.respondidas) / Math.max(1, r.total)} etiqueta="Avance de la ronda" />
                  </span>
                ) : (
                  <>
                    {r.calificadas} de {r.respondidas}
                    {r.error && (
                      <span className="block">
                        <Etiqueta tono="rojo">Se detuvo</Etiqueta>
                      </span>
                    )}
                  </>
                ),
              numero: true,
            },
            { titulo: 'Correctas', celda: exactitud, numero: true, className: 'hidden sm:table-cell' },
            { titulo: 'Tiempo medio', celda: (r) => segundos(r.milisegundos), numero: true, className: 'hidden md:table-cell' },
            { titulo: 'Costo', celda: (r) => dolares(r.costo_usd), numero: true, className: 'hidden md:table-cell' },
            {
              titulo: <span className="sr-only">Acciones</span>,
              celda: (r) =>
                r.respondidas > 0 && (
                  <EnlaceBoton href={`/revision/evaluacion/${r.id}`} variante="secundario" tamano="chico">
                    {r.calificadas < r.respondidas ? 'Calificar' : 'Ver'}
                    <span className="sr-only"> la ronda de {r.modelo}</span>
                  </EnlaceBoton>
                ),
              className: 'text-right',
            },
          ]}
        />
      )}
      {datos.rondas[0]?.error && (
        <p className="mt-3 text-rojo">
          {datos.rondas[0].terminada_en ? 'La última ronda se detuvo: ' : 'La ronda está en pausa y sigue sola en unos minutos. '}
          {datos.rondas[0].error}
        </p>
      )}
      {eligiendo && <Empezar proveedores={datos.proveedores} alCerrar={() => setEligiendo(false)} alEmpezar={alEmpezar} />}
    </Panel>
  );
}

function Empezar({ proveedores, alCerrar, alEmpezar }: { proveedores: Rondas['proveedores']; alCerrar: () => void; alEmpezar: () => Promise<unknown> }) {
  const [proveedor, setProveedor] = useState<Proveedor>(proveedores[0]!.nombre);
  const { enviando, error, enviar } = useEnvio();
  return (
    <Dialogo titulo="Empezar una ronda" alCerrar={alCerrar}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(async () => {
            await pedir('POST', '/evaluacion/rondas', { proveedor });
            await alEmpezar();
            alCerrar();
          });
        }}
      >
        <fieldset className="space-y-2">
          <legend className="mb-2 font-medium">¿Qué modelo responde?</legend>
          {proveedores.map((p) => (
            <label key={p.nombre} className="flex gap-3 rounded-md border border-linea px-3 py-2.5 has-checked:border-verde has-checked:bg-verde-claro">
              <input type="radio" name="proveedor" checked={p.nombre === proveedor} onChange={() => setProveedor(p.nombre)} className="mt-1 size-4.5 accent-verde" />
              <span>
                <span className="font-medium">{PROVEEDORES[p.nombre]}</span>
                <span className="block text-gris">{p.modelo}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="text-gris">{proveedor === 'anthropic' ? 'Cada respuesta se cobra en la cuenta de la API. El costo queda anotado en la ronda.' : 'No tiene costo por respuesta, pero tarda más si el servidor no tiene tarjeta gráfica.'}</p>
        <NotaDeError error={error} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" cargando={enviando}>
            Empezar
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}

function Conjunto({ preguntas, alCambiar }: { preguntas: PreguntaDePrueba[]; alCambiar: () => Promise<unknown> }) {
  const [abierta, setAbierta] = useState<PreguntaDePrueba | 'nueva' | null>(null);
  const [quitar, setQuitar] = useState<PreguntaDePrueba | null>(null);
  const aprobadas = preguntas.filter((p) => p.revisada_en).length;
  return (
    <Panel
      titulo="Conjunto de preguntas"
      accion={
        <Boton variante="secundario" tamano="chico" onClick={() => setAbierta('nueva')}>
          <Plus aria-hidden className="size-4" /> Agregar pregunta
        </Boton>
      }
    >
      <p className="mb-1 max-w-prose text-gris">Cada pregunta lleva la respuesta con la que se compara la del asistente. Solo sirve para medir si la escribió o la aprobó un tutor de la materia.</p>
      <p className="mb-4 font-medium">
        {plural(preguntas.length, 'pregunta', 'preguntas')}, {aprobadas} con el visto bueno de un tutor
      </p>
      {agrupar(preguntas, (p) => p.materia).map(([materia, lista]) => (
        <section key={materia} className="mt-5">
          <h3 className="border-b border-linea pb-1.5 text-lg">
            {materia} <span className="font-normal text-gris">({lista.length})</span>
          </h3>
          <ul className="divide-y divide-linea">
            {lista.map((p) => (
              <li key={p.id} className="py-3.5">
                <Pregunta p={p} alCambiar={alCambiar} alEditar={() => setAbierta(p)} alQuitar={() => setQuitar(p)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {abierta && <Editar pregunta={abierta === 'nueva' ? null : abierta} alCerrar={() => setAbierta(null)} alGuardar={alCambiar} />}
      {quitar && (
        <Confirmar
          titulo="¿Quitar esta pregunta?"
          accion="Quitar"
          peligro
          alCerrar={() => setQuitar(null)}
          alConfirmar={async () => {
            await pedir('DELETE', `/evaluacion/preguntas/${quitar.id}`);
            await alCambiar();
          }}
        >
          <p>«{quitar.pregunta}»</p>
          <p>No se hará en las próximas rondas. Las respuestas que ya se calificaron se conservan.</p>
        </Confirmar>
      )}
    </Panel>
  );
}

function Pregunta({ p, alCambiar, alEditar, alQuitar }: { p: PreguntaDePrueba; alCambiar: () => Promise<unknown>; alEditar: () => void; alQuitar: () => void }) {
  const usuario = useUsuario();
  const avisar = useAvisar();
  const { enviando, error, enviar } = useEnvio();
  const puedeAprobar = !p.revisada_en && usuario.materias_tutor.includes(p.materia_id);
  return (
    <>
      <TextoRico texto={p.pregunta} className="font-medium" />
      <TextoRico texto={p.respuesta_esperada} className="mt-1" />
      <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-2">
        <span className="w-full sm:mr-2 sm:w-auto">{p.revisada_en ? <span className="text-gris">Aprobada por {p.revisada_por ?? 'una cuenta borrada'}</span> : <Etiqueta tono="amarillo">Falta que un tutor la apruebe</Etiqueta>}</span>
        {puedeAprobar && (
          <Boton
            variante="secundario"
            tamano="chico"
            cargando={enviando}
            onClick={() =>
              enviar(async () => {
                await pedir('PUT', `/evaluacion/preguntas/${p.id}`, { materia_id: p.materia_id, pregunta: p.pregunta, respuesta_esperada: p.respuesta_esperada });
                await alCambiar();
                avisar('Pregunta aprobada');
              })
            }
          >
            <Check aria-hidden className="size-4" /> Aprobar
          </Boton>
        )}
        <Boton variante="suave" tamano="chico" onClick={alEditar}>
          <Pencil aria-hidden className="size-4" /> Editar
        </Boton>
        <Boton variante="suave" tamano="chico" onClick={alQuitar}>
          <Trash2 aria-hidden className="size-4" /> Quitar
        </Boton>
      </div>
      <NotaDeError error={error} className="mt-2" />
    </>
  );
}

function Editar({ pregunta, alCerrar, alGuardar }: { pregunta: PreguntaDePrueba | null; alCerrar: () => void; alGuardar: () => Promise<unknown> }) {
  const usuario = useUsuario();
  const suyas = usuario.materias_tutor;
  const [materia, setMateria] = useState<number | null>(pregunta?.materia_id ?? (suyas.length === 1 ? suyas[0]! : null));
  const { enviando, error, enviar, campo } = useEnvio();
  return (
    <Dialogo titulo={pregunta ? 'Editar la pregunta' : 'Agregar una pregunta'} alCerrar={alCerrar} ancho="max-w-2xl">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          const { pregunta: texto, respuesta_esperada } = valoresDe(e);
          enviar(async () => {
            await pedir(pregunta ? 'PUT' : 'POST', `/evaluacion/preguntas${pregunta ? `/${pregunta.id}` : ''}`, { materia_id: materia, pregunta: texto, respuesta_esperada });
            await alGuardar();
            alCerrar();
          });
        }}
      >
        <SelectorMateria valor={materia} alCambiar={setMateria} solo={esAdmin(usuario) ? undefined : suyas} required error={campo('materia_id')} />
        <AreaTexto etiqueta="Pregunta" name="pregunta" rows={3} required minLength={5} maxLength={1500} defaultValue={pregunta?.pregunta} ayuda="Escríbela como la haría un estudiante." error={campo('pregunta')} />
        <AreaTexto etiqueta="Respuesta esperada" name="respuesta_esperada" rows={5} required maxLength={4000} defaultValue={pregunta?.respuesta_esperada} ayuda="Lo que una buena respuesta debe decir. Las fórmulas van entre signos $, como $x^2$." error={campo('respuesta_esperada')} />
        <NotaDeError error={error} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>
            Volver
          </Boton>
          <Boton type="submit" cargando={enviando}>
            Guardar
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
