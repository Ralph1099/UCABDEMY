import { expect, test } from 'vitest';
import { type Acceso, accesoDe } from '../../herramientas/acceso.js';
import { iniciar, pedirCon, persona } from '../apoyo.js';

test('cada ruta de la API exige la sesión o el rol que dice la documentación', async () => {
  const app = await iniciar();
  const [estudiante, tutor] = await Promise.all([persona(app), persona(app, { materias: ['FING-02003'] })]);
  const anonimo = pedirCon(app);
  const real: Record<string, Acceso> = {};
  const documentado: Record<string, Acceso> = {};

  for (const [ruta, metodos] of Object.entries(app.swagger().paths!)) {
    for (const metodo of Object.keys(metodos as object).map((m) => m.toUpperCase() as 'GET')) {
      const clave = `${metodo} ${ruta}`;
      // El permiso se revisa antes que los datos: basta con llamar a la ruta con valores cualesquiera.
      const url = ruta.replace(/^\/api/, '').replace(/\{\w+\}/g, '1');
      documentado[clave] = accesoDe(metodo, ruta);
      if ((await anonimo(metodo, url)).estado !== 401) real[clave] = 'Cualquiera';
      else if ((await tutor.pedir(metodo, url)).texto.includes('solo para administradores')) real[clave] = 'Administración';
      else if ((await estudiante.pedir(metodo, url)).texto.includes('solo para tutores verificados')) real[clave] = 'Tutores';
      else real[clave] = 'Con sesión';
    }
  }
  expect(Object.keys(real).length).toBeGreaterThan(130);
  expect(real).toEqual(documentado);
});
