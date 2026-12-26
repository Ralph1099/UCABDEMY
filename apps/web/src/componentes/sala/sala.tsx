'use client';
import clsx from 'clsx';
import { Circle, Crosshair, Download, Ellipsis, Hand, LogOut, MessageSquare, Mic, MicOff, Sigma, Square, Video, VideoOff, Wifi, WifiOff, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ComponentType, type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAhora } from '@/lib/ahora';
import type { ErrorApi } from '@/lib/api';
import { useUsuario } from '@/lib/sesion';
import { plural } from '@/lib/textos';
import type { Tutoria } from '@/lib/tipos';
import { Dialogo } from '../dialogo';
import { Franja, Marca } from '../marca';
import { useAvisar } from '../proveedores';
import { Boton, EnlaceBoton } from '../ui';
import { Antesala } from './antesala';
import { Chat } from './chat';
import { EditorDeEcuacion } from './editor-ecuacion';
import { Grabador } from './grabador';
import { Personas, Voces } from './personas';
import { Pizarra } from './pizarra';
import { CIERRES } from './protocolo';
import { type Entrada, SalaEnVivo } from './sala-en-vivo';

export default function Sala({ t }: { t: Tutoria }) {
  const [entrada, setEntrada] = useState<Entrada | null>(null);
  const [sala, setSala] = useState<SalaEnVivo | null>(null);
  useEffect(() => {
    if (!entrada) return;
    const nueva = new SalaEnVivo(t.id);
    void nueva.entrar(entrada);
    // Cada montaje abre su propia conexión y la cierra al salir, así que no puede crearse antes del efecto.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSala(nueva);
    return () => nueva.salir();
  }, [entrada, t.id]);
  if (!entrada) return <Antesala t={t} alEntrar={setEntrada} />;
  return sala && <SalaAbierta key={t.id} t={t} sala={sala} />;
}

type Icono = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
function Control({ Icono, texto, activo, tono = 'normal', aviso, className, ...p }: { Icono: Icono; texto: string; activo?: boolean; tono?: 'normal' | 'apagado' | 'peligro'; aviso?: number; className?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      {...p}
      aria-pressed={activo}
      className={clsx(
        'relative flex min-w-12 flex-col items-center gap-0.5 rounded-md px-2 py-1.5 text-sm leading-tight disabled:opacity-45',
        tono === 'peligro' ? 'text-rojo hover:bg-rojo-claro' : tono === 'apagado' ? 'bg-rojo-claro text-rojo' : activo ? 'bg-verde text-white' : 'hover:bg-verde-claro',
        className,
      )}
    >
      <Icono aria-hidden className="size-5.5" />
      <span className="max-sm:sr-only">{texto}</span>
      {!!aviso && <span className="absolute top-0.5 right-1 min-w-4.5 rounded-full bg-amarillo px-1 text-center text-xs leading-4.5 font-bold text-tinta">{aviso > 9 ? '9+' : aviso}</span>}
    </button>
  );
}

const PantallaCompleta = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <div className="flex min-h-dvh flex-col">
    <Franja />
    <main className="m-auto max-w-md space-y-4 p-6 text-center">
      <Marca />
      <h1 className="text-2xl">{titulo}</h1>
      {children}
    </main>
  </div>
);

