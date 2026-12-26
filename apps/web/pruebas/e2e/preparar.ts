import type { FullConfig } from '@playwright/test';

/** Comprueba, antes de empezar, que el sistema responde y que tiene los datos de demostración. */
export default async function preparar(config: FullConfig) {
  const base = config.projects[0]!.use.baseURL!;
  const r = await fetch(`${base}/api/sesion`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ correo: 'admin@demo.test', clave: 'demo-2026' }) });
  if (r.status === 401) throw new Error('Faltan los datos de demostración. Cárgalos con: npm run bd:demo');
  if (!r.ok) throw new Error(`La API respondió ${r.status}: ${await r.text()}`);
  const { videos } = (await (await fetch(`${base}/api/videos`, { headers: { cookie: r.headers.get('set-cookie')!.split(';')[0]! } })).json()) as { videos: { transcripcion: string }[] };
  if (videos.filter((v) => v.transcripcion === 'lista').length < 8) throw new Error('El trabajador todavía está preparando los videos de demostración. Espera unos minutos y repite.');
}
