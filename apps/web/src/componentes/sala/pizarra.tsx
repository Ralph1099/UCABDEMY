'use client';
import '@excalidraw/excalidraw/index.css';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { Download, LoaderCircle } from 'lucide-react';
import { type Ref, useEffect, useRef, useState } from 'react';
import { cargarExcalidraw, type Excalidraw } from '@/lib/excalidraw';
import type { PizarraCompartida } from './pizarra-compartida';

interface Props {
  pizarra: PizarraCompartida;
  ref: Ref<HTMLDivElement>;
  esTutor: boolean;
  /** La persona empezó a usar la pizarra por su cuenta: deja de seguir al tutor. */
  alTocar: () => void;
  alDescargar: () => void;
}

/** Excalidraw conectado con la sala. */
export function Pizarra({ pizarra, ref, esTutor, alTocar, alDescargar }: Props) {
  const [lib, setLib] = useState<Excalidraw | null>(null);
  const [fallo, setFallo] = useState(false);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const conectada = useRef<PizarraCompartida | null>(null);
  useEffect(() => {
    cargarExcalidraw().then(setLib, () => setFallo(true));
  }, []);

  if (!lib) {
    return (
      <div className="flex size-full items-center justify-center gap-2 bg-white text-gris" role="status">
        {fallo ? 'No se pudo cargar la pizarra. Recarga la página.' : <><LoaderCircle aria-hidden className="size-5 animate-spin" /> Abriendo la pizarra…</>}
      </div>
    );
  }
  const { Excalidraw: Lienzo, MainMenu } = lib;
  return (
    <div ref={ref} className="pizarra size-full">
      <Lienzo
        excalidrawAPI={(a) => (api.current = a)}
        langCode="es-ES"
        isCollaborating
        // Excalidraw avisa el primer cambio cuando ya terminó de prepararse: antes borraría lo que se le ponga.
        onChange={() => {
          if (conectada.current !== pizarra) {
            conectada.current = pizarra;
            setTimeout(() => pizarra.conectar(api.current!, lib));
          }
          pizarra.alCambiar();
        }}
        onPointerUpdate={({ pointer, button }) => pizarra.moverPuntero(pointer.x, pointer.y, pointer.tool === 'laser' && button === 'down')}
        onPointerDown={alTocar}
        initialData={{ appState: { currentItemRoughness: 0, currentItemStrokeWidth: 2 } }}
        validateEmbeddable={false}
        aiEnabled={false}
        UIOptions={{ canvasActions: { changeViewBackgroundColor: false, clearCanvas: esTutor, export: false, loadScene: false, saveToActiveFile: false, saveAsImage: false, toggleTheme: false } }}
      >
        <MainMenu>
          <MainMenu.Item onSelect={alDescargar} icon={<Download aria-hidden />}>
            Descargar en PDF
          </MainMenu.Item>
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.Help />
          {esTutor && <MainMenu.DefaultItems.ClearCanvas />}
        </MainMenu>
      </Lienzo>
    </div>
  );
}
