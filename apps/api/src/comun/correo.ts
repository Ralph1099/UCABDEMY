import nodemailer from 'nodemailer';
import { config } from '../config.js';
import type { Trabajos } from './cola.js';

const transporte = nodemailer.createTransport({
  host: config.CORREO_SERVIDOR,
  port: config.CORREO_PUERTO,
  secure: config.CORREO_PUERTO === 465,
  ...(config.CORREO_USUARIO ? { auth: { user: config.CORREO_USUARIO, pass: config.CORREO_CLAVE ?? '' } } : {}),
});

const escapar = (texto: string) =>
  texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function plantilla({ asunto, parrafos, enlace }: Trabajos['correo']): string {
  const cuerpo = parrafos.map((p) => `<p style="margin:0 0 14px">${escapar(p)}</p>`).join('');
  const boton = enlace
    ? `<p style="margin:22px 0"><a href="${escapar(enlace.url)}" style="background:#0b5d3b;color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none;font-weight:600">${escapar(enlace.texto)}</a></p>
       <p style="font-size:13px;color:#5b6b63">Si el botón no funciona, copia esta dirección:<br>${escapar(enlace.url)}</p>`
    : '';
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f3f5f2;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#16241d">
  <div style="max-width:560px;margin:0 auto;padding:28px 16px">
    <div style="height:3px;background:#f2b91d"></div><div style="height:3px;background:#2f9fd0"></div><div style="height:3px;background:#0b5d3b"></div>
    <div style="background:#fff;padding:26px 28px;font-size:16px;line-height:1.5">
      <p style="margin:0 0 18px;font-weight:700;letter-spacing:.04em;color:#0b5d3b">UCABDEMY</p>
      <h1 style="font-size:20px;margin:0 0 16px">${escapar(asunto)}</h1>${cuerpo}${boton}
    </div>
  </div></body></html>`;
}

export async function enviarCorreo(datos: Trabajos['correo']) {
  await transporte.sendMail({
    from: config.CORREO_REMITENTE,
    to: datos.para,
    subject: datos.asunto,
    text: [...datos.parrafos, ...(datos.enlace ? [`${datos.enlace.texto}: ${datos.enlace.url}`] : [])].join('\n\n'),
    html: plantilla(datos),
  });
}
