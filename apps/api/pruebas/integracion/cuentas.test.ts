import { beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../../src/app.js';
import { bd, sql } from '../../src/comun/bd.js';
import { borrarCuentas } from '../../src/modulos/perfiles/borrado.js';
import { almacen, cola, iniciar, materia, pedirCon, persona, subir, videoListo } from '../apoyo.js';

let app: App;
beforeAll(async () => void (app = await iniciar()));
const cookieDe = (encabezados: Record<string, unknown>) => String(encabezados['set-cookie']).split(';')[0]!;

describe('registro con correo institucional', () => {
  const datos = { nombre: 'Ana', apellido: 'Pérez', correo: 'ANA@est.ucab.edu.ve', clave: 'clave-larga-1' };
  const anonimo = () => pedirCon(app);

  it('rechaza un correo que no es de la universidad y explica por qué', async () => {
    const r = await anonimo()<{ error: { codigo: string; mensaje: string } }>('POST', '/cuentas', { ...datos, correo: 'ana@gmail.com' });
    expect(r.estado).toBe(400);
    expect(r.datos.error).toEqual({ codigo: 'correo_no_institucional', mensaje: 'Usa tu correo institucional (@est.ucab.edu.ve o @ucab.edu.ve).' });
  });

  it('valida los campos y dice cuál corregir', async () => {
    const r = await anonimo()<{ error: { campos: Record<string, string> } }>('POST', '/cuentas', { ...datos, clave: 'corta', nombre: '' });
    expect(r.estado).toBe(400);
    expect(r.datos.error.campos).toEqual({ clave: 'Escribe al menos 8 caracteres.', nombre: 'Escribe al menos 2 caracteres.' });
  });

  it('activa la cuenta con el código del correo y abre la sesión', async () => {
    expect((await anonimo()('POST', '/cuentas', datos)).estado).toBe(201);
    const codigo = cola.codigoPara('ana@est.ucab.edu.ve')!;
    expect((await anonimo()('POST', '/sesion', { correo: datos.correo, clave: datos.clave })).estado).toBe(403);
    expect((await anonimo()('POST', '/cuentas/verificacion', { correo: datos.correo, codigo: codigo === '000000' ? '111111' : '000000' })).estado).toBe(400);

    const r = await anonimo()('POST', '/cuentas/verificacion', { correo: datos.correo, codigo });
    expect(r.estado).toBe(204);
    expect(String(r.encabezados['set-cookie'])).toMatch(/HttpOnly.*SameSite=Lax/);
    const sesion = await pedirCon(app, cookieDe(r.encabezados))<{ usuario: { nombre: string; rol: string } }>('GET', '/sesion');
    expect(sesion.datos.usuario).toMatchObject({ nombre: 'Ana', rol: 'estudiante' });
    // El mismo código no sirve dos veces.
    expect((await anonimo()('POST', '/cuentas/verificacion', { correo: datos.correo, codigo })).estado).toBe(400);
  });

  it('no permite registrar dos veces el mismo correo ni entrar con otra clave', async () => {
    expect((await anonimo()('POST', '/cuentas', datos)).estado).toBe(409);
    expect((await anonimo()('POST', '/sesion', { correo: datos.correo, clave: 'otra-clave-9' })).estado).toBe(401);
    expect((await anonimo()('POST', '/sesion', { correo: datos.correo, clave: datos.clave })).estado).toBe(204);
  });

  it('permite recuperar la contraseña y cierra las sesiones anteriores', async () => {
    const vieja = cookieDe((await anonimo()('POST', '/sesion', { correo: datos.correo, clave: datos.clave })).encabezados);
    expect((await anonimo()('POST', '/cuentas/codigo', { correo: datos.correo, tipo: 'restablecer_clave' })).estado).toBe(204);
    const codigo = cola.codigoPara('ana@est.ucab.edu.ve');
    expect((await anonimo()('POST', '/cuentas/clave', { correo: datos.correo, codigo, clave: 'clave-nueva-2' })).estado).toBe(204);
    expect((await pedirCon(app, vieja)<{ usuario: null }>('GET', '/sesion')).datos.usuario).toBeNull();
    expect((await anonimo()('POST', '/sesion', { correo: datos.correo, clave: 'clave-nueva-2' })).estado).toBe(204);
  });

  it('no revela si un correo está registrado', async () => {
    const antes = cola.trabajos.length;
    expect((await anonimo()('POST', '/cuentas/codigo', { correo: 'nadie@est.ucab.edu.ve', tipo: 'restablecer_clave' })).estado).toBe(204);
    expect(cola.trabajos).toHaveLength(antes);
  });

  it('bloquea el código después de cinco intentos fallidos', async () => {
    const correo = 'luis@est.ucab.edu.ve';
    await anonimo()('POST', '/cuentas', { ...datos, correo });
    const codigo = cola.codigoPara(correo)!;
    const malo = codigo === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i++) await anonimo()('POST', '/cuentas/verificacion', { correo, codigo: malo });
    expect((await anonimo()('POST', '/cuentas/verificacion', { correo, codigo })).estado).toBe(400);
  });
});

