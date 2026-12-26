/** Reconoce el tipo real por los primeros bytes: la extensión y el encabezado los decide quien sube. */

const empieza = (b: Buffer, firma: number[], desde = 0) => firma.every((byte, i) => b[desde + i] === byte);

export function esImagen(b: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  if (empieza(b, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (empieza(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (empieza(b, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const esPdf = (b: Buffer) => Buffer.isBuffer(b) && b.subarray(0, 1024).includes('%PDF-');

/** Contenedores que ffmpeg convierte: MP4/MOV, WebM/MKV y AVI. */
export function esVideo(b: Buffer): boolean {
  if (!Buffer.isBuffer(b) || b.length < 12) return false;
  return (
    b.toString('latin1', 4, 8) === 'ftyp' ||
    ['moov', 'mdat', 'wide', 'free', 'skip'].includes(b.toString('latin1', 4, 8)) ||
    empieza(b, [0x1a, 0x45, 0xdf, 0xa3]) ||
    (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'AVI ')
  );
}
