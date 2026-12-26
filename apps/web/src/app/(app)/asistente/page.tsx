'use client';
import { MessageSquareText, Plus, Square, Trash2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useRef, useState } from 'react';
import { mutate } from 'swr';
import { Confirmar, Dialogo } from '@/componentes/dialogo';
import { SelectorMateria } from '@/componentes/materias';
import { useAvisar } from '@/componentes/proveedores';
import { type Mensaje, Respuesta } from '@/componentes/respuesta';
import { TextoRico } from '@/componentes/texto-rico';
import { Boton, Encabezado, enlace, Espera, Nota, NotaDeError, Panel } from '@/componentes/ui';
import { consulta, ErrorApi, pedir, useDatos } from '@/lib/api';
import { type Modo, preguntar } from '@/lib/asistente';
import { useEnvio } from '@/lib/envio';
import { hace } from '@/lib/fechas';
import { plural } from '@/lib/textos';
import type { FichaVideo } from '@/lib/tipos';

interface Estado {
  proveedor: string | null;
  limite: number;
  restantes: number;
  guarda_conversaciones: boolean | null;
}
interface Conversacion {
  id: string;
  titulo: string;
  materia_id: number | null;
  mensajes: Mensaje[];
}
interface EnLista {
  id: string;
  titulo: string;
  materia: string | null;
  actualizada_en: string;
}

/** Texto con el que se muestra y se guarda el pedido de ampliar una pista. */
const AMPLIAR = 'Explícame más';

export default function Pagina() {
  return (
    <Suspense>
      <Asistente />
    </Suspense>
  );
}

