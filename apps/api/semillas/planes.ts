import { type FilaPlan, leerPlan } from '../src/modulos/catalogo/servicio.js';

/**
 * Malla curricular de Ingeniería Informática, septiembre de 2023, sedes Caracas y Guayana: 8 semestres y 265 UC.
 * Una línea por materia:
 *   código | nombre | unidades de crédito | requisitos
 * En los requisitos, "~" marca un correquisito y "56UC" una prelación por unidades de crédito.
 * La malla marca el código de las electivas como variable: los que empiezan por ELEC son propios de la plataforma.
 */
const INFORMATICA_2023 = `
# 1
FING-02002 | Álgebra y Trigonometría | 5
UCAB-00009 | Competencia Textual en Español | 5
FING-02008 | Fundamentos de Programación | 3
UCAB-00001 | Identidad, Liderazgo y Compromiso I | 3
FING-02009 | Lógica | 4
ADCO-00350 | Principios de Marketing | 5
# 2
FING-02001 | Álgebra Lineal | 6 | FING-02002
INFO-02002 | Algoritmos y Estructuras de Datos | 7 | ~INFO-02001
INFO-02001 | Algoritmos y Programación | 3 | FING-02008
FING-02003 | Cálculo Diferencial | 6 | FING-02002
UCAB-00002 | Identidad, Liderazgo y Compromiso II | 3 | UCAB-00001
INFO-02000 | Matemáticas Discretas | 6 | FING-02009
# 3
FING-02004 | Cálculo Integral | 5 | FING-02003
FACE-00024 | Contabilidad Financiera | 5 | 56UC
UCAB-00003 | Ecología, Ambiente y Sustentabilidad | 3 | 44UC
FING-02015 | Física General | 6 | FING-02003
UCAB-00008 | Innovación y Emprendimiento | 3 | 56UC
INFO-02003 | Programación Orientada a Objetos | 7 | INFO-02001 INFO-02002
INFO-02004 | Sistemas de Información | 4 | 56UC
# 4
FING-02005 | Cálculo Vectorial | 5 | FING-02004
FING-02006 | Ecuaciones Diferenciales Ordinarias | 4 | FING-02004
INFO-02007 | Ingeniería de Software | 5 | INFO-02004
FING-02016 | Ingeniería Económica | 4 | FACE-00024
INFO-02008 | Interacción Humano-Computador | 5 | ~INFO-02007
INFO-02005 | Organización del Computador | 5 | INFO-02000
INFO-02006 | Programación Orientada a la Web | 3 | INFO-02003
# 5
FING-02007 | Electricidad y Magnetismo | 6 | FING-02015
INFO-02013 | Gestión de Proyectos de Software | 4 | FING-02016 INFO-02007
FING-02013 | Laboratorio de Física | 2 | ~FING-02007
FING-02011 | Probabilidad y Estadística | 5 | FING-02004
INFO-02012 | Sistemas de Bases de Datos | 6 | 107UC
INFO-02010 | Sistemas Operativos | 5 | INFO-02005
INFO-02011 | Tópicos Especiales de Programación | 3 | INFO-02003
CUSC | Curso de Servicio Comunitario | 0 | 120UC
# 6
INFO-02015 | Arquitectura del Computador Aplicada | 7 | FING-02007
INFO-02019 | Aseguramiento de la Calidad del Software | 4 | INFO-02013
INFO-02018 | Ingeniería de Requisitos | 4 | INFO-02012 INFO-02013
INFO-02014 | Inglés I | 4 | 25UC
FING-02010 | Métodos Numéricos | 2 | FING-02005
INFO-02016 | Redes de Comunicación de Datos | 6 | INFO-02010
INFO-02017 | Tópicos Especiales para la Gestión de Datos | 4 | INFO-02012
IISC | Servicio Comunitario | 0 | CUSC
# 7
INFO-02023 | Ciberseguridad | 5 | INFO-02016
INFO-02025 | Desarrollo de Software | 5 | INFO-02018 INFO-02019
INFO-02021 | Inglés II | 4 | INFO-02014
INFO-02020 | Inteligencia Artificial: Aprendizaje Automático | 4 | 167UC
INFO-02024 | Inteligencia de Negocios | 3 | 167UC
INFO-02022 | Investigación de Operaciones | 5 | FING-02010 FING-02011
INFO-00192 | Pasantía | 4 | INFO-02025
ELEC-INF1 | Electiva Informática I | 4 | 180UC
# 8
INFO-02029 | Arquitecturas Empresariales | 4 | 197UC
INFO-02028 | Computación en la Nube | 5 | INFO-02023
FING-02014 | Ética Profesional | 3 | 180UC
INFO-02027 | Evaluación de Sistemas Informáticos | 4 | INFO-02022
INFO-02026 | Inglés Técnico | 4 | INFO-02021
ELEC-COMP | Electiva Complementaria | 4 | 180UC
ELEC-INF2 | Electiva Informática II | 4 | 180UC
INFO-IILCT | Curso de Trabajo de Grado | 0 | INFO-02025
INFO-IILTG | Trabajo de Grado | 21 | INFO-IILCT
`;

