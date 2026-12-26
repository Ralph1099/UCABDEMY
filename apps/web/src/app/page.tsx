import { CalendarDays, FileText, MessageCircleQuestionMark, Play, Route } from 'lucide-react';
import { Franja, Marca } from '@/componentes/marca';
import { EnlaceBoton } from '@/componentes/ui';

const PARTES = [
  { Icono: Play, titulo: 'Videos y documentos', texto: 'Explicaciones cortas de las materias de Ingeniería Informática. Puedes buscar lo que se dice dentro de cada video y saltar a ese minuto.' },
  { Icono: CalendarDays, titulo: 'Tutorías en línea y en la sede', texto: 'Reserva un cupo con un tutor. En línea comparten una pizarra con ecuaciones; si faltas, queda la grabación.' },
  { Icono: MessageCircleQuestionMark, titulo: 'Asistente de estudio', texto: 'Responde con lo que ya está publicado y te lleva al video y al minuto exacto. Primero te da una pista, no la solución.' },
  { Icono: Route, titulo: 'Planificación', texto: 'Marca las materias del próximo semestre y recibe una lista de qué repasar antes de empezar.' },
];

export default function Portada() {
  return (
    <>
      <Franja className="h-1.5" />
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
        <Marca className="text-2xl" />
        <EnlaceBoton href="/ingresar" variante="secundario">
          Iniciar sesión
        </EnlaceBoton>
      </header>

      <main>
        <section className="bg-verde text-white">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 lg:grid-cols-[1.1fr_1fr] lg:py-20">
            <div>
              <h1 className="text-4xl sm:text-5xl">Estudia con quienes ya pasaron por esa materia</h1>
              <p className="mt-5 max-w-prose text-xl text-white/90">
                Videos, tutorías y un asistente que responde con el material de tu universidad. Hecho por estudiantes de la UCAB Guayana, para estudiantes de la UCAB Guayana.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <EnlaceBoton href="/registro" className="bg-amarillo! text-tinta! hover:bg-[#ffcb3d]!">
                  Crear una cuenta
                </EnlaceBoton>
                <EnlaceBoton href="/ingresar" className="border border-white/60">
                  Ya tengo cuenta
                </EnlaceBoton>
              </div>
              <p className="mt-4 text-white/80">Necesitas tu correo institucional.</p>
            </div>

            <figure className="rounded-lg bg-white p-5 text-tinta shadow-xl">
              <p className="ml-auto w-fit max-w-[85%] rounded-lg rounded-br-none bg-verde-claro px-4 py-2.5">¿Cómo derivo una función que está dentro de otra?</p>
              <div className="mt-4 border-l-4 border-amarillo pl-4">
                <p className="text-sm font-semibold text-gris">Pista</p>
                <p className="mt-1">Fíjate en cuál es la función de afuera y cuál la de adentro. Derivas primero la de afuera, sin tocar lo que contiene. Falta un segundo factor: ¿cuál será?</p>
              </div>
              <div className="mt-4 flex items-center gap-3 rounded-md border border-linea p-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-verde text-white">
                  <Play aria-hidden className="size-4.5 fill-current" />
                </span>
                <span className="leading-snug">
                  <span className="block font-medium">Regla de la cadena paso a paso</span>
                  <span className="text-gris">Cálculo Diferencial, minuto 0:10</span>
                </span>
              </div>
              <figcaption className="mt-3 text-sm text-gris">Así responde el asistente: una pista y el minuto del video donde se explica.</figcaption>
            </figure>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14">
          <h2 className="text-3xl">Qué encuentras</h2>
          <ul className="mt-8 grid gap-x-12 gap-y-9 sm:grid-cols-2">
            {PARTES.map(({ Icono, titulo, texto }) => (
              <li key={titulo} className="flex gap-4">
                <Icono aria-hidden className="mt-0.5 size-7 shrink-0 text-verde" />
                <div>
                  <h3 className="text-xl">{titulo}</h3>
                  <p className="mt-1 text-gris">{texto}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-y border-linea bg-white">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 lg:grid-cols-[1fr_1.4fr]">
            <h2 className="text-3xl">Quién puede dar tutorías</h2>
            <div>
              <p>Cualquier estudiante puede publicar videos. Para dar tutorías hay que verificarse en cada materia:</p>
              <ol className="mt-4 list-decimal space-y-2 pl-6 marker:font-semibold marker:text-verde">
                <li>Haberla aprobado con la nota mínima que fija la universidad.</li>
                <li>Tener la recomendación de un profesor.</li>
                <li>Completar una inducción breve sobre cómo dar una tutoría.</li>
              </ol>
              <p className="mt-4">La administración revisa cada solicitud antes de aprobarla.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-8 text-gris">
        <span>Trabajo de grado de Ingeniería Informática, UCAB sede Guayana</span>
        <a href="/api/documentacion" className="inline-flex items-center gap-1.5 hover:text-tinta">
          <FileText aria-hidden className="size-4" />
          Documentación de la API
        </a>
      </footer>
    </>
  );
}