describe('protección de las sesiones', () => {
  it('rechaza cambios que vienen de otro sitio aunque lleven la cookie', async () => {
    const p = await persona(app);
    const r = await p.pedir('PATCH', '/perfil', { biografia: 'x' }, { headers: { origin: 'https://sitio-malicioso.com' } });
    expect(r.estado).toBe(403);
  });
  it('pide sesión en las rutas privadas y rol en las de administración', async () => {
    expect((await pedirCon(app)('GET', '/videos')).estado).toBe(401);
    expect((await (await persona(app)).pedir('GET', '/admin/usuarios')).estado).toBe(403);
    expect((await (await persona(app, { materias: ['FING-02003'] })).pedir('GET', '/admin/resumen')).estado).toBe(403);
  });
  it('al suspender una cuenta se cierran sus sesiones', async () => {
    const [admin, p] = [await persona(app, { rol: 'administrador' }), await persona(app)];
    expect((await admin.pedir('PATCH', `/admin/usuarios/${p.id}`, { estado: 'suspendido' })).estado).toBe(204);
    expect((await p.pedir('GET', '/videos')).estado).toBe(401);
    expect((await admin.pedir('PATCH', `/admin/usuarios/${admin.id}`, { administrador: false })).estado).toBe(400);
  });
});

describe('verificación de tutores por materia', () => {
  const respuestasCorrectas = [1, 2, 0, 1, 1];

  it('exige nota mínima, recomendación e inducción antes de aprobar', async () => {
    const [admin, est] = [await persona(app, { rol: 'administrador' }), await persona(app, { nombre: 'Carla' })];
    const materia_id = await materia('FING-02003');
    const solicitud = { materia_id, nota: 18, profesor_nombre: 'Prof. Rojas', profesor_correo: 'rojas@ucab.edu.ve' };

    expect((await est.pedir('POST', '/ser-tutor/solicitudes', { ...solicitud, nota: 12 })).estado).toBe(400);
    expect((await est.pedir('POST', '/ser-tutor/solicitudes', { ...solicitud, profesor_correo: 'amigo@est.ucab.edu.ve' })).estado).toBe(400);
    const { datos, estado } = await est.pedir<{ id: string }>('POST', '/ser-tutor/solicitudes', solicitud);
    expect(estado).toBe(201);
    expect((await est.pedir('POST', '/ser-tutor/solicitudes', solicitud)).estado).toBe(409);

    const resolver = (decision: string, motivo = '') => admin.pedir<{ error: { mensaje: string } }>('POST', `/admin/solicitudes-tutor/${datos.id}/resolucion`, { decision, motivo });
    expect((await resolver('aprobada')).datos.error.mensaje).toBe('Falta la recomendación del profesor.');

    // El profesor responde desde el enlace del correo, sin cuenta.
    const enlace = cola.de('correo').findLast((c) => c.para === 'rojas@ucab.edu.ve')!.enlace!.url;
    const token = enlace.split('/').pop();
    const profesor = pedirCon(app);
    expect((await profesor<{ estudiante: string }>('GET', `/recomendaciones/${token}`)).datos.estudiante).toBe('Carla Prueba');
    expect((await profesor('POST', `/recomendaciones/${token}`, { decision: 'confirmada', comentario: 'Muy buena alumna' })).estado).toBe(204);
    expect((await profesor('POST', `/recomendaciones/${token}`, { decision: 'rechazada' })).estado).toBe(409);
    expect((await resolver('aprobada')).datos.error.mensaje).toBe('Falta que complete la inducción.');

    const mala = await est.pedir<{ aprobada: boolean }>('POST', '/ser-tutor/induccion', { respuestas: [0, 0, 1, 0, 0] });
    expect(mala.datos.aprobada).toBe(false);
    const buena = await est.pedir<{ aprobada: boolean; aciertos: number }>('POST', '/ser-tutor/induccion', { respuestas: respuestasCorrectas });
    expect(buena.datos).toMatchObject({ aprobada: true, aciertos: 5 });

    expect((await resolver('aprobada')).estado).toBe(204);
    const sesion = await est.pedir<{ usuario: { rol: string; materias_tutor: number[] } }>('GET', '/sesion');
    expect(sesion.datos.usuario).toMatchObject({ rol: 'tutor', materias_tutor: [materia_id] });
  });

  it('la verificación vale solo para esa materia, y se puede retirar', async () => {
    const [admin, tutor] = [await persona(app, { rol: 'administrador' }), await persona(app, { materias: ['FING-02003'] })];
    const tutoria = { modalidad: 'en_linea', titulo: 'Repaso', inicio: new Date(Date.now() + 86_400_000).toISOString(), minutos: 60, cupo: 4 };
    expect((await tutor.pedir('POST', '/tutorias', { ...tutoria, materia_id: await materia('FING-02001') })).estado).toBe(403);
    expect((await tutor.pedir('POST', '/tutorias', { ...tutoria, materia_id: await materia('FING-02003') })).estado).toBe(201);
    expect((await admin.pedir('DELETE', `/admin/usuarios/${tutor.id}/materias/${await materia('FING-02003')}`)).estado).toBe(204);
    expect((await tutor.pedir<{ usuario: { rol: string } }>('GET', '/sesion')).datos.usuario.rol).toBe('estudiante');
  });

  it('al rechazar hay que explicar el motivo, que le llega al estudiante', async () => {
    const [admin, est] = [await persona(app, { rol: 'administrador' }), await persona(app)];
    const { datos } = await est.pedir<{ id: string }>('POST', '/ser-tutor/solicitudes', {
      materia_id: await materia('FING-02009'), nota: 17, profesor_nombre: 'Prof. Gil', profesor_correo: 'gil@ucab.edu.ve',
    });
    const ruta = `/admin/solicitudes-tutor/${datos.id}/resolucion`;
    expect((await admin.pedir('POST', ruta, { decision: 'rechazada' })).estado).toBe(400);
    expect((await admin.pedir('POST', ruta, { decision: 'rechazada', motivo: 'La constancia no se lee' })).estado).toBe(204);
    const avisos = await est.pedir<{ notificaciones: { cuerpo: string }[] }>('GET', '/notificaciones');
    expect(avisos.datos.notificaciones[0]!.cuerpo).toBe('La constancia no se lee');
  });
});

