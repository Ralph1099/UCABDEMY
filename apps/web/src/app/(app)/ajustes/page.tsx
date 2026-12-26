'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { mutate } from 'swr';
import { Confirmar } from '@/componentes/dialogo';
import { useAvisar } from '@/componentes/proveedores';
import { AreaTexto, Avatar, Boton, Campo, Casilla, clasesBoton, Encabezado, enlace, Espera, NotaDeError, Panel, Selector } from '@/componentes/ui';
import { ErrorApi, pedir, useDatos } from '@/lib/api';
import { useCatalogo } from '@/lib/catalogo';
import { useEnvio, valoresDe } from '@/lib/envio';
import { fotoCuadrada } from '@/lib/imagen';
import { esAdmin, esTutor, useUsuario } from '@/lib/sesion';
import { plural } from '@/lib/textos';

export default function Ajustes() {
  const usuario = useUsuario();
  const catalogo = useCatalogo();
  const perfil = useDatos<{ biografia: string }>(`/usuarios/${usuario.id}`);
  const aprobadas = useDatos<{ materias: number[] }>('/perfil/materias-aprobadas', { revalidateOnFocus: false });
  const listo = !!perfil.data && !!aprobadas.data && catalogo.listo;

  // Los enlaces a #materias llegan antes que los datos: se baja a la sección cuando ya está completa.
  useEffect(() => {
    if (listo && location.hash) document.querySelector(location.hash)?.scrollIntoView();
  }, [listo]);

  if (!perfil.data || !aprobadas.data || !catalogo.listo) return <Espera error={perfil.error ?? aprobadas.error} />;
  return (
    <div className="max-w-3xl">
      <Encabezado titulo="Ajustes de la cuenta">
        {usuario.correo}
        {!esAdmin(usuario) && (
          <>
            {'. '}
            <Link href="/ser-tutor" className={enlace}>
              {esTutor(usuario) ? 'Pedir otra materia como tutor' : 'Quiero ser tutor'}
            </Link>
          </>
        )}
      </Encabezado>
      <div className="space-y-6">
        <Foto />
        <Datos biografia={perfil.data.biografia} />
        <Aprobadas iniciales={aprobadas.data.materias} />
        <Conversaciones />
        <Contrasena />
      </div>
    </div>
  );
}

function Foto() {
  const usuario = useUsuario();
  const { enviando, error, enviar } = useEnvio();
  const actualizar = async () => {
    // Reemplaza la copia que guardó el navegador; al recargar, la foto nueva aparece en toda la plataforma.
    await fetch(`/api/usuarios/${usuario.id}/foto`, { cache: 'reload' });
    location.reload();
  };
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-5">
        <Avatar persona={usuario} tamano="size-20 text-2xl" />
        <div>
          <h2 className="text-xl">Foto</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            <label className={`${clasesBoton('secundario', 'chico')} has-focus-visible:outline-3 has-focus-visible:outline-azul`}>
              {enviando ? 'Guardando…' : usuario.tiene_foto ? 'Cambiar foto' : 'Subir una foto'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={enviando}
                onChange={(e) => {
                  const archivo = e.target.files?.[0];
                  e.target.value = '';
                  if (!archivo) return;
                  enviar(async () => {
                    const foto = await fotoCuadrada(archivo);
                    if (!foto) throw new ErrorApi(0, 'imagen', 'No se pudo leer esa imagen. Prueba con una foto en PNG o JPG.');
                    await pedir('PUT', '/perfil/foto', foto);
                    await actualizar();
                  });
                }}
              />
            </label>
            {usuario.tiene_foto && (
              <Boton variante="suave" tamano="chico" disabled={enviando} onClick={() => enviar(async () => (await pedir('DELETE', '/perfil/foto'), await actualizar()))}>
                Quitar
              </Boton>
            )}
          </div>
        </div>
      </div>
      <NotaDeError error={error} className="mt-3" />
    </Panel>
  );
}

