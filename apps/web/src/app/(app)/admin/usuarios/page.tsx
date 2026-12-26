'use client';
import clsx from 'clsx';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Dialogo } from '@/componentes/dialogo';
import { useAvisar } from '@/componentes/proveedores';
import { Tabla } from '@/componentes/tabla';
import { Avatar, Boton, Correo, enlace, Espera, Etiqueta, NotaDeError, Selector, Vacio } from '@/componentes/ui';
import { consulta, pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';
import { fecha, hace } from '@/lib/fechas';
import { useUsuario } from '@/lib/sesion';
import { nombreCompleto, plural, ROLES } from '@/lib/textos';
import type { Persona, Rol } from '@/lib/tipos';

interface Cuenta extends Persona {
  correo: string;
  rol: Rol;
  estado: 'pendiente' | 'activo' | 'suspendido';
  semestre: number | null;
  creado_en: string;
  ultimo_acceso_en: string | null;
  carrera: string | null;
  materias: { id: number; nombre: string }[];
}
const ESTADOS = { pendiente: ['amarillo', 'Sin confirmar el correo'], activo: ['verde', 'Activa'], suspendido: ['rojo', 'Suspendida'] } as const;

export default function Usuarios() {
  const usuario = useUsuario();
  const [texto, setTexto] = useState('');
  const [f, setF] = useState({ buscar: '', rol: '', estado: '', pagina: 1 });
  const [abierta, setAbierta] = useState<string | null>(null);
  // Busca cuando se deja de escribir, no con cada letra.
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.buscar === texto.trim() ? x : { ...x, buscar: texto.trim(), pagina: 1 })), 300);
    return () => clearTimeout(t);
  }, [texto]);
  const { data, error, isValidating, mutate } = useDatos<{ total: number; por_pagina: number; usuarios: Cuenta[] }>(`/admin/usuarios${consulta(f)}`, { keepPreviousData: true });
  const cuenta = data?.usuarios.find((u) => u.id === abierta);
  const paginas = data ? Math.ceil(data.total / data.por_pagina) : 1;

  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-[1fr_12rem_13rem]">
        <label className="relative">
          <span className="sr-only">Buscar por nombre o correo</span>
          <Search aria-hidden className="absolute top-3 left-3 size-5 text-gris" />
          <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Nombre o correo" className="h-11 w-full rounded-md border border-gris/50 bg-white pr-3 pl-10 placeholder:text-gris/75" />
        </label>
        <Selector etiqueta="Rol" oculta value={f.rol} onChange={(e) => setF({ ...f, rol: e.target.value, pagina: 1 })}>
          <option value="">Todos los roles</option>
          {Object.entries(ROLES).map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </Selector>
        <Selector etiqueta="Estado de la cuenta" oculta value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value, pagina: 1 })}>
          <option value="">Todos los estados</option>
          {Object.entries(ESTADOS).map(([v, [, t]]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </Selector>
      </div>
      {!data ? (
        <Espera error={error} alReintentar={() => mutate()} />
      ) : data.total === 0 ? (
        <Vacio titulo="Ninguna cuenta coincide">Prueba con otra parte del nombre o quita los filtros.</Vacio>
      ) : (
        <>
          <p role="status" className="mb-2 text-gris">
            {plural(data.total, 'cuenta', 'cuentas')}
          </p>
          <div className={clsx('rounded-lg border border-linea bg-white px-4 py-2 transition-opacity', isValidating && 'opacity-60')}>
            <Tabla
              nombre="Cuentas"
              filas={data.usuarios}
              clave={(u) => u.id}
              columnas={[
                {
                  titulo: 'Persona',
                  celda: (u) => (
                    <span className="flex items-center gap-3">
                      <Avatar persona={u} />
                      <span className="min-w-0">
                        <Link href={`/usuarios/${u.id}`} className="font-medium hover:underline">
                          {nombreCompleto(u)}
                        </Link>
                        <span className="block text-gris [overflow-wrap:anywhere] sm:whitespace-nowrap">
                          <Correo>{u.correo}</Correo>
                        </span>
                      </span>
                    </span>
                  ),
                },
                {
                  titulo: 'Rol',
                  celda: (u) => (
                    <>
                      {ROLES[u.rol]}
                      {u.materias.length > 0 && <span className="block text-gris">{u.materias.map((m) => m.nombre).join(', ')}</span>}
                    </>
                  ),
                  className: 'hidden sm:table-cell',
                },
                { titulo: 'Último acceso', celda: (u) => (u.ultimo_acceso_en ? hace(u.ultimo_acceso_en) : 'Nunca'), className: 'hidden whitespace-nowrap md:table-cell' },
                { titulo: 'Cuenta', celda: (u) => <Etiqueta tono={ESTADOS[u.estado][0]}>{ESTADOS[u.estado][1]}</Etiqueta>, className: 'hidden sm:table-cell' },
                {
                  titulo: <span className="sr-only">Acciones</span>,
                  celda: (u) =>
                    u.id === usuario.id ? (
                      <span className="text-gris">Eres tú</span>
                    ) : (
                      <Boton variante="secundario" tamano="chico" onClick={() => setAbierta(u.id)}>
                        Gestionar
                        <span className="sr-only"> la cuenta de {nombreCompleto(u)}</span>
                      </Boton>
                    ),
                  className: 'text-right',
                },
              ]}
            />
          </div>
          {paginas > 1 && (
            <nav aria-label="Páginas" className="mt-4 flex items-center justify-center gap-3">
              <Boton variante="secundario" tamano="chico" disabled={f.pagina === 1} onClick={() => setF({ ...f, pagina: f.pagina - 1 })}>
                Anterior
              </Boton>
              <span>
                Página {f.pagina} de {paginas}
              </span>
              <Boton variante="secundario" tamano="chico" disabled={f.pagina >= paginas} onClick={() => setF({ ...f, pagina: f.pagina + 1 })}>
                Siguiente
              </Boton>
            </nav>
          )}
        </>
      )}
      {cuenta && <Gestionar cuenta={cuenta} alCambiar={() => mutate()} alCerrar={() => setAbierta(null)} />}
    </>
  );
}

function Gestionar({ cuenta: c, alCambiar, alCerrar }: { cuenta: Cuenta; alCambiar: () => Promise<unknown>; alCerrar: () => void }) {
  const { enviando, error, enviar } = useEnvio();
  const avisar = useAvisar();
  const cambiar = (aviso: string, accion: () => Promise<unknown>) =>
    enviar(async () => {
      await accion();
      await alCambiar();
      avisar(aviso);
    });
  const editar = (cuerpo: object) => pedir('PATCH', `/admin/usuarios/${c.id}`, cuerpo);
  const admin = c.rol === 'administrador';
  const seccion = 'flex flex-wrap items-center justify-between gap-3 py-4';
  return (
    <Dialogo titulo={nombreCompleto(c)} alCerrar={alCerrar}>
      <p className="text-gris">
        {c.correo}
        <br />
        {[c.carrera, c.semestre && `semestre ${c.semestre}`].filter(Boolean).join(', ') || 'Sin carrera indicada'}. Cuenta creada el {fecha(c.creado_en)}.
      </p>
      <NotaDeError error={error} className="mt-3" />
      <div className="mt-2 divide-y divide-linea">
        <div className={seccion}>
          <div className="min-w-0 flex-1 basis-52">
            <h3 className="text-lg">{c.estado === 'suspendido' ? 'La cuenta está suspendida' : 'Suspender la cuenta'}</h3>
            <p className="text-gris">{c.estado === 'suspendido' ? 'No puede entrar. Lo que publicó sigue visible.' : 'Se cierran sus sesiones y no puede volver a entrar. Lo que publicó sigue visible.'}</p>
          </div>
          {c.estado === 'suspendido' ? (
            <Boton variante="secundario" tamano="chico" disabled={enviando} onClick={() => cambiar('Cuenta reactivada', () => editar({ estado: 'activo' }))}>
              Reactivar
            </Boton>
          ) : (
            <Boton variante="peligro" tamano="chico" disabled={enviando} onClick={() => cambiar('Cuenta suspendida', () => editar({ estado: 'suspendido' }))}>
              Suspender
            </Boton>
          )}
        </div>
        <div className={seccion}>
          <div className="min-w-0 flex-1 basis-52">
            <h3 className="text-lg">{admin ? 'Tiene permisos de administración' : 'Permisos de administración'}</h3>
            <p className="text-gris">Permiten gestionar usuarios, aprobar tutores, moderar contenido y cambiar la configuración.</p>
          </div>
          <Boton variante="secundario" tamano="chico" disabled={enviando} onClick={() => cambiar(admin ? 'Permisos retirados' : 'Permisos concedidos', () => editar({ administrador: !admin }))}>
            {admin ? 'Retirar' : 'Conceder'}
          </Boton>
        </div>
        {c.materias.length > 0 && (
          <div className="py-4">
            <h3 className="text-lg">Materias que puede dar</h3>
            <p className="text-gris">Al retirar una, ya no puede publicar tutorías de esa materia. Le llega un aviso.</p>
            <ul className="mt-2 space-y-1">
              {c.materias.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3">
                  {m.nombre}
                  <button type="button" className={enlace} disabled={enviando} onClick={() => cambiar('Verificación retirada', () => pedir('DELETE', `/admin/usuarios/${c.id}/materias/${m.id}`))}>
                    Retirar<span className="sr-only"> {m.nombre}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialogo>
  );
}
