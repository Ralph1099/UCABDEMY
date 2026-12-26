/** Recorta al centro y reduce una foto antes de enviarla: así sirve cualquier foto del teléfono, sin importar su peso. */
export async function fotoCuadrada(archivo: File, lado = 480): Promise<Blob | null> {
  const imagen = await createImageBitmap(archivo).catch(() => null);
  if (!imagen) return null;
  const corte = Math.min(imagen.width, imagen.height);
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = lado;
  lienzo.getContext('2d')!.drawImage(imagen, (imagen.width - corte) / 2, (imagen.height - corte) / 2, corte, corte, 0, 0, lado, lado);
  imagen.close();
  return new Promise((listo) => lienzo.toBlob(listo, 'image/jpeg', 0.88));
}
