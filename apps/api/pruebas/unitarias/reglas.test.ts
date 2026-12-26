import { describe, expect, it } from 'vitest';
import { esImagen, esPdf, esVideo } from '../../src/comun/archivos.js';
import { Sql, sql, todas } from '../../src/comun/bd.js';
import { aCsv } from '../../src/comun/csv.js';
import { minutosYSegundos } from '../../src/comun/fechas.js';
import { leerAnalisis } from '../../src/comun/medios.js';
import { cifrarClave, compararClave } from '../../src/comun/secretos.js';
import { origenPermitido } from '../../src/comun/sesion.js';
import { puntajeSus } from '../../src/modulos/administracion/sus.js';
import { escribirPlan, leerPlan } from '../../src/modulos/catalogo/servicio.js';
import { nombrar, periodoActual, proximosPeriodos } from '../../src/modulos/planificacion/periodos.js';
import { codigoActual, codigoValido } from '../../src/modulos/tutorias-presenciales/codigo.js';
import { ajustarMedidas, argumentosDeConversion } from '../../src/modulos/videos/proceso.js';
import { depurar, puntoDeCorte, tieneVoz } from '../../src/modulos/videos/transcripcion.js';
import { CARRERAS } from '../../semillas/planes.js';

describe('código de asistencia', () => {
  const ahora = Date.UTC(2027, 2, 10, 15, 0, 5);
  it('vale el actual y los dos anteriores, y después vence', () => {
    const { codigo, segundos } = codigoActual('secreto', ahora);
    expect(codigo).toMatch(/^\d{6}$/);
    expect(segundos).toBe(55);
    expect(codigoValido('secreto', codigo, ahora + 120_000)).toBe(true);
    expect(codigoValido('secreto', codigo, ahora + 180_000)).toBe(false);
  });
  it('cambia cada minuto y es distinto en cada tutoría', () => {
    const { codigo } = codigoActual('secreto', ahora);
    expect(codigoActual('secreto', ahora + 60_000).codigo).not.toBe(codigo);
    expect(codigoValido('otro', codigo, ahora)).toBe(false);
  });
});

