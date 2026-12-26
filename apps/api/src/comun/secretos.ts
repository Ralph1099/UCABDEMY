import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Coste de scrypt que recomienda OWASP (N=2^14, r=8, p=5: 16 MB por cálculo). Se guarda con cada contraseña:
 * si algún día se sube, las anteriores siguen sirviendo.
 */
const COSTE = { N: 2 ** 14, p: 5 };

const derivar = (clave: string, sal: Buffer, { N, p }: typeof COSTE) =>
  new Promise<Buffer>((resolver, rechazar) =>
    scrypt(clave.normalize('NFKC'), sal, 32, { N, r: 8, p, maxmem: 256 * 1024 * 1024 }, (error, hash) => (error ? rechazar(error) : resolver(hash))),
  );

/** Hash de contraseña con sal propia: "scrypt$<N>$<p>$<sal>$<hash>". */
export async function cifrarClave(clave: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await derivar(clave, sal, COSTE);
  return ['scrypt', COSTE.N, COSTE.p, sal.toString('base64url'), hash.toString('base64url')].join('$');
}

export async function compararClave(clave: string, guardada: string): Promise<boolean> {
  const [, N, p, sal, hash] = guardada.split('$');
  if (!sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64url');
  const calculado = await derivar(clave, Buffer.from(sal, 'base64url'), { N: Number(N), p: Number(p) });
  return esperado.length === calculado.length && timingSafeEqual(esperado, calculado);
}

export const crearToken = () => randomBytes(32).toString('base64url');
export const hashDe = (texto: string) => createHash('sha256').update(texto).digest('base64url');
export const crearCodigo = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
