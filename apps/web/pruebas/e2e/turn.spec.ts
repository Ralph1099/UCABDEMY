import { expect, type Page, test } from '@playwright/test';
import { crearCuenta, crearTutor, publicarTutoria } from './apoyo';

const MATERIA = 'Álgebra y Trigonometría';

/** Obliga a la videollamada a pasar por el servidor TURN, como en una red que bloquea la conexión directa. */
const soloTurn = () => {
  const Original = window.RTCPeerConnection;
  const conexiones: RTCPeerConnection[] = [];
  (window as unknown as { conexiones: RTCPeerConnection[] }).conexiones = conexiones;
  window.RTCPeerConnection = class extends Original {
    constructor(opciones?: RTCConfiguration) {
      super({ ...opciones, iceTransportPolicy: 'relay' });
      conexiones.push(this);
    }
  };
};

/** Tipo de camino que usa la llamada y cuántos cuadros de video ha recibido. */
const llamada = (p: Page) =>
  p.evaluate(async () => {
    const pc = (window as unknown as { conexiones: RTCPeerConnection[] }).conexiones.find((c) => c.connectionState === 'connected');
    if (!pc) return null;
    const datos = [...(await pc.getStats()).values()];
    const par = datos.find((d) => d.type === 'candidate-pair' && d.nominated && d.state === 'succeeded');
    return {
      camino: datos.find((d) => d.id === par?.localCandidateId)?.candidateType,
      cuadros: datos.find((d) => d.type === 'inbound-rtp' && d.kind === 'video')?.framesDecoded ?? 0,
    };
  });

test('la videollamada funciona aunque la red solo deje pasar por el servidor TURN', async ({ browser }) => {
  test.skip(!process.env.CON_TURN, 'Necesita TURN_IP_EXTERNA con la IP de la red. Se activa con CON_TURN=1.');
  test.setTimeout(120_000);
  const [tutor, estudiante] = await Promise.all([crearTutor(browser, 'Teresa', MATERIA), crearCuenta(browser, 'Elías')]);
  const id = await publicarTutoria(tutor, MATERIA, { titulo: 'Repaso con mala conexión', modalidad: 'en_linea' });
  await estudiante.api('POST', `/tutorias/${id}/inscripcion`);
  for (const { page } of [tutor, estudiante]) {
    await page.addInitScript(soloTurn);
    await page.goto(`/sala/${id}`);
    await page.getByRole('button', { name: 'Cámara apagada' }).click();
    await page.getByRole('button', { name: 'Entrar a la sala' }).click();
  }
  for (const { page } of [tutor, estudiante]) {
    await expect.poll(async () => (await llamada(page))?.cuadros ?? 0, { timeout: 40_000 }).toBeGreaterThan(20);
    expect((await llamada(page))?.camino).toBe('relay');
  }
});