it('el catálogo trae la malla de Informática de 2023, con sus 265 unidades de crédito', async () => {
  const { datos } = await pedirCon(app)<{ carreras: { id: number; plan: string }[]; plan: { semestre: number; unidades_credito: number }[] }>('GET', '/catalogo');
  expect(datos.carreras).toMatchObject([{ nombre: 'Ingeniería Informática', plan: 'Plan 2023' }]);
  expect(datos.plan.reduce((s, f) => s + f.unidades_credito, 0)).toBe(265);
  const porSemestre = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => datos.plan.filter((f) => f.semestre === n).reduce((s, f) => s + f.unidades_credito, 0));
  // Los totales impresos en la malla, más la pasantía (4) en 7.º y el trabajo de grado (21) en 8.º.
  expect(porSemestre).toEqual([25, 31, 33, 31, 31, 31, 30 + 4, 28 + 21]);
});

it('la administración corrige el plan de una carrera sin perder el contenido de sus materias', async () => {
  const admin = await persona(app, { rol: 'administrador' });
  // En una carrera aparte y sin ofrecer, para no cambiar la malla que usan las demás pruebas.
  const nueva = (await bd.fila<{ id: number }>(sql`INSERT INTO carreras (nombre, plan, activa) VALUES ('Ingeniería Civil', 'Plan 2024', false) RETURNING id`))!;
  const plan = `/admin/carreras/${nueva.id}/plan`;
  const calculo = await materia('FING-02003');
  // Usa una materia que ya existe en Informática y una nueva.
  expect((await admin.pedir('PUT', plan, { texto: '# 1\nCIV-1 | Dibujo | 4\n# 2\nFING-02003 | Cálculo Diferencial | 6 | CIV-1' })).datos).toEqual({ materias: 2 });
  expect(await materia('FING-02003')).toBe(calculo);
  const { texto } = (await admin.pedir<{ texto: string }>('GET', plan)).datos;
  expect(texto).toBe('# 1\nCIV-1 | Dibujo | 4\n\n# 2\nFING-02003 | Cálculo Diferencial | 6 | CIV-1');

  const mal = await admin.pedir<{ error: { mensaje: string } }>('PUT', plan, { texto: `${texto} FIS-9` });
  expect([mal.estado, mal.datos.error.mensaje]).toEqual([400, 'Cálculo Diferencial exige FIS-9, que no está en el plan.']);
  expect((await admin.pedir<{ texto: string }>('GET', plan)).datos.texto).toBe(texto); // un error no deja el plan a medias

  // Lo que no se ofrece no sale en el catálogo, pero la administración lo ve.
  expect((await admin.pedir<{ carreras: { id: number }[] }>('GET', '/catalogo')).datos.carreras.some((c) => c.id === nueva.id)).toBe(false);
  const { carreras } = (await admin.pedir<{ carreras: object[] }>('GET', '/admin/catalogo')).datos;
  expect(carreras).toContainEqual({ id: nueva.id, nombre: 'Ingeniería Civil', plan: 'Plan 2024', activa: false, materias: 2, personas: 0 });
});

