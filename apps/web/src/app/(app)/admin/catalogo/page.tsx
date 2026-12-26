'use client';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { mutate as refrescar } from 'swr';
import { Dialogo } from '@/componentes/dialogo';
import { useAvisar } from '@/componentes/proveedores';
import { Tabla } from '@/componentes/tabla';
import { AreaTexto, Boton, Campo, enlace, Espera, Etiqueta, NotaDeError, Opciones, Panel, Vacio } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useCatalogo } from '@/lib/catalogo';
import { useEnvio, valoresDe } from '@/lib/envio';
import { numero, plano, plural } from '@/lib/textos';
import type { Tema } from '@/lib/tipos';

interface Materia {
  id: number;
  codigo: string;
  nombre: string;
  activa: boolean;
  temas: number;
  videos: number;
  tutores: number;
}
interface Carrera {
  id: number;
  nombre: string;
  plan: string;
  activa: boolean;
  materias: number;
  personas: number;
}

/** El catálogo se lee en toda la aplicación, así que cada cambio lo pide de nuevo. */
const actualizar = () => Promise.all([refrescar('/admin/catalogo'), refrescar('/catalogo')]);

export default function PaginaDeCatalogo() {
  const [ver, setVer] = useState<'materias' | 'plan'>('materias');
  const { data, error, mutate } = useDatos<{ carreras: Carrera[]; materias: Materia[] }>('/admin/catalogo');
  return (
    <>
      <Opciones etiqueta="Qué mostrar" oculta valor={ver} alCambiar={setVer} opciones={[['materias', 'Materias y temas'], ['plan', 'Plan de estudios']]} className="mb-5" />
      {!data ? <Espera error={error} alReintentar={() => mutate()} /> : ver === 'materias' ? <Materias lista={data.materias} /> : <PlanDeEstudios lista={data.carreras.filter((c) => c.activa)} />}
    </>
  );
}

function Materias({ lista }: { lista: Materia[] }) {
  const [buscar, setBuscar] = useState('');
  const [abierta, setAbierta] = useState<number | null>(null);
  const visibles = lista.filter((m) => plano(`${m.nombre} ${m.codigo}`).includes(plano(buscar.trim())));
  const materia = lista.find((m) => m.id === abierta);
  return (
    <>
      <p className="mb-4 max-w-prose text-gris">Con las materias y sus temas se clasifican los videos, las tutorías y las preguntas al asistente. Para agregar materias nuevas, corrige el plan de estudios.</p>
      <div className="mb-4">
        <label className="relative block">
          <span className="sr-only">Buscar una materia</span>
          <Search aria-hidden className="absolute top-3 left-3 size-5 text-gris" />
          <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Nombre o código de la materia" className="h-11 w-full rounded-md border border-gris/50 bg-white pr-3 pl-10 placeholder:text-gris/75" />
        </label>
      </div>
      {visibles.length === 0 ? (
        <Vacio titulo="Ninguna materia coincide" />
      ) : (
        <div className="rounded-lg border border-linea bg-white px-4 py-2">
          <Tabla
            nombre="Materias"
            filas={visibles}
            clave={(m) => m.id}
            columnas={[
              {
                titulo: 'Materia',
                celda: (m) => (
                  <>
                    <span className="font-medium">{m.nombre}</span> {!m.activa && <Etiqueta>Ya no se ofrece</Etiqueta>}
                    <span className="block text-gris">{m.codigo}</span>
                  </>
                ),
              },
              { titulo: 'Temas', celda: (m) => numero(m.temas), numero: true, className: 'hidden sm:table-cell' },
              { titulo: 'Videos', celda: (m) => numero(m.videos), numero: true },
              { titulo: 'Tutores', celda: (m) => numero(m.tutores), numero: true, className: 'hidden sm:table-cell' },
              {
                titulo: <span className="sr-only">Acciones</span>,
                celda: (m) => (
                  <Boton variante="secundario" tamano="chico" onClick={() => setAbierta(m.id)}>
                    <Pencil aria-hidden className="size-4" />
                    <span className="sr-only sm:not-sr-only">Editar</span>
                    <span className="sr-only"> {m.nombre}</span>
                  </Boton>
                ),
                className: 'text-right',
              },
            ]}
          />
        </div>
      )}
      {materia && <EditarMateria key={materia.id} m={materia} alCerrar={() => setAbierta(null)} />}
    </>
  );
}