function Asistente() {
  const q = useSearchParams();
  const avisar = useAvisar();
  const estado = useDatos<Estado>('/asistente');
  const guarda = estado.data?.guarda_conversaciones;
  const lista = useDatos<{ conversaciones: EnLista[] }>(guarda ? '/asistente/conversaciones' : null);
  // Cambiar la clave empieza un chat limpio. `actual` es la conversación guardada que se está viendo.
  const [chat, setChat] = useState<{ clave: number; inicial: Conversacion | null }>({ clave: 0, inicial: null });
  const [actual, setActual] = useState<string | null>(null);
  const [empezado, setEmpezado] = useState(false);
  const [porBorrar, setPorBorrar] = useState<EnLista | null>(null);
  const [verLista, setVerLista] = useState(false);
  const { enviando: abriendo, error, enviar } = useEnvio();

  const marcar = (id: string | null) => {
    setActual(id);
    window.history.replaceState(null, '', `/asistente${consulta({ c: id })}`);
  };
  const nueva = () => {
    setChat((c) => ({ clave: c.clave + 1, inicial: null }));
    setEmpezado(false);
    marcar(null);
  };
  const abrir = (id: string) =>
    enviar(async () => {
      const inicial = await pedir<Conversacion>('GET', `/asistente/conversaciones/${id}`);
      setChat((c) => ({ clave: c.clave + 1, inicial }));
      setEmpezado(true);
      marcar(id);
      setVerLista(false);
    });

  const pedida = useRef(q.get('c'));
  useEffect(() => {
    if (pedida.current) abrir(pedida.current);
    pedida.current = null;
    // Solo al entrar a la página: después, la dirección sigue a lo que se elige aquí.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!estado.data) return <Espera error={estado.error} alReintentar={() => estado.mutate()} />;

  const conversaciones = lista.data?.conversaciones ?? [];
  const historial = (
    <ul className="space-y-0.5">
      {conversaciones.map((c) => (
        <li key={c.id} className="group flex items-start rounded-md has-aria-[current=true]:bg-verde-claro hover:bg-verde-claro">
          <button type="button" onClick={() => abrir(c.id)} aria-current={c.id === actual} className="min-w-0 flex-1 px-3 py-2 text-left">
            <span className="block truncate font-medium">{c.titulo}</span>
            <span className="block truncate text-base text-gris">{[c.materia, hace(c.actualizada_en)].filter(Boolean).join(', ')}</span>
          </button>
          <button type="button" onClick={() => setPorBorrar(c)} aria-label={`Borrar la conversación «${c.titulo}»`} className="m-1.5 rounded p-1.5 text-gris hover:bg-white hover:text-rojo">
            <Trash2 aria-hidden className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <Encabezado
        titulo="Asistente de estudio"
        accion={
          <>
            {conversaciones.length > 0 && (
              <Boton variante="secundario" className="lg:hidden" onClick={() => setVerLista(true)}>
                <MessageSquareText aria-hidden className="size-4.5" /> Guardadas
              </Boton>
            )}
            {empezado && (
              <Boton variante="secundario" onClick={nueva}>
                <Plus aria-hidden className="size-4.5" /> Nueva conversación
              </Boton>
            )}
          </>
        }
      >
        {estado.data.proveedor
          ? 'Responde con lo que se explica en los videos y documentos de la plataforma, y te lleva al minuto exacto.'
          : 'Por ahora no redacta respuestas: te lleva a la parte del video o del documento donde se habla de lo que preguntas.'}
      </Encabezado>

      <div className={guarda ? 'grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]' : 'max-w-4xl'}>
        <div className="min-w-0">
          <NotaDeError error={error} className="mb-4" />
          {abriendo ? (
            <Espera filas={2} />
          ) : (
            <Chat
              key={chat.clave}
              inicial={chat.inicial}
              materiaInicial={Number(q.get('materia')) || null}
              estado={estado.data}
              alEmpezar={() => setEmpezado(true)}
              alResponder={(id, restantes) => {
                estado.mutate((e) => e && { ...e, restantes }, { revalidate: false });
                if (id) {
                  if (id !== actual) marcar(id);
                  lista.mutate();
                }
              }}
            />
          )}
        </div>
        {guarda && (
          <aside className="hidden lg:block">
            <h2 className="mb-2 px-3 text-lg">Conversaciones guardadas</h2>
            {conversaciones.length > 0 ? historial : <p className="px-3 text-gris">Las que tengas desde ahora aparecen aquí.</p>}
          </aside>
        )}
      </div>

      {verLista && (
        <Dialogo titulo="Conversaciones guardadas" alCerrar={() => setVerLista(false)}>
          <div className="-mx-3">{historial}</div>
        </Dialogo>
      )}
      {porBorrar && (
        <Confirmar
          titulo="Borrar conversación"
          accion="Borrar"
          peligro
          alCerrar={() => setPorBorrar(null)}
          alConfirmar={async () => {
            await pedir('DELETE', `/asistente/conversaciones/${porBorrar.id}`);
            if (porBorrar.id === actual) nueva();
            await lista.mutate();
            avisar('Conversación borrada');
          }}
        >
          <p>«{porBorrar.titulo}» se borra por completo y no se puede recuperar.</p>
        </Confirmar>
      )}
    </>
  );
}

function Consentimiento() {
  const { enviando, error, enviar } = useEnvio();
  const responder = (guardar: boolean) =>
    enviar(async () => {
      await pedir('PUT', '/perfil/consentimiento', { guardar });
      await Promise.all([mutate('/asistente'), mutate('/sesion')]);
    });
  return (
    <Panel titulo="¿Guardamos tus conversaciones?" className="mb-5">
      <p>
        Si aceptas, puedes volver a leerlas desde cualquier dispositivo. Además, los tutores de la materia pueden leer las preguntas y las respuestas, sin tu nombre, para revisar si el asistente responde bien. Las borras cuando quieras.
      </p>
      <p className="mt-2">Si no aceptas, se pierden al cerrar la página y el asistente funciona igual.</p>
      <NotaDeError error={error} className="mt-3" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Boton cargando={enviando} onClick={() => responder(true)}>
          Guardarlas
        </Boton>
        <Boton variante="secundario" disabled={enviando} onClick={() => responder(false)}>
          No guardarlas
        </Boton>
      </div>
      <p className="mt-2 text-base text-gris">Puedes cambiarlo en los ajustes de tu cuenta.</p>
    </Panel>
  );
}

function Chat({ inicial, materiaInicial, estado, alEmpezar, alResponder }: { inicial: Conversacion | null; materiaInicial: number | null; estado: Estado; alEmpezar: () => void; alResponder: (conversacion: string | null, restantes: number) => void }) {
  const [mensajes, setMensajes] = useState<Mensaje[]>(inicial?.mensajes ?? []);
  const [id, setId] = useState(inicial?.id ?? null);
  const [materia, setMateria] = useState(inicial ? inicial.materia_id : materiaInicial);
  const [texto, setTexto] = useState('');
  /** Lo que se lleva escrito de la respuesta en curso; null cuando no hay ninguna. */
  const [parcial, setParcial] = useState<string | null>(null);
  const [fallo, setFallo] = useState<{ error: ErrorApi; pregunta: string; modo: Modo } | null>(null);
  const control = useRef<AbortController | null>(null);
  const seguir = useRef(true);
  const sinPreguntas = estado.restantes <= 0;

  useEffect(() => () => control.current?.abort(), []);

  // La página acompaña a la respuesta mientras se escribe, salvo que la persona suba a releer algo.
  useEffect(() => {
    const alDesplazar = () => (seguir.current = window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 160);
    window.addEventListener('scroll', alDesplazar, { passive: true });
    return () => window.removeEventListener('scroll', alDesplazar);
  }, []);
  useEffect(() => {
    if (mensajes.length > 0 && seguir.current) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  }, [mensajes, parcial]);

  const consultar = async (pregunta: string, modo: Modo) => {
    const previos = mensajes;
    const nuevos: Mensaje[] = [...previos, { id: `p${previos.length}`, rol: 'estudiante', contenido: modo === 'ampliar' ? AMPLIAR : pregunta, fuentes: [], tipo: null }];
    const responderCon = (r: Pick<Mensaje, 'contenido' | 'fuentes' | 'tipo'>) => setMensajes([...nuevos, { id: `r${nuevos.length}`, rol: 'asistente', ...r }]);
    const c = new AbortController();
    control.current = c;
    seguir.current = true;
    alEmpezar();
    setFallo(null);
    setMensajes(nuevos);
    setParcial('');
    let escrito = '';
    try {
      const fin = await preguntar(
        { pregunta, modo, materia_id: materia, conversacion_id: id, historial: previos.slice(-6).map((m) => ({ rol: m.rol, contenido: m.contenido.slice(0, 4000) })) },
        (trozo) => setParcial((escrito += trozo)),
        c.signal,
      );
      responderCon({ contenido: fin.texto, fuentes: fin.fuentes, tipo: fin.tipo });
      setId(fin.conversacion_id);
      alResponder(fin.conversacion_id, fin.restantes);
    } catch (e) {
      if (c.signal.aborted && escrito) {
        responderCon({ contenido: escrito, fuentes: [], tipo: 'respuesta' });
        alResponder(id, estado.restantes - 1);
      } else {
        setMensajes(previos);
        if (modo === 'pista') setTexto(pregunta);
        if (!c.signal.aborted) setFallo({ error: e instanceof ErrorApi ? e : new ErrorApi(0, 'error', 'Algo falló en la página. Recárgala e intenta de nuevo.'), pregunta, modo });
      }
    } finally {
      setParcial(null);
    }
  };

  const alEnviar = (e: FormEvent) => {
    e.preventDefault();
    const pregunta = texto.trim();
    if (pregunta.length < 3 || parcial !== null || sinPreguntas) return;
    setTexto('');
    consultar(pregunta, 'pista');
  };

  return (
    <>
      {estado.guarda_conversaciones === null && <Consentimiento />}
      {mensajes.length === 0 && parcial === null ? (
        <Sugerencias materia={materia} redacta={!!estado.proveedor} alElegir={(p) => consultar(p, 'pista')} desactivadas={sinPreguntas} />
      ) : (
        <div role="log" aria-label="Conversación" aria-busy={parcial !== null} className="space-y-6">
          {mensajes.map((m, i) => {
            if (m.rol === 'estudiante') {
              return (
                <p key={m.id} className="ml-auto w-fit max-w-[85%] rounded-lg rounded-br-none bg-verde px-4 py-2.5 whitespace-pre-line text-white">
                  <span className="sr-only">Tú: </span>
                  {m.contenido}
                </p>
              );
            }
            const original = mensajes.slice(0, i).findLast((x) => x.rol === 'estudiante' && x.contenido !== AMPLIAR)?.contenido ?? '';
            return (
              <Respuesta
                key={m.id}
                mensaje={m}
                pregunta={original}
                modo={mensajes[i - 1]?.contenido === AMPLIAR ? 'ampliar' : 'pista'}
                materiaId={materia}
                alAmpliar={i === mensajes.length - 1 && parcial === null && !sinPreguntas ? () => consultar(original, 'ampliar') : undefined}
              />
            );
          })}
          {parcial !== null &&
            (parcial ? (
              <TextoRico texto={parcial} />
            ) : (
              <p className="flex items-center gap-2.5 text-gris">
                <span aria-hidden className="flex gap-1">
                  {[0, 1, 2].map((n) => (
                    <span key={n} className="size-2 animate-pulse rounded-full bg-verde" style={{ animationDelay: `${n * 200}ms` }} />
                  ))}
                </span>
                Buscando en los videos y documentos
              </p>
            ))}
        </div>
      )}

      {fallo && (
        <Nota tipo="error" className="mt-5">
          {fallo.error.message}{' '}
          {fallo.error.estado !== 429 && (
            <button type="button" className={enlace} onClick={() => (setTexto(''), consultar(fallo.pregunta, fallo.modo))}>
              Enviar otra vez
            </button>
          )}
        </Nota>
      )}

      <form onSubmit={alEnviar} className="sticky bottom-[calc(4.4rem+env(safe-area-inset-bottom))] z-20 mt-6 rounded-lg border border-gris/40 bg-white p-3 shadow-md focus-within:border-verde lg:bottom-5">
        <label htmlFor="pregunta" className="sr-only">
          Tu pregunta
        </label>
        <textarea
          id="pregunta"
          rows={2}
          maxLength={1500}
          value={texto}
          disabled={sinPreguntas}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            // Con teclado físico, Enter envía. En el teléfono, Enter baja de línea.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) alEnviar(e);
          }}
          placeholder={sinPreguntas ? 'Llegaste al límite de hoy' : 'Escribe lo que no entiendes'}
          className="block max-h-48 w-full resize-none bg-transparent px-1 field-sizing-content outline-none placeholder:text-gris/75"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <SelectorMateria etiqueta="Buscar en" oculta valor={materia} alCambiar={setMateria} vacio="Todas las materias" className="min-w-0 max-w-72 flex-1" />
          {parcial !== null ? (
            <Boton variante="secundario" onClick={() => control.current?.abort()}>
              <Square aria-hidden className="size-3.5 fill-current" /> Detener
            </Boton>
          ) : (
            <Boton type="submit" disabled={sinPreguntas || texto.trim().length < 3}>
              Preguntar
            </Boton>
          )}
        </div>
        <p className="mt-2 text-sm text-gris">
          Puede equivocarse: compruébalo en el video o con un tutor.{' '}
          {sinPreguntas ? 'Mañana puedes volver a preguntar.' : estado.restantes <= 10 && `Te ${estado.restantes === 1 ? 'queda' : 'quedan'} ${plural(estado.restantes, 'pregunta', 'preguntas')} por hoy.`}
        </p>
      </form>
    </>
  );
}

/** Preguntas para empezar, sacadas de los videos más vistos: así siempre hay algo que responder. */
function Sugerencias({ materia, redacta, alElegir, desactivadas }: { materia: number | null; redacta: boolean; alElegir: (pregunta: string) => void; desactivadas: boolean }) {
  const { data } = useDatos<{ videos: FichaVideo[] }>(`/videos${consulta({ orden: 'vistos', materia })}`);
  const videos = data?.videos.filter((v) => v.transcripcion === 'lista').slice(0, 4) ?? [];
  return (
    <section>
      <h2 className="text-xl">¿Qué quieres entender?</h2>
      {redacta && <p className="mt-1 max-w-prose text-gris">Primero te da una pista para que sigas tú. Si la necesitas, después pide la explicación completa. No resuelve tareas ni exámenes que se califican.</p>}
      {videos.length > 0 && (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {videos.map((v) => (
            <li key={v.id}>
              <button type="button" disabled={desactivadas} onClick={() => alElegir(`¿Qué debo saber sobre ${v.titulo.charAt(0).toLowerCase()}${v.titulo.slice(1)}?`)} className="h-full w-full rounded-lg border border-linea bg-white px-4 py-3 text-left hover:border-verde disabled:opacity-60">
                <span className="block font-medium">{v.titulo}</span>
                <span className="text-base text-gris">{v.materia}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
