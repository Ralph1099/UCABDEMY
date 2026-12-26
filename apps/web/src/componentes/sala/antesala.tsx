'use client';
import { Camera, CameraOff, Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { abreEn, useAhora } from '@/lib/ahora';
import { diaCercano, hora, rangoDeHoras } from '@/lib/fechas';
import { useUsuario } from '@/lib/sesion';
import { nombreCompleto } from '@/lib/textos';
import type { Tutoria } from '@/lib/tipos';
import { Franja, Marca } from '../marca';
import { Avatar, Boton, Casilla, EnlaceBoton, Nota } from '../ui';
import { type Entrada, explicarFalloDeMedios, VIDEO } from './sala-en-vivo';

/** Antes de entrar: revisar el micrófono y la cámara, y elegir si se quiere ahorrar datos. */
export function Antesala({ t, alEntrar }: { t: Tutoria; alEntrar: (e: Entrada) => void }) {
  const usuario = useUsuario();
  const ahora = useAhora(5000);
  const [microfono, setMicrofono] = useState(true);
  const [camara, setCamara] = useState(false);
  const [ahorro, setAhorro] = useState(() => localStorage.getItem('ahorro') === 'si');
  const [aviso, setAviso] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const esTutor = t.tutor.id === usuario.id;
  const abierta = esTutor || ahora >= abreEn(t.inicio);

  useEffect(() => {
    if (!camara) return;
    let vigente = true;
    let pista: MediaStreamTrack | undefined;
    (async () => {
      try {
        const flujo = await navigator.mediaDevices.getUserMedia({ video: VIDEO });
        pista = flujo.getVideoTracks()[0];
        if (!vigente) return pista?.stop();
        if (video.current) video.current.srcObject = flujo;
        setAviso(null);
      } catch (error) {
        setAviso(explicarFalloDeMedios(error, 'cámara'));
        setCamara(false);
      }
    })();
    return () => {
      vigente = false;
      pista?.stop();
    };
  }, [camara]);

  const entrar = async () => {
    setEntrando(true);
    localStorage.setItem('ahorro', ahorro ? 'si' : 'no');
    if (microfono) {
      // Se pide el permiso aquí, para poder explicar qué hacer si el navegador lo niega.
      try {
        const flujo = await navigator.mediaDevices.getUserMedia({ audio: true });
        for (const p of flujo.getTracks()) p.stop();
      } catch (error) {
        setAviso(`${explicarFalloDeMedios(error, 'micrófono')} También puedes entrar sin él: oyes, escribes en la pizarra y usas el chat.`);
        setMicrofono(false);
        setEntrando(false);
        return;
      }
    }
    alEntrar({ microfono, camara, ahorro });
  };

  const interruptor = (activo: boolean) => `inline-flex min-h-11 items-center gap-2 rounded-md px-4 font-medium ${activo ? 'bg-verde text-white' : 'border border-gris/50 bg-white'}`;
  return (
    <div className="min-h-dvh">
      <Franja />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <Marca />
        <div className="mt-8 grid items-center gap-8 md:grid-cols-2">
          <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-verde-osc text-white">
            {camara ? <video ref={video} autoPlay playsInline muted className="size-full -scale-x-100 object-cover" aria-label="Así te ven los demás" /> : <Avatar persona={usuario} tamano="size-24 text-4xl" />}
          </div>
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl">{t.titulo}</h1>
              <p className="text-gris">
                {nombreCompleto(t.tutor)}. {diaCercano(t.inicio)}, {rangoDeHoras(t.inicio, t.fin)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={microfono} onClick={() => setMicrofono(!microfono)} className={interruptor(microfono)}>
                {microfono ? <Mic aria-hidden className="size-5" /> : <MicOff aria-hidden className="size-5" />}
                {microfono ? 'Micrófono encendido' : 'Micrófono apagado'}
              </button>
              <button type="button" aria-pressed={camara} disabled={ahorro} onClick={() => setCamara(!camara)} className={`${interruptor(camara)} disabled:opacity-50`}>
                {camara ? <Camera aria-hidden className="size-5" /> : <CameraOff aria-hidden className="size-5" />}
                {camara ? 'Cámara encendida' : 'Cámara apagada'}
              </button>
            </div>
            <Casilla
              checked={ahorro}
              onChange={(e) => {
                setAhorro(e.target.checked);
                if (e.target.checked) setCamara(false);
              }}
            >
              <span className="font-medium">Ahorrar datos.</span> Sin video, solo voz y pizarra. Úsalo con una conexión lenta o con datos del teléfono.
            </Casilla>
            {aviso && <Nota tipo="cuidado">{aviso}</Nota>}
            {!abierta && <Nota>La sala abre {diaCercano(t.inicio).toLowerCase()} a las {hora(new Date(abreEn(t.inicio)))}</Nota>}
            <div className="flex flex-wrap gap-2">
              <Boton onClick={entrar} disabled={!abierta} cargando={entrando}>
                Entrar a la sala
              </Boton>
              <EnlaceBoton href={`/tutorias/${t.id}`} variante="secundario">
                Volver
              </EnlaceBoton>
            </div>
            <p className="text-gris">Si el tutor graba la sesión, verás un aviso. Se graban la pizarra, la cámara del tutor y las voces.</p>
          </div>
        </div>
      </main>
    </div>
  );
}
