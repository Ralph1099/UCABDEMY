import { readFile } from 'node:fs/promises';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { crearCuenta, crearTutor, type Persona, publicarTutoria } from './apoyo';

const MATERIA = 'Álgebra y Trigonometría';

/** Puntos dibujados que tiene la pizarra en la pantalla de esa persona. */
const tinta = (p: Page) =>
  p.evaluate(() => {
    const lienzo = document.querySelector<HTMLCanvasElement>('canvas.excalidraw__canvas.static')!;
    const { data } = lienzo.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, lienzo.width, lienzo.height);
    let puntos = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! < 150 && data[i + 3]! > 0) puntos++;
    return puntos;
  });

/** Traza con el ratón usando una herramienta de Excalidraw: «p» es el lápiz y «r» el rectángulo. */
async function trazar(p: Page, herramienta: 'p' | 'r', [x1, y1]: [number, number], [x2, y2]: [number, number]) {
  const c = (await p.locator('canvas.excalidraw__canvas.interactive').boundingBox())!;
  await p.mouse.click(c.x + c.width / 2, c.y + c.height - 60);
  await p.keyboard.press(herramienta);
  await p.mouse.move(c.x + x1, c.y + y1);
  await p.mouse.down();
  await p.mouse.move(c.x + x2, c.y + y2, { steps: 12 });
  await p.mouse.up();
}

const veVideo = (p: Page) => p.evaluate(() => [...document.querySelectorAll('video')].some((v) => v.videoWidth > 0 && v.currentTime > 0.3));

async function abrirSala(browser: Browser, titulo: string): Promise<{ id: string; tutor: Persona; estudiante: Persona }> {
  const [tutor, estudiante] = await Promise.all([crearTutor(browser, 'Teresa', MATERIA), crearCuenta(browser, 'Elías')]);
  const id = await publicarTutoria(tutor, MATERIA, { titulo, modalidad: 'en_linea' });
  await estudiante.api('POST', `/tutorias/${id}/inscripcion`);
  await Promise.all(
    [tutor, estudiante].map(async ({ page }) => {
      await page.goto(`/tutorias/${id}`);
      await page.getByRole('link', { name: 'Entrar a la sala' }).click();
      await page.getByRole('button', { name: 'Cámara apagada' }).click();
      await page.getByRole('button', { name: 'Entrar a la sala' }).click();
      await expect(page.locator('canvas.excalidraw__canvas.interactive')).toBeVisible({ timeout: 40_000 });
    }),
  );
  return { id, tutor, estudiante };
}

test('HU-07: durante la videollamada, tutor y estudiante escriben en la misma pizarra', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tutor, estudiante } = await abrirSala(browser, 'Factorización en vivo');
  const [t, e] = [tutor.page, estudiante.page];

  await test.step('se ven y se oyen', async () => {
    await expect.poll(() => veVideo(t), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => veVideo(e), { timeout: 30_000 }).toBe(true);
    await expect(t.getByText('2 personas')).toBeVisible();
  });
  await test.step('lo que dibuja el tutor le llega al estudiante, y al revés', async () => {
    const vacia = await tinta(e);
    await trazar(t, 'p', [220, 160], [520, 240]);
    await expect.poll(() => tinta(e)).toBeGreaterThan(vacia + 200);
    const antes = await tinta(t);
    await trazar(e, 'r', [240, 300], [480, 400]);
    await expect.poll(() => tinta(t)).toBeGreaterThan(antes + 200);
  });
  await test.step('una ecuación', async () => {
    const antes = await tinta(t);
    await e.getByRole('button', { name: 'Ecuación' }).click();
    await e.getByLabel('Ecuación en LaTeX').fill('x^2 + 5x + 6 = (x+2)(x+3)');
    await e.getByRole('button', { name: 'Poner en la pizarra' }).click();
    await expect.poll(() => tinta(t)).toBeGreaterThan(antes + 100);
  });
  await test.step('chat y petición de palabra', async () => {
    await e.getByLabel('Mensaje').fill('¿Y si el signo es negativo?');
    await e.getByLabel('Mensaje').press('Enter');
    await expect(t.getByText('¿Y si el signo es negativo?')).toBeVisible();
    await e.getByRole('button', { name: 'Pedir palabra' }).click();
    await expect(t.getByLabel('Pide la palabra').filter({ visible: true })).toBeVisible();
  });
  await test.step('quien sale y vuelve encuentra la pizarra como estaba', async () => {
    await e.reload();
    await e.getByRole('button', { name: 'Entrar a la sala' }).click();
    await expect(e.locator('canvas.excalidraw__canvas.interactive')).toBeVisible({ timeout: 40_000 });
    await expect.poll(() => tinta(e)).toBeGreaterThan(500);
  });
});

test('HU-08: al terminar, el estudiante ve la grabación y descarga la pizarra en PDF', async ({ browser }) => {
  test.setTimeout(240_000);
  const { tutor, estudiante } = await abrirSala(browser, 'Productos notables grabados');
  const [t, e] = [tutor.page, estudiante.page];

  await t.getByRole('button', { name: 'Grabar' }).click();
  await expect(e.getByText('Grabando')).toBeVisible();
  await trazar(t, 'p', [220, 160], [520, 240]);
  await trazar(t, 'r', [240, 300], [480, 400]);
  await t.waitForTimeout(6000);
  await t.getByRole('button', { name: 'Terminar' }).click();
  await t.getByRole('button', { name: 'Terminar para todos' }).click();
  await expect(e.getByRole('heading', { name: 'La tutoría terminó' })).toBeVisible();
  await expect(t.getByRole('heading', { name: 'La tutoría terminó' })).toBeVisible();

  await e.getByRole('link', { name: 'Ir a la tutoría' }).click();
  await test.step('pizarra en PDF', async () => {
    const [descarga] = await Promise.all([e.waitForEvent('download'), e.getByRole('button', { name: 'Descargar la pizarra en PDF' }).click()]);
    const pdf = await readFile(await descarga.path());
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2000);
  });
  await test.step('valoración', async () => {
    await e.getByRole('button', { name: /^5 de 5/ }).click();
    await e.getByRole('button', { name: 'Enviar' }).click();
    await expect(e.getByText('Gracias por tu opinión.')).toBeVisible();
  });
  await test.step('grabación', async () => {
    const grabacion = e.getByLabel('Grabación de Productos notables grabados');
    await expect(grabacion).toBeVisible({ timeout: 120_000 });
    await expect.poll(() => grabacion.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(4);
  });
  await test.step('el tutor la publica en la biblioteca con permiso de quienes participaron', async () => {
    // La página del tutor sigue en la sala cerrada hasta que la grabación termina de guardarse.
    await t.goto(e.url());
    await t.getByRole('button', { name: 'Publicar en la biblioteca' }).click();
    await t.getByRole('checkbox', { name: /están de acuerdo/ }).check();
    await t.getByRole('dialog').getByRole('button', { name: 'Publicar' }).click();
    await expect(t.getByText('La grabación se está preparando para la biblioteca')).toBeVisible();
    await expect(t.getByRole('link', { name: 'Ver en la biblioteca' })).toBeVisible();
  });
});