function EditarMateria({ m, alCerrar }: { m: Materia; alCerrar: () => void }) {
  const temas = useCatalogo().temasDe(m.id);
  const [editando, setEditando] = useState<number | null>(null);
  const { enviando, error, enviar } = useEnvio();
  const cambiar = (accion: () => Promise<unknown>) =>
    enviar(async () => {
      await accion();
      await actualizar();
      setEditando(null);
    });
  return (
    <Dialogo titulo={m.nombre} alCerrar={alCerrar}>
      <div className="space-y-5">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            const { nombre } = valoresDe(e);
            cambiar(() => pedir('PATCH', `/admin/materias/${m.id}`, { nombre }));
          }}
        >
          <Campo etiqueta={`Nombre (${m.codigo})`} name="nombre" defaultValue={m.nombre} required minLength={2} maxLength={120} className="flex-1" />
          <Boton type="submit" variante="secundario" disabled={enviando}>
            Guardar
          </Boton>
        </form>
        <section>
          <h3 className="mb-1 text-lg">Temas</h3>
          {temas.length === 0 ? (
            <p className="text-gris">Todavía no tiene. Sin temas, los videos solo se clasifican por materia.</p>
          ) : (
            <ul className="divide-y divide-linea">
              {temas.map((t) => (
                <li key={t.id} className="py-1.5">
                  {editando === t.id ? (
                    <EditarTema tema={t} enviando={enviando} alGuardar={(nombre) => cambiar(() => pedir('PATCH', `/admin/temas/${t.id}`, { nombre }))} alQuitar={() => cambiar(() => pedir('DELETE', `/admin/temas/${t.id}`))} />
                  ) : (
                    <span className="flex items-center justify-between gap-3">
                      {t.nombre}
                      <button type="button" className={enlace} onClick={() => setEditando(t.id)}>
                        Cambiar<span className="sr-only"> el tema {t.nombre}</span>
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form
            className="mt-3 flex items-end gap-2"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              const formulario = e.currentTarget;
              const { nombre } = valoresDe(e);
              cambiar(async () => {
                await pedir('POST', `/admin/materias/${m.id}/temas`, { nombre });
                formulario.reset();
              });
            }}
          >
            <Campo etiqueta="Tema nuevo" name="nombre" required minLength={2} maxLength={120} className="flex-1" />
            <Boton type="submit" variante="secundario" disabled={enviando}>
              <Plus aria-hidden className="size-4" /> Agregar
            </Boton>
          </form>
        </section>
        <NotaDeError error={error} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linea pt-4">
          <p className="min-w-0 flex-1 basis-60 text-gris">{m.activa ? 'Si deja de ofrecerse, sale de los formularios. Lo que ya se publicó no se borra.' : 'No aparece en los formularios. Lo que ya se publicó sigue visible.'}</p>
          <Boton variante="secundario" tamano="chico" disabled={enviando} onClick={() => cambiar(() => pedir('PATCH', `/admin/materias/${m.id}`, { activa: !m.activa }))}>
            {m.activa ? 'Dejar de ofrecerla' : 'Volver a ofrecerla'}
          </Boton>
        </div>
      </div>
    </Dialogo>
  );
}

function EditarTema({ tema, enviando, alGuardar, alQuitar }: { tema: Tema; enviando: boolean; alGuardar: (nombre: string) => void; alQuitar: () => void }) {
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        const { nombre } = valoresDe(e);
        alGuardar(nombre!);
      }}
    >
      <Campo etiqueta="Nombre del tema" oculta name="nombre" defaultValue={tema.nombre} required minLength={2} maxLength={120} autoFocus className="flex-1" />
      <Boton type="submit" variante="secundario" disabled={enviando}>
        Guardar
      </Boton>
      <Boton variante="suave" disabled={enviando} onClick={alQuitar} title="Sus videos se quedan en la materia, sin tema">
        <Trash2 aria-hidden className="size-4.5" />
        <span className="sr-only">Quitar el tema. Sus videos se quedan en la materia, sin tema.</span>
      </Boton>
    </form>
  );
}