function Datos({ biografia }: { biografia: string }) {
  const usuario = useUsuario();
  const { semestres } = useCatalogo();
  const avisar = useAvisar();
  const { enviando, error, enviar, campo } = useEnvio();
  const ultimo = semestres(usuario.carrera_id).at(-1)?.[0] ?? 8;
  return (
    <Panel titulo="Tus datos">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          const v = valoresDe(e);
          enviar(async () => {
            await pedir('PATCH', '/perfil', { nombre: v.nombre, apellido: v.apellido, biografia: v.biografia, semestre: v.semestre ? Number(v.semestre) : null });
            await Promise.all([mutate('/sesion'), mutate(`/usuarios/${usuario.id}`), mutate((k) => typeof k === 'string' && k.startsWith('/planificacion'))]);
            avisar('Datos guardados');
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Nombre" name="nombre" defaultValue={usuario.nombre} autoComplete="given-name" required minLength={2} maxLength={60} error={campo('nombre')} />
          <Campo etiqueta="Apellido" name="apellido" defaultValue={usuario.apellido} autoComplete="family-name" required minLength={2} maxLength={60} error={campo('apellido')} />
          <Selector etiqueta="Semestre que cursas" name="semestre" defaultValue={usuario.semestre ?? ''} key={`${ultimo}-${usuario.semestre}`} error={campo('semestre')}>
            <option value="">Sin indicar</option>
            {Array.from({ length: ultimo }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </Selector>
        </div>
        <AreaTexto etiqueta="Sobre ti" name="biografia" defaultValue={biografia} rows={3} maxLength={600} ayuda="Aparece en tu perfil público, junto a los videos y tutorías que publiques." error={campo('biografia')} />
        <NotaDeError error={error} />
        <Boton type="submit" cargando={enviando}>
          Guardar datos
        </Boton>
      </form>
    </Panel>
  );
}

function Aprobadas({ iniciales }: { iniciales: number[] }) {
  const usuario = useUsuario();
  const { semestres } = useCatalogo();
  const avisar = useAvisar();
  const [marcadas, setMarcadas] = useState(iniciales);
  const { enviando, error, enviar } = useEnvio();
  const grupos = semestres(usuario.carrera_id);
  const cambiar = (ids: number[], marcar: boolean) => setMarcadas((m) => (marcar ? [...new Set([...m, ...ids])] : m.filter((x) => !ids.includes(x))));
  return (
    <div id="materias">
      <Panel titulo="Materias que ya aprobaste">
        <p className="text-gris">Con esto, la planificación sabe qué prelaciones te faltan y, cuando apruebas todas las de tu semestre, pasas solo al siguiente. Si quitas alguna de un semestre completo, vuelves a él. Las registras tú: la plataforma no está conectada con Control de Estudios.</p>
        {grupos.length > 0 && (
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              enviar(async () => {
                const { semestre } = await pedir<{ semestre: number | null }>('PUT', '/perfil/materias-aprobadas', { materias: marcadas });
                await mutate((k) => k === '/perfil/materias-aprobadas' || (typeof k === 'string' && k.startsWith('/planificacion')));
                await mutate('/sesion');
                avisar(semestre && semestre !== usuario.semestre ? `Materias guardadas. Ahora cursas el semestre ${semestre}` : 'Materias guardadas');
              });
            }}
          >
            <div className="divide-y divide-linea border-y border-linea">
              {grupos.map(([s, ms]) => {
                const ids = ms.map((m) => m.id);
                const listas = ids.filter((id) => marcadas.includes(id)).length;
                return (
                  <details key={s} open={s < (usuario.semestre ?? 1) && listas < ids.length}>
                    <summary className="py-2.5 font-medium">
                      Semestre {s}
                      <span className="ml-2 font-normal text-gris">{listas === ids.length ? 'completo' : listas > 0 ? `${listas} de ${ids.length}` : ''}</span>
                    </summary>
                    <div className="pb-4">
                      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                        {ms.map((m) => (
                          <Casilla key={m.id} checked={marcadas.includes(m.id)} onChange={(e) => cambiar([m.id], e.target.checked)}>
                            {m.nombre}
                          </Casilla>
                        ))}
                      </div>
                      <button type="button" onClick={() => cambiar(ids, listas < ids.length)} className={`${enlace} mt-2.5`}>
                        {listas < ids.length ? 'Marcar todo el semestre' : 'Quitar todo el semestre'}
                      </button>
                    </div>
                  </details>
                );
              })}
            </div>
            <NotaDeError error={error} className="mt-4" />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Boton type="submit" cargando={enviando}>
                Guardar materias
              </Boton>
              <span className="text-gris">{plural(marcadas.length, 'materia marcada', 'materias marcadas')}</span>
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}

function Conversaciones() {
  const guarda = useUsuario().guarda_conversaciones === true;
  const avisar = useAvisar();
  const [confirmar, setConfirmar] = useState(false);
  const { enviando, error, enviar } = useEnvio();
  const decidir = async (guardar: boolean) => {
    await pedir('PUT', '/perfil/consentimiento', { guardar });
    await mutate((k) => k === '/sesion' || (typeof k === 'string' && k.startsWith('/asistente')));
    avisar(guardar ? 'Desde ahora se guardan tus conversaciones' : 'Conversaciones borradas');
  };
  return (
    <Panel titulo="Conversaciones con el asistente">
      <p className="text-gris">
        {guarda
          ? 'Se guardan para que puedas volver a leerlas. Los tutores de cada materia pueden leer las preguntas y las respuestas, sin tu nombre, para revisar si el asistente responde bien.'
          : 'No se guardan: se pierden al cerrar la página. Si autorizas que se guarden, puedes volver a leerlas después y los tutores de cada materia pueden leer las preguntas y las respuestas, sin tu nombre, para revisar si el asistente responde bien.'}
      </p>
      <NotaDeError error={error} className="mt-3" />
      <Boton variante="secundario" className="mt-3" cargando={enviando} onClick={() => (guarda ? setConfirmar(true) : enviar(() => decidir(true)))}>
        {guarda ? 'Dejar de guardarlas' : 'Guardar mis conversaciones'}
      </Boton>
      {confirmar && (
        <Confirmar titulo="Dejar de guardar conversaciones" accion="Borrarlas y no guardar más" peligro alCerrar={() => setConfirmar(false)} alConfirmar={() => decidir(false)}>
          <p>También se borran las que tienes guardadas. No se pueden recuperar.</p>
        </Confirmar>
      )}
    </Panel>
  );
}

function Contrasena() {
  const avisar = useAvisar();
  const { enviando, error, enviar, campo } = useEnvio();
  const { correo } = useUsuario();
  return (
    <Panel titulo="Contraseña">
      <form
        className="max-w-sm space-y-4"
        onSubmit={(e) => {
          const formulario = e.currentTarget;
          const v = valoresDe(e);
          enviar(async () => {
            await pedir('PUT', '/perfil/clave', { actual: v.actual, nueva: v.nueva });
            formulario.reset();
            avisar('Contraseña cambiada');
          });
        }}
      >
        {/* Para que el administrador de contraseñas sepa de qué cuenta se trata. */}
        <input type="text" name="correo" autoComplete="username" value={correo} readOnly hidden />
        <Campo etiqueta="Contraseña actual" name="actual" type="password" autoComplete="current-password" required error={campo('actual')} />
        <Campo etiqueta="Contraseña nueva" name="nueva" type="password" autoComplete="new-password" required minLength={8} ayuda="Al menos 8 caracteres. Se cierran tus sesiones en los demás dispositivos." error={campo('nueva')} />
        <NotaDeError error={error} />
        <Boton type="submit" cargando={enviando}>
          Cambiar contraseña
        </Boton>
      </form>
    </Panel>
  );
}
