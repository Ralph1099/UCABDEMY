'use client';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { useAvisar } from '@/componentes/proveedores';
import { Tabla } from '@/componentes/tabla';
import { Boton, Campo, Casilla, enlace, Espera, NotaDeError, Panel } from '@/componentes/ui';
import { pedir, useDatos } from '@/lib/api';
import { useEnvio, valoresDe } from '@/lib/envio';
import { fecha, hora } from '@/lib/fechas';
import { numero, plural } from '@/lib/textos';

interface Parametros {
  nota_minima_tutor: number;
  preguntas_diarias: number;
  cupo_maximo_en_linea: number;
  espacio_por_persona_gb: number;
  encuesta_sus_abierta: boolean;
}
interface Accion {
  id: number;
  accion: string;
  detalle: Record<string, unknown>;
  creada_en: string;
  administrador: string | null;
}

export default function Configuracion() {
  const { data, error, mutate } = useDatos<{ parametros: { clave: keyof Parametros; valor: number | boolean }[] }>('/admin/parametros', { revalidateOnFocus: false });
  const bitacora = useDatos<{ acciones: Accion[] }>('/admin/bitacora');
  if (!data) return <Espera error={error} alReintentar={() => mutate()} />;
  const valores = Object.fromEntries(data.parametros.map((p) => [p.clave, p.valor])) as unknown as Parametros;
  return (
    <div className="max-w-4xl space-y-6">
      <Formulario
        valores={valores}
        alGuardar={async () => {
          await Promise.all([mutate(), bitacora.mutate()]);
        }}
      />
      <Panel titulo="Bitácora">
        <p className="mb-3 text-gris">Lo que hizo cada cuenta de administración, de lo más reciente a lo más antiguo.</p>
        {!bitacora.data ? (
          <Espera error={bitacora.error} alReintentar={() => bitacora.mutate()} filas={2} alto="h-12" />
        ) : bitacora.data.acciones.length === 0 ? (
          <p>Todavía no hay nada anotado.</p>
        ) : (
          <Tabla
            nombre="Bitácora de administración"
            filas={bitacora.data.acciones}
            clave={(a) => a.id}
            columnas={[
              {
                titulo: 'Cuándo',
                celda: (a) => (
                  <span className="whitespace-nowrap">
                    {fecha(a.creada_en)} <span className="block text-gris">{hora(a.creada_en)}</span>
                  </span>
                ),
              },
              {
                titulo: 'Qué',
                celda: (a) => (
                  <>
                    {describir(a)}
                    <span className="block text-gris">{a.administrador ?? 'Cuenta borrada'}</span>
                  </>
                ),
              },
            ]}
          />
        )}
      </Panel>
    </div>
  );
}

function Formulario({ valores, alGuardar }: { valores: Parametros; alGuardar: () => Promise<unknown> }) {
  const [encuesta, setEncuesta] = useState(valores.encuesta_sus_abierta);
  const { enviando, error, enviar, campo } = useEnvio();
  const avisar = useAvisar();
  return (
    <Panel titulo="Reglas de la plataforma">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          const v = valoresDe(e);
          enviar(async () => {
            await pedir('PATCH', '/admin/parametros', {
              nota_minima_tutor: Number(v.nota_minima_tutor),
              preguntas_diarias: Number(v.preguntas_diarias),
              cupo_maximo_en_linea: Number(v.cupo_maximo_en_linea),
              espacio_por_persona_gb: Number(v.espacio_por_persona_gb),
              encuesta_sus_abierta: encuesta,
            });
            await alGuardar();
            avisar('Cambios guardados');
          });
        }}
      >
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
          <Campo etiqueta="Nota mínima para ser tutor" name="nota_minima_tutor" type="number" min={0} max={20} step={1} required defaultValue={valores.nota_minima_tutor} ayuda="De 0 a 20, en la materia que la persona quiere dar." error={campo('nota_minima_tutor')} />
          <Campo etiqueta="Preguntas al asistente por día" name="preguntas_diarias" type="number" min={0} max={1000} step={1} required defaultValue={valores.preguntas_diarias} ayuda="Por cada cuenta. Con 0 nadie puede preguntar." error={campo('preguntas_diarias')} />
          <Campo etiqueta="Cupo máximo en línea" name="cupo_maximo_en_linea" type="number" min={1} max={20} step={1} required defaultValue={valores.cupo_maximo_en_linea} ayuda="El video va directo de un navegador a otro. Con más de 8 personas, las conexiones lentas se cortan." error={campo('cupo_maximo_en_linea')} />
          <Campo etiqueta="Espacio por persona, en GB" name="espacio_por_persona_gb" type="number" min={0} max={1000} step={0.5} required defaultValue={valores.espacio_por_persona_gb} ayuda="Para sus videos y documentos. Con 0 nadie puede subir nada." error={campo('espacio_por_persona_gb')} />
        </div>
        <Casilla checked={encuesta} onChange={(e) => setEncuesta(e.target.checked)}>
          <span className="font-medium">Encuesta de usabilidad abierta</span>
          <span className="block text-gris">Estudiantes y tutores ven la invitación en su inicio. Los resultados están en Validación.</span>
        </Casilla>
        <NotaDeError error={error} />
        <Boton type="submit" cargando={enviando}>
          Guardar
        </Boton>
      </form>
    </Panel>
  );
}

