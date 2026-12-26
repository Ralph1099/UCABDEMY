import { expect, test } from '@playwright/test';
import { crearCuenta, entrarComo, materiaPorNombre, VIDEO } from './apoyo';

test('HU-04 y HU-03: subo un video, se convierte y se encuentra por título, materia y por lo que se dice en él', async ({ browser }) => {
  test.setTimeout(300_000);
  const autora = await crearCuenta(browser, 'Irene');
  const { page } = autora;
  const titulo = `Condicionales explicadas ${autora.correo.split('.')[2]!.split('@')[0]}`;
  const logica = String(await materiaPorNombre(autora, 'Lógica'));

  await test.step('subir y etiquetar', async () => {
    await page.goto('/subir');
    await expect(page.getByText(/Te quedan .+\sGB/)).toBeVisible();
    await page.locator('input[type=file]').setInputFiles(VIDEO);
    await expect(page.getByText('Archivo recibido')).toBeVisible();
    await page.getByLabel('Título').fill(titulo);
    await page.getByLabel('Materia').selectOption(logica);
    await page.getByLabel('Tema').selectOption({ index: 1 });
    await page.getByLabel('Descripción').fill('Tabla de verdad y contrarrecíproca.');
    await page.getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByRole('heading', { name: titulo })).toBeVisible();
  });

  await test.step('conversión y transcripción en segundo plano', async () => {
    await expect(page.locator('video')).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole('button', { name: /promesa/i }).first()).toBeVisible({ timeout: 150_000 });
    await expect(page.locator('video')).toHaveJSProperty('readyState', 4);
  });

  const otra = await crearCuenta(browser, 'Pablo');
  const buscar = async (texto: string, materia?: string) => {
    await otra.page.goto('/biblioteca');
    if (materia) await otra.page.getByLabel('Materia').selectOption(materia);
    await otra.page.getByRole('searchbox').fill(texto);
    await otra.page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(otra.page.getByRole('status').filter({ hasText: /\d+ videos?/ })).toBeVisible();
  };
  const resultado = otra.page.getByRole('article').filter({ hasText: titulo });
  await test.step('buscar por título', async () => {
    await buscar(titulo);
    await expect(resultado).toBeVisible();
  });
  await test.step('buscar por materia y por una frase dicha en el video', async () => {
    // El indexado empieza al terminar la transcripción y toma unos segundos más.
    await expect(async () => {
      await buscar('romper la promesa', logica);
      await expect(resultado).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 60_000 });
    await resultado.getByRole('link', { name: /«.+»/ }).click();
    await expect(otra.page).toHaveURL(/\/videos\/[\w-]+\?t=\d+/);
    await expect(otra.page.getByRole('heading', { name: titulo })).toBeVisible();
  });

  await test.step('la administración lo oculta y lo vuelve a mostrar', async () => {
    const admin = await entrarComo(browser, 'admin');
    await admin.page.goto(otra.page.url());
    await admin.page.getByRole('button', { name: 'Ocultar', exact: true }).click();
    await admin.page.getByLabel('Motivo').fill('Revisión de prueba');
    await admin.page.getByRole('dialog').getByRole('button', { name: 'Ocultar' }).click();
    await expect(admin.page.getByText('La administración ocultó este video')).toBeVisible();
    await expect(otra.api('GET', `/videos/${/videos\/([\w-]+)/.exec(otra.page.url())![1]}`)).rejects.toThrow('404');
    await admin.page.getByRole('button', { name: 'Volver a mostrar' }).click();
    await expect(admin.page.getByText('La administración ocultó este video')).toBeHidden();
    await buscar(titulo);
    await expect(resultado).toBeVisible();
  });
});

test('HU-05: valoro y comento un video, y la administración oculta un comentario que otra persona reporta', async ({ browser }) => {
  const [ana, beto] = await Promise.all([crearCuenta(browser, 'Ana'), crearCuenta(browser, 'Beto')]);
  const { videos } = await ana.api<{ videos: { id: string; titulo: string }[] }>('GET', '/videos?buscar=factorial');
  const ruta = `/videos/${videos[0]!.id}`;
  const texto = `¿El caso base siempre es cero? ${ana.correo}`;

  await ana.page.goto(ruta);
  await ana.page.getByRole('group', { name: 'Tu valoración' }).getByRole('button', { name: /^4 de 5/ }).click();
  await expect(ana.page.getByRole('button', { name: /^4 de 5/ })).toHaveAttribute('aria-pressed', 'true');
  await ana.page.getByLabel('Escribe una duda o un comentario').fill(texto);
  await ana.page.getByRole('button', { name: 'Comentar' }).click();
  await expect(ana.page.getByText(texto)).toBeVisible();
  await ana.page.reload();
  await expect(ana.page.getByRole('button', { name: /^4 de 5/ })).toHaveAttribute('aria-pressed', 'true');

  await beto.page.goto(ruta);
  const comentario = beto.page.getByRole('article').filter({ hasText: texto });
  await comentario.getByRole('button', { name: 'Reportar este comentario' }).click();
  await beto.page.getByLabel('¿Qué pasa?').selectOption('Otro motivo');
  await beto.page.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(beto.page.getByText('Gracias. La administración lo va a revisar.')).toBeVisible();

  const admin = await entrarComo(browser, 'admin');
  await admin.page.goto('/admin/contenido');
  const caso = admin.page.getByRole('article').filter({ hasText: texto });
  await caso.getByRole('button', { name: 'Ocultar' }).click();
  await admin.page.getByLabel('Motivo').fill('Prueba de moderación');
  await admin.page.getByRole('dialog').getByRole('button', { name: 'Ocultar' }).click();
  await expect(caso).toBeHidden();
  await beto.page.reload();
  await expect(beto.page.getByRole('heading', { name: /comentario/i }).first()).toBeVisible();
  await expect(beto.page.getByText(texto)).toBeHidden();
});