export const CARRERAS: { nombre: string; plan: string; filas: FilaPlan[] }[] = [
  {
    nombre: 'Ingeniería Informática',
    plan: 'Plan 2023',
    filas: leerPlan(INFORMATICA_2023),
  },
];

/**
 * Temas de las materias de los primeros semestres. La universidad publica el pensum, pero no
 * los temas de cada programa, así que esta lista es una propuesta: los tutores deben revisarla
 * y la administración puede cambiarla desde Catálogo.
 */
export const TEMAS: Record<string, string[]> = {
  'FING-02002': ['Conjuntos numéricos y operaciones', 'Potencias y radicales', 'Productos notables y factorización', 'Ecuaciones e inecuaciones', 'Funciones', 'Exponenciales y logaritmos', 'Razones trigonométricas', 'Identidades y ecuaciones trigonométricas'],
  'FING-02009': ['Proposiciones y conectivos', 'Tablas de verdad', 'Equivalencias lógicas', 'Reglas de inferencia', 'Cuantificadores', 'Métodos de demostración'],
  'FING-02008': ['Algoritmos y pseudocódigo', 'Variables y tipos de datos', 'Condicionales', 'Ciclos', 'Funciones', 'Arreglos'],
  'FING-02001': ['Sistemas de ecuaciones lineales', 'Matrices', 'Determinantes', 'Espacios vectoriales', 'Transformaciones lineales', 'Valores y vectores propios'],
  'INFO-02001': ['Subprogramas y paso de parámetros', 'Arreglos y matrices', 'Cadenas de caracteres', 'Registros', 'Archivos', 'Recursividad'],
  'INFO-02002': ['Apuntadores y memoria dinámica', 'Listas enlazadas', 'Pilas y colas', 'Árboles', 'Ordenamiento y búsqueda', 'Complejidad de algoritmos'],
  'FING-02003': ['Límites', 'Continuidad', 'Concepto de derivada', 'Reglas de derivación', 'Regla de la cadena', 'Derivación implícita', 'Aplicaciones de la derivada', 'Optimización'],
  'INFO-02000': ['Conjuntos y relaciones', 'Inducción matemática', 'Combinatoria', 'Relaciones de recurrencia', 'Grafos', 'Álgebra de Boole'],
  'FING-02004': ['Integral indefinida', 'Integración por sustitución', 'Integración por partes', 'Fracciones simples', 'Integral definida', 'Áreas y volúmenes', 'Integrales impropias', 'Sucesiones y series'],
  'FING-02015': ['Vectores y unidades', 'Cinemática', 'Leyes de Newton', 'Trabajo y energía', 'Cantidad de movimiento', 'Movimiento rotacional'],
};
