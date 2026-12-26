'use client';
import { useState } from 'react';
import { AreaTexto, Boton, Encabezado, Espera, Nota, NotaDeError } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio } from '@/lib/envio';

interface Datos {
  abierta: boolean;
  afirmaciones: string[];
  mi_respuesta: { respuestas: number[]; comentario: string } | null;
}

const ESCALA = ['Muy en desacuerdo', 'En desacuerdo', 'Ni de acuerdo ni en desacuerdo', 'De acuerdo', 'Muy de acuerdo'];

export default function Encuesta() {
  const { data, error, mutate } = useDatos<Datos>('/encuesta', { revalidateOnFocus: false });
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  return (
    <div className="max-w-3xl">
      <Encabezado titulo="¿Qué tal es usar la plataforma?">Son diez frases. Marca cuánto estás de acuerdo con cada una, según tu primera impresión. Los resultados se publican sin nombres.</Encabezado>
      {data.abierta ? <Formulario datos={data} alEnviar={() => mutate()} /> : <Nota titulo="La encuesta no está abierta">Cuando la administración la abra, te aparece un aviso en el inicio.</Nota>}
    </div>
  );
}

function Formulario({ datos, alEnviar }: { datos: Datos; alEnviar: () => Promise<unknown> }) {
  const [respuestas, setRespuestas] = useState<(number | undefined)[]>(datos.mi_respuesta?.respuestas ?? Array.from({ length: datos.afirmaciones.length }));
  const [comentario, setComentario] = useState(datos.mi_respuesta?.comentario ?? '');
  const [listo, setListo] = useState(!!datos.mi_respuesta);
  const { enviando, error, enviar } = useEnvio();
  if (listo) {
    return (
      <Nota tipo="bien" titulo="Gracias, ya tenemos tu respuesta">
        <p>Puedes cambiarla mientras la encuesta siga abierta.</p>
        <Boton variante="secundario" tamano="chico" className="mt-2" onClick={() => setListo(false)}>
          Cambiar mis respuestas
        </Boton>
      </Nota>
    );
  }
  return (
    <form
      className="space-y-7"
      onSubmit={(e) => {
        e.preventDefault();
        enviar(async () => {
          await pedir('PUT', '/encuesta', { respuestas, comentario });
          await alEnviar();
          setListo(true);
          window.scrollTo({ top: 0 });
        });
      }}
    >
      {datos.afirmaciones.map((a, i) => (
        <fieldset key={a} className="rounded-lg border border-linea bg-white px-4 pt-3 pb-4 sm:px-5">
          <legend className="float-left mb-3 w-full text-lg">
            <span className="mr-1.5 text-gris">{i + 1}.</span>
            {a}
          </legend>
          <div className="clear-both grid grid-cols-5 gap-1.5 sm:max-w-md">
            {ESCALA.map((texto, j) => (
              <label key={texto} className="flex h-11 items-center justify-center rounded-md border border-gris/40 font-medium has-checked:border-verde has-checked:bg-verde has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-azul not-has-checked:hover:border-verde not-has-checked:hover:bg-verde-claro">
                <input type="radio" name={`a${i}`} required checked={respuestas[i] === j + 1} onChange={() => setRespuestas((r) => r.map((v, k) => (k === i ? j + 1 : v)))} aria-label={texto} className="sr-only" />
                {j + 1}
              </label>
            ))}
          </div>
          <div aria-hidden className="mt-1 flex justify-between text-sm text-gris sm:max-w-md">
            <span>{ESCALA[0]}</span>
            <span>{ESCALA[4]}</span>
          </div>
        </fieldset>
      ))}
      <AreaTexto etiqueta="¿Quieres contarnos algo más?" ayuda="Qué te costó, qué falta o qué te sirvió. Es opcional." value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={2000} />
      <NotaDeError error={error} />
      <Boton type="submit" cargando={enviando}>
        Enviar respuestas
      </Boton>
    </form>
  );
}