function PlanDeEstudios({ lista }: { lista: Carrera[] }) {
  const [plan, setPlan] = useState<Carrera | null>(null);
  return (
    <Panel titulo="Plan de estudios">
      <ul className="divide-y divide-linea">
        {lista.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <span className="font-medium">{[c.nombre, c.plan].filter(Boolean).join(', ')}</span>
              <span className="block text-gris">
                {plural(c.materias, 'materia', 'materias')}, {plural(c.personas, 'persona', 'personas')}
              </span>
            </span>
            <Boton variante="secundario" tamano="chico" onClick={() => setPlan(c)}>
              Corregir el plan
            </Boton>
          </li>
        ))}
      </ul>
      {plan && <EditarPlan carrera={plan} alCerrar={() => setPlan(null)} />}
    </Panel>
  );
}

const EJEMPLO = `# 1
MAT-101 | Matemática I | 6
# 2
MAT-102 | Matemática II | 6 | MAT-101
FIS-101 | Física I | 5 | MAT-101 ~MAT-102
# 8
PAS-001 | Pasantía | 4 | 160UC`;

function EditarPlan({ carrera, alCerrar }: { carrera: Carrera; alCerrar: () => void }) {
  const { data, error: fallo, mutate } = useDatos<{ texto: string }>(`/admin/carreras/${carrera.id}/plan`, { revalidateOnFocus: false });
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  return (
    <Dialogo titulo={`Plan de ${[carrera.nombre, carrera.plan].filter(Boolean).join(', ')}`} alCerrar={alCerrar} ancho="max-w-4xl">
      {!data ? (
        <Espera error={fallo} alReintentar={() => mutate()} />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            const { texto } = valoresDe(e);
            enviar(async () => {
              const { materias } = await pedir<{ materias: number }>('PUT', `/admin/carreras/${carrera.id}/plan`, { texto });
              await Promise.all([actualizar(), mutate()]);
              avisar(`Plan guardado, con ${plural(materias, 'materia', 'materias')}`);
              alCerrar();
            });
          }}
        >
          <div className="grid gap-5 md:grid-cols-[1fr_1fr]">
            <div className="space-y-2">
              <p>Una materia por línea: código, nombre, unidades de crédito y requisitos, separados por una barra vertical.</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <code># 2</code> empieza el semestre 2.
                </li>
                <li>Las prelaciones van con su código.</li>
                <li>
                  Los correquisitos llevan <code>~</code> delante.
                </li>
                <li>
                  <code>160UC</code> pide esas unidades de crédito aprobadas.
                </li>
              </ul>
            </div>
            <pre aria-label="Ejemplo" className="overflow-x-auto rounded-md bg-fondo p-3 font-mono text-sm">
              {EJEMPLO}
            </pre>
          </div>
          <AreaTexto etiqueta="Plan de estudios" name="texto" rows={16} defaultValue={data.texto} required spellCheck={false} wrap="off" className="[&_textarea]:font-mono [&_textarea]:text-sm" ayuda="Las materias se reconocen por su código, así que conservan sus videos y tutorías aunque cambies el nombre o el semestre." />
          <NotaDeError error={error} />
          <div className="flex justify-end gap-2">
            <Boton variante="secundario" onClick={alCerrar}>
              Volver
            </Boton>
            <Boton type="submit" cargando={enviando}>
              Guardar el plan
            </Boton>
          </div>
        </form>
      )}
    </Dialogo>
  );
}
