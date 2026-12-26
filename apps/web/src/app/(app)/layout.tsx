import type { ReactNode } from 'react';
import { Armazon, ConSesion } from '@/componentes/armazon';

export default function ConArmazon({ children }: { children: ReactNode }) {
  return (
    <ConSesion>
      <Armazon>{children}</Armazon>
    </ConSesion>
  );
}
