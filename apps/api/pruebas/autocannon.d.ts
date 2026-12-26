/** Lo que usa carga.ts de autocannon, que no trae sus tipos. */
declare module 'autocannon' {
  export interface Pedido {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  }
  export interface Cliente {
    setHeadersAndBody(cabeceras: Record<string, string>, cuerpo?: string): void;
    setRequests(pedidos: Pedido[]): void;
  }
  export interface Resultado {
    /** Segundos que duró. */
    duration: number;
    errors: number;
    timeouts: number;
    non2xx: number;
  }
  export default function autocannon(opciones: {
    url: string;
    connections: number;
    timeout?: number;
    duration?: number;
    amount?: number;
    overallRate?: number;
    setupClient?: (cliente: Cliente) => void;
  }): Promise<Resultado> & { on(evento: 'response', hacer: (cliente: Cliente, estado: number, bytes: number, tiempo: number) => void): void };
}
