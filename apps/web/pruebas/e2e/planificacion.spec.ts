import { expect, test } from '@playwright/test';
import { crearCuenta } from './apoyo';

test('El inicio muestra videos de las materias que curso y, al terminar el semestre, los del siguiente', async ({ browser }) => {
  const { page } = await crearCuenta(browser, 'Irene');
  await page.goto('/inicio');
  await expect(page.getByRole('heading', { name: 'Videos de las materias que cursas' })).toBeVisible();
  await page.goto('/ajustes#materias');
  await page.locator('details').filter({ hasText: 'Semestre 2' }).locator('summary').click();
  await page.locator('details').filter({ hasText: 'Semestre 2' }).getByRole('button', { name: 'Marcar todo el semestre' }).click();
  await page.getByRole('button', { name: 'Guardar materias' }).click();
  await expect(page.getByText('Ahora cursas el semestre 3')).toBeVisible();
  await expect(page.getByLabel('Semestre que cursas')).toHaveValue('3');
  await page.goto('/inicio');
  await expect(page.getByRole('heading', { name: 'Videos de las materias que cursas' })).toBeVisible();
  await expect(page.getByText('Semestre 3:')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Regla de la cadena paso a paso' })).toBeHidden();

  await page.goto('/ajustes#materias');
  await page.locator('summary').filter({ hasText: 'Semestre 2' }).click();
  await page.getByRole('button', { name: 'Quitar todo el semestre' }).click();
  await page.getByRole('button', { name: 'Guardar materias' }).click();
  await expect(page.getByText('Ahora cursas el semestre 2')).toBeVisible();
  await expect(page.getByLabel('Semestre que cursas')).toHaveValue('2');
});

test('HU-09: elijo las materias del próximo semestre y recibo qué repasar, según lo que ya aprobé', async ({ browser }) => {
  const { page } = await crearCuenta(browser, 'Nadia');
  await page.goto('/planificacion');
  await page.locator('details').filter({ hasText: 'Cálculo Integral' }).getByText('Cálculo Integral', { exact: true }).check();
  await expect(page.getByText('1 materia elegida')).toBeVisible();
  await page.getByText('Integración por sustitución', { exact: true }).click();
  await page.getByRole('button', { name: 'Guardar y ver qué repasar' }).click();

  await expect(page.getByRole('heading', { name: 'Qué ver antes de empezar' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Qué vas a ver en Cálculo Integral' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Qué repasar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Prelaciones que te faltan' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Regla de la cadena paso a paso' })).toBeVisible();

  await test.step('al marcar la prelación como aprobada, pasa a ser repaso', async () => {
    await page.goto('/ajustes#materias');
    // Solo salen abiertos los semestres anteriores al suyo.
    await page.locator('summary').filter({ hasText: 'Semestre 2' }).click();
    await page.getByRole('checkbox', { name: 'Cálculo Diferencial' }).check();
    await page.getByRole('button', { name: 'Guardar materias' }).click();
    await expect(page.getByText('Materias guardadas')).toBeVisible();
    await page.goto('/planificacion');
    await expect(page.getByText('Integración por sustitución')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Repaso de lo que ya aprobaste' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Prelaciones que te faltan' })).toBeHidden();
  });

  await test.step('la recomendación abre el video', async () => {
    await page.getByRole('link', { name: 'Regla de la cadena paso a paso' }).click();
    await expect(page.locator('video')).toBeVisible();
  });
});
