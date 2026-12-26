import { expect, test } from '@playwright/test';
import { codigoDe, correoNuevo, crearCuenta } from './apoyo';

test('HU-01: me registro con el correo institucional y activo la cuenta con el código que me llega', async ({ page }) => {
  const correo = correoNuevo('registro');
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Rosa');
  await page.getByLabel('Apellido').fill('Medina');
  await page.getByLabel('Correo institucional').fill(correo);
  await page.getByLabel('Contraseña').fill('una-clave-larga');
  await page.getByLabel('Semestre').selectOption('3');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();

  await expect(page.getByRole('heading', { name: 'Confirma tu correo' })).toBeVisible();
  await page.getByLabel('Código').fill('000000');
  await page.getByRole('button', { name: 'Activar mi cuenta' }).click();
  await expect(page.getByText('El código no es correcto.')).toBeVisible();

  await page.getByLabel('Código').fill(await codigoDe(correo, 'Confirma tu correo'));
  await page.getByRole('button', { name: 'Activar mi cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Hola, Rosa' })).toBeVisible();
});

test('HU-01: el registro rechaza un correo que no es de la universidad', async ({ page }) => {
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Rosa');
  await page.getByLabel('Apellido').fill('Medina');
  await page.getByLabel('Correo institucional').fill('rosa.medina@example.com');
  await page.getByLabel('Contraseña').fill('una-clave-larga');
  await page.getByLabel('Semestre').selectOption('1');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Usa tu correo institucional (@est.ucab.edu.ve o @ucab.edu.ve).')).toBeVisible();
  await expect(page).toHaveURL(/registro/);
});

test('con una conexión lenta, pulsar «Entrar» antes de que cargue la página no pone la contraseña en la dirección', async ({ browser }) => {
  const { page, correo, clave, contexto } = await crearCuenta(browser, 'Lenta');
  await contexto.clearCookies();
  await page.route('**/_next/static/**/*.js', async (ruta) => {
    await new Promise((r) => setTimeout(r, 2000));
    await ruta.continue();
  });
  const direcciones: string[] = [];
  page.on('request', (r) => direcciones.push(r.url()));
  await page.goto('/ingresar', { waitUntil: 'commit' });
  await page.getByLabel('Correo institucional').fill(correo);
  await page.getByLabel('Contraseña').fill(clave);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hola, Lenta' })).toBeVisible();
  expect(direcciones.filter((d) => d.includes(clave))).toEqual([]);
});

test('recupero la contraseña, vuelvo a entrar y al salir las páginas piden la sesión', async ({ browser }) => {
  const { page, correo, contexto } = await crearCuenta(browser, 'Olvido');
  await contexto.clearCookies();
  await page.goto('/ingresar');
  await page.getByRole('link', { name: 'Olvidé mi contraseña' }).click();
  await expect(page.getByRole('heading', { name: 'Recuperar la contraseña' })).toBeVisible();
  await page.getByLabel('Correo institucional').fill(correo);
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByRole('heading', { name: 'Elige una contraseña nueva' })).toBeVisible();
  await page.getByLabel('Código').fill(await codigoDe(correo, 'Cambia tu contraseña'));
  await page.getByLabel('Contraseña nueva').fill('otra-clave-larga');
  await page.getByRole('button', { name: 'Cambiar la contraseña' }).click();
  await expect(page.getByRole('heading', { name: 'Hola, Olvido' })).toBeVisible();

  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  await page.goto('/planificacion');
  await expect(page).toHaveURL(/ingresar\?volver=%2Fplanificacion/);
  await page.getByLabel('Correo institucional').fill(correo);
  await page.getByLabel('Contraseña').fill('otra-clave-larga');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/planificacion$/);
});
