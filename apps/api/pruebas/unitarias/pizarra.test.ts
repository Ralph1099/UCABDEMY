import { expect, it } from 'vitest';
import { type Elemento, Pizarra } from '../../src/modulos/tutorias-en-linea/pizarra.js';

const e = (id: string, version: number, versionNonce: number, mas: Partial<Elemento> = {}): Elemento => ({ id, type: 'freedraw', version, versionNonce, index: id, ...mas });

it('gana el cambio más nuevo, y con igual versión el número menor', () => {
  const p = new Pizarra([e('a', 2, 50)]);
  expect(p.aplicar([e('a', 1, 1)])).toEqual([]);
  expect(p.aplicar([e('a', 2, 60)])).toEqual([]);
  expect(p.aplicar([e('a', 2, 40, { x: 1 })])).toHaveLength(1);
  expect(p.aplicar([e('a', 3, 99, { x: 2 })])).toHaveLength(1);
  expect(p.todos()[0]).toMatchObject({ version: 3, x: 2 });
});

it('llega al mismo resultado sin importar el orden de los mensajes', () => {
  const cambios = Array.from({ length: 200 }, (_, i) => e(`e${i % 12}`, 1 + ((i * 7) % 9), (i * 7919) % 1000, { autor: i }));
  const directo = new Pizarra(cambios).todos();
  for (let intento = 0; intento < 20; intento++) {
    const mezclados = [...cambios].sort(() => Math.random() - 0.5);
    const p = new Pizarra();
    for (let i = 0; i < mezclados.length; i += 7) p.aplicar(mezclados.slice(i, i + 7));
    expect(p.todos().map((x) => [x.id, x.version, x.versionNonce])).toEqual(directo.map((x) => [x.id, x.version, x.versionNonce]));
  }
});

it('recuerda lo borrado para que un navegador atrasado no lo reviva', () => {
  const p = new Pizarra([e('a', 5, 1)]);
  p.aplicar([e('a', 6, 1, { isDeleted: true })]);
  expect(p.aplicar([e('a', 5, 1)])).toEqual([]);
  expect(p.visibles()).toEqual([]);
  expect(p.todos()).toHaveLength(1);
});

it('ignora datos dañados y elementos que incrustan páginas', () => {
  const p = new Pizarra();
  expect(p.aplicar('nada')).toEqual([]);
  expect(p.aplicar([null, 3, { id: 'x' }, e('i', 1, 1, { type: 'iframe' }), e('m', 1, 1, { type: 'embeddable' })])).toEqual([]);
});