function SalaAbierta({ t, sala }: { t: Tutoria; sala: SalaEnVivo }) {
  const usuario = useUsuario();
  const router = useRouter();
  const avisar = useAvisar();
  const ahora = useAhora();
  const e = useSyncExternalStore(sala.suscribir, sala.leer, sala.leer);
  const lienzo = useRef<HTMLDivElement>(null);
  const [ventana, setVentana] = useState<'chat' | 'mas' | 'salir' | 'terminar' | null>(null);
  const [ecuacion, setEcuacion] = useState<{ id?: string; latex: string } | null>(null);
  const [leidos, setLeidos] = useState<number | null>(null);
  const [descargando, setDescargando] = useState(false);
  const esTutor = t.tutor.id === usuario.id;
  const minutos = Math.round((new Date(t.fin).getTime() - ahora) / 60_000);
  const grabaAqui = e.grabacion !== 'no';

  // Los mensajes que ya estaban al entrar no cuentan como nuevos. En pantallas anchas el chat siempre está a la vista.
  const ultimo = e.mensajes.at(-1)?.id ?? 0;
  if (leidos === null ? e.conexion === 'dentro' : ventana === 'chat' && leidos !== ultimo) setLeidos(ultimo);
  const sinLeer = leidos === null ? 0 : e.mensajes.filter((m) => m.id > leidos && m.usuario_id !== usuario.id).length;

  useEffect(() => {
    if (!grabaAqui) return;
    const advertir = (x: BeforeUnloadEvent) => x.preventDefault();
    window.addEventListener('beforeunload', advertir);
    return () => window.removeEventListener('beforeunload', advertir);
  }, [grabaAqui]);

  const descargar = useCallback(async () => {
    setDescargando(true);
    try {
      await sala.pizarra.descargar(t.titulo, t.inicio);
    } catch (error) {
      avisar((error as ErrorApi).message || 'No se pudo crear el PDF.', 'error');
    } finally {
      setDescargando(false);
    }
  }, [sala, t, avisar]);

  if (typeof e.conexion === 'number') {
    const terminada = e.conexion === 4410;
    return (
      <PantallaCompleta titulo={terminada ? 'La tutoría terminó' : 'Saliste de la sala'}>
        <p>{terminada ? 'En la página de la tutoría quedan la pizarra en PDF y, si se grabó, la grabación.' : CIERRES[e.conexion]}</p>
        {e.grabacion === 'guardando' && <p role="status">Guardando el final de la grabación. No cierres esta página.</p>}
        <div className="flex flex-wrap justify-center gap-2">
          {e.conexion === 4409 && <Boton onClick={() => location.reload()}>Volver a entrar aquí</Boton>}
          <EnlaceBoton href={`/tutorias/${t.id}`} variante={e.conexion === 4409 ? 'secundario' : 'principal'}>
            Ir a la tutoría
          </EnlaceBoton>
        </div>
      </PantallaCompleta>
    );
  }

  const grabar = () =>
    e.grabacion === 'activa'
      ? sala.dejarDeGrabar()
      : sala.grabar({ capas: () => [...(lienzo.current?.querySelectorAll<HTMLCanvasElement>('canvas.excalidraw__canvas') ?? [])], puntero: () => sala.pizarra.punteroEnElLienzo() });
  const abrirEcuacion = () => {
    const elegida = sala.pizarra.ecuacionElegida();
    setEcuacion(elegida ?? { latex: '' });
  };
  const botonGrabar = esTutor && Grabador.disponible() && (
    <Control
      Icono={e.grabacion === 'activa' ? Square : Circle}
      texto={e.grabacion === 'activa' ? 'Detener' : e.grabacion === 'guardando' ? 'Guardando' : 'Grabar'}
      tono={e.grabacion === 'activa' ? 'apagado' : 'normal'}
      disabled={e.grabacion === 'empezando' || e.grabacion === 'guardando' || e.conexion !== 'dentro'}
      onClick={grabar}
    />
  );
  const personas = (className: string) => <Personas e={e} yo={usuario} soyTutor={esTutor} className={className} />;

  return (
    <div className="fixed inset-0 flex flex-col bg-white">
      <Voces enlaces={e.enlaces} />
      <header className="flex items-center gap-3 border-b border-linea px-3 py-1.5">
        <h1 className="min-w-0 flex-1 truncate text-lg">{t.titulo}</h1>
        {e.grabando && (
          <span role="status" className="flex shrink-0 items-center gap-1.5 rounded bg-rojo px-2 py-0.5 font-medium text-white">
            <Circle aria-hidden className="size-3 animate-pulse fill-current" /> Grabando
          </span>
        )}
        {e.conexion !== 'dentro' && (
          <span role="status" className="shrink-0 rounded bg-amarillo-claro px-2 py-0.5 font-medium text-amarillo-osc">
            {e.conexion === 'conectando' ? 'Conectando…' : 'Sin conexión. Reintentando…'}
          </span>
        )}
        <span className="shrink-0 text-gris max-sm:hidden">
          {plural(e.participantes.length + 1, 'persona', 'personas')}
          {minutos > 0 && minutos <= 240 && `, ${minutos >= 60 ? `queda ${Math.floor(minutos / 60)} h ${minutos % 60} min` : `${minutos === 1 ? 'queda' : 'quedan'} ${minutos} min`}`}
          {minutos <= 0 && ', pasó la hora de cierre'}
        </span>
      </header>
      {personas('flex gap-1.5 overflow-x-auto border-b border-linea p-1.5 lg:hidden [&>li]:w-28 [&>li]:shrink-0')}
      {e.aviso && (
        <div role="alert" className="flex items-start gap-2 bg-amarillo-claro px-3 py-2">
          <p className="flex-1">{e.aviso}</p>
          <button type="button" onClick={() => sala.cerrarAviso()} aria-label="Cerrar el aviso">
            <X aria-hidden className="size-5" />
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <Pizarra ref={lienzo} pizarra={sala.pizarra} esTutor={esTutor} alTocar={() => sala.seguirAlTutor(false)} alDescargar={descargar} />
        </div>
        <aside className="hidden w-72 shrink-0 flex-col border-l border-linea lg:flex">
          {personas('grid max-h-[55%] grid-cols-2 gap-1.5 overflow-y-auto p-1.5')}
          <h2 className="border-t border-linea px-3 pt-2 text-lg">Chat</h2>
          <Chat mensajes={e.mensajes} yo={usuario.id} alEnviar={(m) => sala.escribir(m)} />
        </aside>
      </div>

      <footer className="flex items-center justify-between gap-1 border-t border-linea px-2 py-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-1">
          <Control Icono={e.microfono ? Mic : MicOff} texto={e.microfono ? 'Silenciar' : 'Hablar'} tono={e.microfono ? 'normal' : 'apagado'} onClick={() => sala.cambiarMicrofono(!e.microfono)} />
          <Control Icono={e.camara ? Video : VideoOff} texto={e.camara ? 'Apagar cámara' : 'Cámara'} tono={e.camara ? 'normal' : 'apagado'} onClick={() => sala.cambiarCamara(!e.camara)} />
          {!esTutor && <Control Icono={Hand} texto={e.mano ? 'Bajar la mano' : 'Pedir palabra'} activo={e.mano} onClick={() => sala.cambiarMano(!e.mano)} />}
          <Control Icono={e.ahorro ? WifiOff : Wifi} texto="Ahorrar datos" activo={e.ahorro} className="max-lg:hidden" onClick={() => sala.cambiarAhorro(!e.ahorro)} />
        </div>
        <div className="flex gap-1">
          <Control Icono={Sigma} texto="Ecuación" onClick={abrirEcuacion} />
          {!esTutor && <Control Icono={Crosshair} texto="Seguir al tutor" activo={e.siguiendo} className="max-lg:hidden" onClick={() => sala.seguirAlTutor(!e.siguiendo)} />}
          <Control Icono={Download} texto="PDF" className="max-lg:hidden" disabled={descargando} onClick={descargar} />
          <div className="max-sm:hidden">{botonGrabar}</div>
        </div>
        <div className="flex gap-1">
          <Control Icono={MessageSquare} texto="Chat" aviso={sinLeer} className="lg:hidden" onClick={() => setVentana('chat')} />
          <Control Icono={Ellipsis} texto="Más" className="lg:hidden" onClick={() => setVentana('mas')} />
          <Control Icono={LogOut} texto={esTutor ? 'Terminar' : 'Salir'} tono="peligro" onClick={() => setVentana(esTutor ? 'terminar' : 'salir')} />
        </div>
      </footer>

      {ventana === 'chat' && (
        <Dialogo titulo="Chat" alCerrar={() => setVentana(null)}>
          <div className="-mx-5 -mb-5 flex h-[60dvh]">
            <Chat mensajes={e.mensajes} yo={usuario.id} alEnviar={(m) => sala.escribir(m)} />
          </div>
        </Dialogo>
      )}
      {ventana === 'mas' && (
        <Dialogo titulo="Más opciones" alCerrar={() => setVentana(null)}>
          <div className="flex flex-col gap-1 [&_button]:flex-row [&_button]:justify-start [&_button]:gap-3 [&_button]:px-3 [&_button]:py-3 [&_button]:text-base [&_span]:not-sr-only" onClick={(x) => (x.target as HTMLElement).closest('button') && setVentana(null)}>
            <Control Icono={e.ahorro ? WifiOff : Wifi} texto={e.ahorro ? 'Volver a recibir video' : 'Ahorrar datos: solo voz y pizarra'} activo={e.ahorro} onClick={() => sala.cambiarAhorro(!e.ahorro)} />
            {!esTutor && <Control Icono={Crosshair} texto={e.siguiendo ? 'Dejar de seguir al tutor en la pizarra' : 'Seguir al tutor en la pizarra'} activo={e.siguiendo} onClick={() => sala.seguirAlTutor(!e.siguiendo)} />}
            <Control Icono={Download} texto="Descargar la pizarra en PDF" disabled={descargando} onClick={descargar} />
            <div className="sm:hidden [&>button]:w-full">{botonGrabar}</div>
          </div>
        </Dialogo>
      )}
      {ventana === 'salir' && (
        <Dialogo titulo="¿Salir de la sala?" alCerrar={() => setVentana(null)}>
          <p>Puedes volver a entrar mientras la tutoría siga abierta.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Boton variante="secundario" onClick={() => setVentana(null)}>
              Quedarme
            </Boton>
            <Boton onClick={() => router.push(`/tutorias/${t.id}`)}>Salir</Boton>
          </div>
        </Dialogo>
      )}
      {ventana === 'terminar' && (
        <Dialogo titulo="¿Terminar la tutoría?" alCerrar={() => setVentana(null)}>
          <p>Si terminas, la sala se cierra para todos. Si solo sales, los demás pueden seguir y tú puedes volver.</p>
          {grabaAqui && <p className="mt-2">La grabación se guarda en cualquiera de los dos casos.</p>}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Boton variante="secundario" onClick={() => router.push(`/tutorias/${t.id}`)}>
              Solo salir
            </Boton>
            <Boton
              variante="peligro"
              disabled={ahora < new Date(t.inicio).getTime()}
              onClick={() => {
                setVentana(null);
                void sala.terminar();
              }}
            >
              Terminar para todos
            </Boton>
          </div>
        </Dialogo>
      )}
      {ecuacion && (
        <EditorDeEcuacion
          inicial={ecuacion.latex}
          color={sala.pizarra.colorDelLapiz}
          alCerrar={() => setEcuacion(null)}
          alPoner={(latex, dibujo) => {
            sala.pizarra.ponerEcuacion({ latex, ...dibujo }, ecuacion.id);
            setEcuacion(null);
          }}
        />
      )}
    </div>
  );
}
