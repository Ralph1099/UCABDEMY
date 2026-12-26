import { createHmac } from 'node:crypto';
import { config } from '../../config.js';

export interface ServidorHielo {
  urls: string[];
  username?: string;
  credential?: string;
}

const HORAS = 6;

/**
 * Servidores que ayudan a conectar los navegadores entre sí. La clave de TURN es temporal:
 * coturn la valida con el secreto compartido, así nadie puede usar el servidor por fuera.
 */
export function servidoresDeHielo(usuarioId: string, ahora = Date.now()): ServidorHielo[] {
  const servidores: ServidorHielo[] = [];
  if (config.STUN_URLS.length) servidores.push({ urls: config.STUN_URLS });
  if (config.TURN_URLS.length) {
    const username = `${Math.floor(ahora / 1000) + HORAS * 3600}:${usuarioId}`;
    const credential = createHmac('sha1', config.TURN_SECRETO).update(username).digest('base64');
    servidores.push({ urls: config.TURN_URLS, username, credential });
  }
  return servidores;
}
