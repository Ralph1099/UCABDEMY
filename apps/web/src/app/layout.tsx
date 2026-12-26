import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Proveedores } from '@/componentes/proveedores';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'UCABDEMY', template: '%s · UCABDEMY' },
  description: 'Videos, tutorías y un asistente de estudio hechos por y para estudiantes de la UCAB Guayana.',
};
export const viewport: Viewport = { themeColor: '#0b5d3b', width: 'device-width', initialScale: 1 };

/**
 * Si alguien envía un formulario antes de que la página termine de cargar, el navegador la recargaría
 * con los datos en la dirección, contraseña incluida. Se detiene aquí y `Proveedores` lo envía cuando ya hay quien lo atienda.
 */
const RETENER_FORMULARIOS = `addEventListener('submit',function(e){e.preventDefault();if(!window.paginaLista)window.formularioEnEspera=e.target},true)`;

export default function Raiz({ children }: { children: ReactNode }) {
  return (
    <html lang="es-VE">
      <body>
        <script dangerouslySetInnerHTML={{ __html: RETENER_FORMULARIOS }} />
        <Proveedores>{children}</Proveedores>
      </body>
    </html>
  );
}
