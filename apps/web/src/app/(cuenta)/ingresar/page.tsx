import type { Metadata } from 'next';
import { Ingresar } from './formulario';

export const metadata: Metadata = { title: 'Iniciar sesión' };

export default async function Pagina({ searchParams }: PageProps<'/ingresar'>) {
  const { volver } = await searchParams;
  return <Ingresar volver={typeof volver === 'string' ? volver : undefined} />;
}
