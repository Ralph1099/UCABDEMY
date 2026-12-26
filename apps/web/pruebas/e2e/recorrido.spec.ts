import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test } from '@playwright/test';
import { entrarComo } from './apoyo';

/** Abre cada página con cada rol, en computadora y en teléfono, y revisa que cargue sin errores, quepa en la pantalla y sea accesible. */
const PANTALLAS = { computadora: { viewport: { width: 1280, height: 800 } }, 'teléfono': devices['Pixel 7'] };
const COMUNES = ['/inicio', '/biblioteca', '/biblioteca?tipo=cursos', '/biblioteca?tipo=documentos', '/biblioteca?buscar=derivada', '/tutorias', '/tutorias/pedir', '/asistente', '/planificacion', '/asistencia', '/notificaciones', '/ajustes', '/subir', '/subir?tipo=documento', '/cursos/nuevo', '/encuesta'];
const RUTAS: Record<string, string[]> = {
  estudiante: [...COMUNES, '/ser-tutor'],
  tutora: [...COMUNES, '/ser-tutor', '/tutorias/nueva', '/revision', '/revision?ver=conversaciones', '/revision?ver=evaluacion', '/reportes'],
  admin: ['/admin', '/admin/usuarios', '/admin/tutores', '/admin/contenido', '/admin/catalogo', '/admin/validacion', '/admin/configuracion', '/revision', '/reportes', '/biblioteca'],
};
const SIN_SESION = ['/', '/ingresar', '/registro', '/recuperar', '/verificar', '/pagina-que-no-existe', '/recomendacion/enlace-vencido-0000000000000000'];

for (const [pantalla, opciones] of Object.entries(PANTALLAS)) {
  for (const cuenta of ['nadie', ...Object.keys(RUTAS)]) {
    test(`${cuenta === 'nadie' ? 'sin sesión' : cuenta} en ${pantalla}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const persona = cuenta === 'nadie' ? null : await entrarComo(browser, cuenta, opciones);
      const page = persona?.page ?? (await (await browser.newContext(opciones)).newPage());
      const rutas = [...(RUTAS[cuenta] ?? SIN_SESION)];
      if (persona) {
        const [{ videos }, { cursos }, { tutorias }] = await Promise.all([
          persona.api<{ videos: { id: string }[] }>('GET', '/videos?buscar=cadena'),
          persona.api<{ cursos: { id: string }[] }>('GET', cuenta === 'tutora' ? `/cursos?autor=${persona.id}` : '/cursos'),
          persona.api<{ tutorias: { id: string }[] }>('GET', cuenta === 'admin' ? '/tutorias' : `/tutorias?vista=${cuenta === 'tutora' ? 'imparto' : 'inscritas'}`),
        ]);
        rutas.push(`/videos/${videos[0]!.id}`, `/cursos/${cursos[0]!.id}`, `/usuarios/${persona.id}`, ...tutorias.slice(0, 1).map((t) => `/tutorias/${t.id}`));
        if (cuenta === 'tutora') rutas.push(`/videos/${videos[0]!.id}/transcripcion`, `/cursos/${cursos[0]!.id}/editar`, `/tutorias/${tutorias[0]!.id}/editar`);
      }

      let fallos: string[] = [];
      page.on('pageerror', (e) => fallos.push(`excepción: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && fallos.push(`consola: ${m.text()}`));
      page.on('response', (r) => r.status() >= 400 && r.status() !== 404 && fallos.push(`respuesta ${r.status()}: ${r.url()}`));

      const informe: Record<string, string[]> = {};
      for (const ruta of rutas) {
        fallos = [];
        await page.goto(ruta, { waitUntil: 'load' });
        const titulo = await page.getByRole('heading').first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
        if (!titulo) fallos.push('no apareció ningún título');
        const sobra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (sobra > 0) fallos.push(`se sale ${sobra} px de la pantalla`);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        fallos.push(...violations.map((v) => `accesibilidad, ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`));
        if (fallos.length > 0) informe[ruta] = fallos;
      }
      expect(informe).toEqual({});
    });
  }
}