const CONTENIDO: Record<string, string> = { video: 'un video', material: 'un documento', comentario: 'un comentario' };
const PARAMETROS: Record<keyof Parametros, (v: unknown) => string> = {
  nota_minima_tutor: (v) => `nota mínima ${v}`,
  preguntas_diarias: (v) => `${plural(Number(v), 'pregunta', 'preguntas')} por día`,
  cupo_maximo_en_linea: (v) => `cupo en línea ${v}`,
  espacio_por_persona_gb: (v) => `${numero(Number(v), Number.isInteger(v) ? 0 : 1)} GB por persona`,
  encuesta_sus_abierta: (v) => (v ? 'encuesta abierta' : 'encuesta cerrada'),
};

/** Cada acción de la bitácora, en una frase. */
function describir({ accion, detalle: d }: Accion): ReactNode {
  const motivo = d.motivo ? `. Motivo: ${d.motivo}` : '';
  const cuenta = (
    <Link href={`/usuarios/${d.usuario}`} className={enlace}>
      una cuenta
    </Link>
  );
  switch (accion) {
    case 'cambiar_parametros':
      return `Cambió las reglas: ${Object.entries(d).map(([k, v]) => PARAMETROS[k as keyof Parametros]?.(v) ?? k).join(', ')}`;
    case 'evaluar_asistente':
      return `Empezó una ronda de evaluación con ${d.modelo}`;
    case 'cargar_plan':
      return `Guardó un plan de ${plural(Number(d.materias), 'materia', 'materias')}`;
    case 'registrar_recomendacion':
      return `Registró la recomendación de un profesor: ${d.comentario}`;
    case 'solicitud_tutor_aprobada':
      return 'Aprobó una solicitud para ser tutor';
    case 'solicitud_tutor_rechazada':
      return `Rechazó una solicitud para ser tutor${motivo}`;
    case 'retirar_tutor':
      return <>Retiró una materia de {cuenta} de tutor</>;
    case 'cambiar_usuario':
      return (
        <>
          {[d.estado && (d.estado === 'suspendido' ? 'Suspendió' : 'Reactivó'), d.administrador !== undefined && (d.administrador ? 'Dio permisos de administración a' : 'Quitó permisos de administración a')].filter(Boolean).join('. ')} {cuenta}
        </>
      );
    case 'moderacion_ocultar':
      return `Ocultó ${CONTENIDO[String(d.tipo)]}${motivo}`;
    case 'moderacion_mostrar':
      return `Volvió a mostrar ${CONTENIDO[String(d.tipo)]}`;
    case 'moderacion_descartar':
      return `Revisó las denuncias de ${CONTENIDO[String(d.tipo)]} y lo dejó como estaba`;
    default:
      return accion.replaceAll('_', ' ');
  }
}
