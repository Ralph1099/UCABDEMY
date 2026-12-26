/** Formas de los datos que devuelve la API. */

export type Rol = 'estudiante' | 'tutor' | 'administrador';

export interface Persona {
  id: string;
  nombre: string;
  apellido: string;
  tiene_foto?: boolean;
  verificado?: boolean;
}

export interface Usuario extends Persona {
  correo: string;
  rol: Rol;
  carrera_id: number | null;
  semestre: number | null;
  guarda_conversaciones: boolean | null;
  materias_tutor: number[];
}

export interface Carrera {
  id: number;
  nombre: string;
  plan: string;
}
export interface Materia {
  id: number;
  codigo: string;
  nombre: string;
}
export interface Tema {
  id: number;
  materia_id: number;
  nombre: string;
}
export interface Catalogo {
  carreras: Carrera[];
  materias: Materia[];
  plan: { carrera_id: number; materia_id: number; semestre: number; unidades_credito: number; uc_requeridas: number | null }[];
  prelaciones: { carrera_id: number; materia_id: number; requisito_id: number; tipo: 'prelacion' | 'correquisito' }[];
  temas: Tema[];
}

export interface Ubicacion {
  materia_id: number;
  materia: string;
  tema_id: number | null;
  tema: string | null;
}
export interface Coincidencia {
  extracto: string;
  inicio_s: number | null;
  pagina: number | null;
}
export type EstadoContenido = 'en_proceso' | 'publicado' | 'oculto' | 'error';

export interface FichaVideo extends Ubicacion {
  id: string;
  titulo: string;
  descripcion: string;
  estado: EstadoContenido;
  progreso: number;
  error: string | null;
  transcripcion: 'pendiente' | 'en_proceso' | 'lista' | 'sin_voz' | 'error';
  duracion_s: number | null;
  vistas: number;
  introductorio: boolean;
  tiene_miniatura: boolean;
  creado_en: string;
  publicado_en: string | null;
  autor: Persona;
  votos: number;
  valoracion: number | null;
  coincidencia?: Coincidencia | null;
}
export interface Video extends FichaVideo {
  mi_valoracion: number | null;
  ultimo_segundo: number;
  calidades: { calidad: 'audio' | '360p' | '720p'; tipo_mime: string; tamano: number }[];
  cursos: { id: string; titulo: string }[];
  relacionados: FichaVideo[];
  puede_editar: boolean;
  puede_corregir: boolean;
}
export interface FichaMaterial extends Ubicacion {
  id: string;
  titulo: string;
  descripcion: string;
  estado: EstadoContenido;
  error: string | null;
  paginas: number | null;
  tamano: number;
  nombre_archivo: string;
  creado_en: string;
  autor: Persona;
  coincidencia?: Coincidencia | null;
}
export interface FichaCurso {
  id: string;
  titulo: string;
  descripcion: string;
  materia: string;
  autor: Persona;
  videos: number;
  vistos: number;
  duracion_s: number;
  portada: string | null;
}
export interface Segmento {
  inicio: number;
  fin: number;
  texto: string;
}

export type Modalidad = 'en_linea' | 'presencial';
export interface FichaTutoria extends Ubicacion {
  id: string;
  modalidad: Modalidad;
  titulo: string;
  descripcion: string;
  inicio: string;
  fin: string;
  cupo: number;
  lugar: string | null;
  estado: 'programada' | 'en_curso' | 'finalizada' | 'cancelada';
  motivo_cancelacion: string | null;
  serie_id: string | null;
  tutor: Persona;
  inscritos: number;
  en_espera: number;
  mi_estado: 'inscrito' | 'en_espera' | null;
  mi_asistencia: string | null;
  mi_puntaje: number | null;
}
export interface Inscripcion extends Persona {
  correo: string;
  estado: 'inscrito' | 'en_espera';
  asistencia_en: string | null;
  metodo: 'sala' | 'qr' | 'codigo' | 'manual' | null;
}
export interface Tutoria extends FichaTutoria {
  materiales: { id: string; titulo: string; paginas: number | null }[];
  inscripciones: Inscripcion[] | null;
  opiniones: { puntaje: number; comentario: string }[] | null;
  tutor_cifras: { valoracion: number | null; votos: number; sesiones: number };
  dirige: boolean;
  participa: boolean;
}
export interface Solicitud extends Ubicacion {
  id: string;
  modalidad: Modalidad | null;
  detalle: string;
  disponibilidad: string;
  estado: 'abierta' | 'atendida' | 'cerrada';
  creada_en: string;
  tutoria_id: string | null;
  estudiante: Persona;
}
export interface Grabacion {
  id: string;
  estado: 'en_proceso' | 'lista' | 'error';
  duracion_s: number | null;
  tamano: number | null;
  video_id: string | null;
  error: string | null;
  iniciada_en: string;
}

export interface Fuente {
  n: number;
  tipo: 'video' | 'material';
  contenido_id: string;
  titulo: string;
  materia: string;
  inicio_s: number | null;
  pagina: number | null;
  extracto: string;
}
