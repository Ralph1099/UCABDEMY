import { type JobWithMetadata, PgBoss, type Queue } from 'pg-boss';
import { config } from '../config.js';

/** Trabajos que se ejecutan en segundo plano y los datos que recibe cada uno. */
export interface Trabajos {
  correo: { para: string; asunto: string; parrafos: string[]; enlace?: { texto: string; url: string } };
  'convertir-video': { videoId: string };
  'transcribir-video': { videoId: string };
  'indexar-video': { videoId: string };
  'indexar-material': { materialId: string };
  'preparar-grabacion': { grabacionId: string };
  'evaluar-asistente': { rondaId: number };
  mantenimiento: Record<string, never>;
}

export type NombreTrabajo = keyof Trabajos;

const HORA = 3600;

/**
 * Los trabajos largos dan señales de vida mientras avanzan. Si se va la luz a la mitad, al volver se nota que dejaron
 * de darlas y empiezan de nuevo en un par de minutos, sin esperar a que venza el plazo.
 */
const LARGO = { expireInSeconds: 12 * HORA, heartbeatSeconds: 60, retryLimit: 4, retryDelay: 15 };

const COLAS: Record<NombreTrabajo, Omit<Queue, 'name'>> = {
  // Llevan códigos y datos personales: una hora después de salir ya no quedan en la base de datos.
  correo: { expireInSeconds: 60, retryLimit: 5, retryDelay: 30, deleteAfterSeconds: HORA },
  'convertir-video': LARGO,
  'transcribir-video': LARGO,
  'indexar-video': LARGO,
  'indexar-material': LARGO,
  'preparar-grabacion': LARGO,
  // Las esperas crecen de medio minuto a unos cinco, por si falla la conexión con el modelo.
  'evaluar-asistente': { ...LARGO, retryDelay: 30, retryBackoff: true },
  // «short» deja un solo aviso en espera: si el trabajador estuvo apagado, no se acumula uno por minuto.
  mantenimiento: { policy: 'short', expireInSeconds: 120, retryLimit: 0, retryDelay: 0 },
};

export interface Cola {
  encolar<N extends NombreTrabajo>(nombre: N, datos: Trabajos[N]): Promise<void>;
}

/**
 * Cola de trabajos sobre la misma base PostgreSQL, así no hace falta otro servidor (como Redis).
 * La API encola y envía los correos. Todo lo demás lo atiende el proceso trabajador.
 */
export class ColaPostgres implements Cola {
  private readonly boss = new PgBoss({ connectionString: config.DATABASE_URL, max: 4 });

  async iniciar() {
    this.boss.on('error', (error) => console.error('Error en la cola de trabajos:', error));
    await this.boss.start();
    for (const [nombre, opciones] of Object.entries(COLAS)) {
      await this.boss.createQueue(nombre, opciones);
      // Crear una cola que ya existe no cambia sus opciones, y una versión nueva del sistema puede traer otras.
      const { policy, ...ajustables } = opciones;
      await this.boss.updateQueue(nombre, ajustables);
    }
  }

  async encolar<N extends NombreTrabajo>(nombre: N, datos: Trabajos[N]) {
    await this.boss.send(nombre, datos);
  }

  /**
   * Si la tarea falla, se anota en la consola y se repite. También se repite si se interrumpe. Cuando se acaban los
   * intentos se llama a `alRendirse`, que deja una explicación para quien espera el resultado.
   */
  async atender<N extends NombreTrabajo>(nombre: N, tarea: (datos: Trabajos[N]) => Promise<void>, alRendirse?: (datos: Trabajos[N]) => Promise<void>) {
    const opciones = { batchSize: 1, pollingIntervalSeconds: 1, includeMetadata: true } as const;
    await this.boss.work(nombre, opciones, async (trabajos: JobWithMetadata<Trabajos[N]>[]) => {
      for (const { data, retryCount, retryLimit } of trabajos) {
        try {
          await (alRendirse && retryCount >= retryLimit ? alRendirse(data) : tarea(data));
        } catch (error) {
          // Los correos llevan códigos: de ellos solo se anota el error.
          console.error(`Falló «${nombre}», intento ${retryCount + 1} de ${retryLimit + 1}:`, nombre === 'correo' ? '' : data, error);
          throw error;
        }
      }
    });
  }

  async programar(nombre: NombreTrabajo, cron: string) {
    await this.boss.schedule(nombre, cron, {});
  }

  async detener() {
    await this.boss.stop({ graceful: true, timeout: 5000 });
  }
}