it('guarda materias aprobadas y borra las conversaciones al retirar el permiso', async () => {
  const p = await persona(app);
  const id = await materia('FING-02002');
  expect((await p.pedir('PUT', '/perfil/materias-aprobadas', { materias: [id] })).estado).toBe(200);
  expect((await p.pedir<{ materias: unknown[] }>('GET', '/perfil/materias-aprobadas')).datos.materias).toEqual([id]);
  await p.pedir('PUT', '/perfil/consentimiento', { guardar: true });
  await bd.ejecutar(sql`INSERT INTO conversaciones (usuario_id, titulo) VALUES (${p.id}, 'x')`);
  await p.pedir('PUT', '/perfil/consentimiento', { guardar: false });
  expect(await bd.filas(sql`SELECT 1 AS si FROM conversaciones WHERE usuario_id = ${p.id}`)).toEqual([]);
});

it('si alguien se retira y lo pide, se borran su cuenta, lo que publicó y sus archivos, sin tocar a los demás', async () => {
  const [seVa, seQueda] = [await persona(app, { materias: ['FING-02003'] }), await persona(app)];
  // El guion bajo es un comodín de SQL: no debe confundir una dirección con otra parecida.
  await bd.ejecutar(sql`UPDATE usuarios SET correo = 'ana_ruiz@est.ucab.edu.ve' WHERE id = ${seVa.id}`);
  await bd.ejecutar(sql`UPDATE usuarios SET correo = 'ana.ruiz@est.ucab.edu.ve' WHERE id = ${seQueda.id}`);
  const [suyo, ajeno] = [await videoListo(seVa, { codigo: 'FING-02003', titulo: 'De quien se va' }), await videoListo(seQueda, { codigo: 'FING-02003', titulo: 'De quien se queda' })];
  const subida = await subir(seVa, 'video', Buffer.concat([Buffer.from('\0\0\0\x20ftypisom', 'latin1'), Buffer.alloc(100)]), 'a-medias.mp4');
  await almacen.guardar((await bd.fila<{ clave_original: string }>(sql`SELECT clave_original FROM videos WHERE id = ${suyo}`))!.clave_original, Buffer.from('x'), 'video/mp4');
  await seVa.pedir('POST', `/videos/${ajeno}/comentarios`, { texto: '¿Y si es negativo?' });
  const tutoria = { materia_id: await materia('FING-02003'), modalidad: 'presencial', titulo: 'Límites', inicio: new Date(Date.now() + 864e5).toISOString(), minutos: 60, cupo: 5, lugar: 'Aula 1' };
  expect((await seVa.pedir('POST', '/tutorias', tutoria)).estado).toBe(201);
  const archivos = almacen.objetos.size;

  expect(await borrarCuentas(sql`correo = 'ana_ruiz@est.ucab.edu.ve'`)).toBe(1);
  expect((await seVa.pedir('GET', '/perfil/materias-aprobadas')).estado).toBe(401);
  expect(await bd.filas(sql`SELECT 1 AS si FROM tutorias WHERE tutor_id = ${seVa.id} UNION ALL SELECT 1 FROM comentarios WHERE usuario_id = ${seVa.id} UNION ALL SELECT 1 FROM subidas WHERE id = ${subida}`)).toEqual([]);
  expect(almacen.objetos.size).toBe(archivos - 1);
  expect((await seQueda.pedir('GET', `/videos/${suyo}`)).estado).toBe(404);
  expect((await seQueda.pedir('GET', `/videos/${ajeno}`)).estado).toBe(200);
});
