import type { Metadata } from 'next';
import { Verificar } from './formulario';

export const metadata: Metadata = { title: 'Confirmar el correo' };

export default async function Pagina({ searchParams }: PageProps<'/verificar'>) {
  const { correo } = await searchParams;
  return <Verificar correoInicial={typeof correo === 'string' ? correo : ''} />;
}