describe('escala SUS', () => {
  it('da 100 a la mejor evaluación, 0 a la peor y 50 a la neutra', () => {
    expect(puntajeSus([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100);
    expect(puntajeSus([1, 5, 1, 5, 1, 5, 1, 5, 1, 5])).toBe(0);
    expect(puntajeSus(Array(10).fill(3))).toBe(50);
    expect(puntajeSus([4, 2, 4, 1, 4, 2, 5, 2, 4, 3])).toBe(77.5);
  });
  it('rechaza respuestas incompletas o fuera de la escala', () => {
    expect(() => puntajeSus([1, 2, 3])).toThrow();
    expect(() => puntajeSus(Array(10).fill(6))).toThrow();
  });
});

describe('períodos académicos', () => {
  it('propone el siguiente según la fecha', () => {
    expect(proximosPeriodos(new Date(2026, 11, 24))[0]).toEqual({ id: '2027-1', nombre: 'marzo-julio 2027' });
    expect(proximosPeriodos(new Date(2027, 4, 2))[0]!.id).toBe('2027-2');
    expect(proximosPeriodos(new Date(2027, 1, 2))[0]!.id).toBe('2027-1');
    expect([new Date(2026, 11, 24), new Date(2027, 1, 2), new Date(2027, 4, 2), new Date(2027, 7, 15)].map((d) => periodoActual(d)?.id)).toEqual(['2026-2', '2026-2', '2027-1', undefined]);
    expect(nombrar('2027-2').nombre).toBe('octubre 2027-febrero 2028');
  });
});

describe('plan de estudios como texto', () => {
  it('lee semestre, unidades de crédito y requisitos', () => {
    expect(leerPlan('# 3\r\n\r\nMAT-3 | Cálculo III | 5 | MAT-2 ~FIS-1 56UC')).toEqual([
      { semestre: 3, codigo: 'MAT-3', nombre: 'Cálculo III', unidades_credito: 5, prelaciones: ['MAT-2'], correquisitos: ['FIS-1'], uc_requeridas: 56 },
    ]);
  });
  it('lo que escribe se vuelve a leer igual, con los planes de verdad', () => {
    for (const { filas } of CARRERAS) expect(leerPlan(escribirPlan(filas))).toEqual(filas);
  });
  it('dice en qué línea está el error', () => {
    expect(() => leerPlan('MAT-1 | Cálculo | 5')).toThrow('Línea 1: antes de la primera materia indica el semestre');
    expect(() => leerPlan('# 1\nMAT-1 | Cálculo | cinco')).toThrow('Línea 2: las unidades de crédito');
    expect(() => leerPlan('# 1\nMAT-1 | Cálculo | 5\n\nMAT-2')).toThrow('Línea 4: falta el nombre');
    expect(() => leerPlan('# 13')).toThrow('Línea 1');
  });
});

describe('contraseñas', () => {
  it('se guardan con sal y se comparan bien', async () => {
    const [a, b] = await Promise.all([cifrarClave('mi clave segura'), cifrarClave('mi clave segura')]);
    expect(a).not.toBe(b);
    expect(await compararClave('mi clave segura', a)).toBe(true);
    expect(await compararClave('mi clave segurA', a)).toBe(false);
    expect(await compararClave('x', 'dato dañado')).toBe(false);
  });
});

describe('consultas SQL', () => {
  it('separa los valores del texto y admite consultas anidadas', () => {
    const c = sql`SELECT * FROM t WHERE ${todas([sql`a = ${1}`, sql`b = ${"x'; DROP TABLE t"}`])} LIMIT ${5}`;
    expect(c).toBeInstanceOf(Sql);
    expect(c.texto).toBe('SELECT * FROM t WHERE a = $1 AND b = $2 LIMIT $3');
    expect(c.valores).toEqual([1, "x'; DROP TABLE t", 5]);
    expect(sql`SELECT 1 WHERE ${todas([])}`.texto).toBe('SELECT 1 WHERE TRUE');
  });
});

describe('archivos', () => {
  it('reconoce el tipo por su contenido, no por el nombre', () => {
    expect(esPdf(Buffer.from('%PDF-1.7 ...'))).toBe(true);
    expect(esPdf(Buffer.from('<html>no soy un pdf</html>'))).toBe(false);
    expect(esVideo(Buffer.from('\0\0\0\x20ftypisom0000', 'latin1'))).toBe(true);
    expect(esVideo(Buffer.from('MZ esto es un programa'))).toBe(false);
    expect(esImagen(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/png');
    expect(esImagen(Buffer.from('<svg onload="alert(1)">'))).toBeNull();
  });
  it('escribe un CSV que Excel no ejecuta como fórmula', () => {
    const csv = aCsv([{ a: '=HYPERLINK("http://x")', b: 'uno;dos', c: 4.5 }], { a: 'A', b: 'B', c: 'C' });
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")";"uno;dos";4,5`);
  });
});

describe('video', () => {
  const salida = `Input #0, mov,mp4, from 'x.mp4':
  Duration: 00:12:05.50, start: 0.000000, bitrate: 900 kb/s
  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(progressive), 1920x1080, 800 kb/s, 30 fps
  Stream #0:1[0x2](und): Audio: aac (LC), 44100 Hz, stereo`;
  it('lee la duración, el tamaño y las pistas', () => {
    expect(leerAnalisis(salida)).toEqual({ duracion: 725.5, ancho: 1920, alto: 1080, tieneVideo: true, tieneAudio: true });
    expect(leerAnalisis(`${salida}\n      displaymatrix: rotation of -90.00 degrees`)).toMatchObject({ ancho: 1080, alto: 1920 });
    expect(leerAnalisis('Duration: N/A\n Stream #0:0: Audio: opus')).toMatchObject({ duracion: null, tieneVideo: false, tieneAudio: true });
  });
  it('reduce sin ampliar y con medidas pares', () => {
    expect(ajustarMedidas(1920, 1080, 720)).toBe('1280:720');
    expect(ajustarMedidas(1080, 1920, 360)).toBe('360:640');
    expect(ajustarMedidas(641, 241, 360)).toBe('642:242');
  });
  it('solo genera 720p si el original lo justifica, y audio si lo tiene', () => {
    const base = { duracion: 10, tieneVideo: true };
    const calidades = (a: number, h: number, audio: boolean) => argumentosDeConversion('e', 'c', { ...base, ancho: a, alto: h, tieneAudio: audio }).salidas.map((s) => s.calidad);
    expect(calidades(1920, 1080, true)).toEqual(['360p', '720p', 'audio']);
    expect(calidades(640, 360, false)).toEqual(['360p']);
  });
  it('escribe el minuto como lo muestra el reproductor', () => {
    expect([0, 65, 3725].map(minutosYSegundos)).toEqual(['0:00', '1:05', '1:02:05']);
  });
});

describe('transcripción', () => {
  it('quita frases que Whisper inventa y repeticiones en bucle', () => {
    const s = (texto: string, i = 0) => ({ inicio: i, fin: i + 1, texto });
    const limpio = depurar([s(' La derivada '), s('Subtítulos realizados por la comunidad de Amara.org'), s('...'), s('x', 3), s('x', 4), s('x', 5), s('x', 6)]);
    expect(limpio.map((x) => x.texto)).toEqual(['La derivada', 'x', 'x']);
  });
  it('corta en el punto más silencioso y omite el silencio', () => {
    const audio = new Float32Array(29 * 16_000).map((_, i) => Math.sin(i / 10) * 0.3);
    audio.fill(0, 24 * 16_000, 24.6 * 16_000);
    expect(puntoDeCorte(audio) / 16_000).toBeCloseTo(24.3, 0);
    expect(tieneVoz(audio)).toBe(true);
    expect(tieneVoz(new Float32Array(16_000))).toBe(false);
  });
});

it('acepta solo peticiones de la propia aplicación o de la red local en desarrollo', () => {
  expect(origenPermitido('http://localhost:3100')).toBe(true);
  expect(origenPermitido('http://192.168.1.20:3100')).toBe(true);
  expect(origenPermitido('https://otro-sitio.com')).toBe(false);
  expect(origenPermitido('https://10.0.0.1.malo.com')).toBe(false);
});
