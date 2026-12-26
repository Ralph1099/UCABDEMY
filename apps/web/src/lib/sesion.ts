'use client';
import { createContext, useContext } from 'react';
import { mutate } from 'swr';
import { pedir, useDatos } from './api';
import type { Usuario } from './tipos';

export const useSesion = () => useDatos<{ usuario: Usuario | null }>('/sesion');

/** Lee la sesión recién abierta. Así ninguna página usa la respuesta anterior, que decía que no había sesión, y vuelve a pedirla. */
export const cargarSesion = () => mutate('/sesion', pedir('GET', '/sesion'), { revalidate: false });

export const ContextoUsuario = createContext<Usuario | null>(null);

/** Quien tiene la sesión abierta. Solo se usa en páginas que ya la exigen. */
export function useUsuario(): Usuario {
  const usuario = useContext(ContextoUsuario);
  if (!usuario) throw new Error('useUsuario se usó fuera de las páginas con sesión');
  return usuario;
}

export const esAdmin = (u: Usuario) => u.rol === 'administrador';
export const esTutor = (u: Usuario) => u.materias_tutor.length > 0;
export const esTutorDe = (u: Usuario, materiaId: number) => esAdmin(u) || u.materias_tutor.includes(materiaId);
