# Modelo de datos

La base de datos tiene 47 tablas en un solo esquema de PostgreSQL 17, repartidas en siete archivos de migración, uno por módulo, en `apps/api/migraciones`. Los diagramas entidad-relación y las tablas de columnas de este documento los genera `npm run documentar` a partir de la base real, así que coinciden con lo que está instalado.

## Cómo leerlo

En los diagramas, `||` significa uno, `|o` cero o uno y `o{` cero o muchos. Por ejemplo, `videos ||--o{ comentarios` se lee: un video tiene cero o muchos comentarios, y cada comentario es de un video. Para que quepan, cada caja muestra las claves y hasta cuatro datos principales; el detalle completo está en la tabla de columnas que sigue.

Una relación puede unir tablas de módulos distintos. `materias`, `temas` y `usuarios` aparecen en casi todos porque los seis módulos comparten el catálogo y las cuentas.

## Modelo relacional

Estas son las decisiones que se repiten en todas las tablas:

- Las claves primarias de las personas, los videos, los documentos, los cursos y las tutorías son UUID, para que nadie pueda recorrer el contenido sumando uno a la dirección. Las del catálogo y las de los registros internos son números.
- Las relaciones de muchos a muchos tienen su propia tabla, con una clave primaria formada por las dos referencias: `inscripciones`, `tutor_materias`, `curso_videos`. Así, una persona no puede inscribirse dos veces en la misma tutoría ni valorar dos veces el mismo video.
- Al borrar una cuenta se borra con ella lo que publicó. Las referencias a quien revisó o aprobó algo quedan vacías, para conservar la decisión. La excepción son las tutorías: la base no deja borrar a quien las dio, porque se perdería la asistencia de otras personas. La aplicación no borra cuentas, las suspende; para borrar una de verdad está `npm run borrar-cuenta`, que elimina antes sus tutorías.
- Las fechas se guardan con zona horaria.
- El correo no distingue mayúsculas de minúsculas (tipo `citext`).

El esquema está en tercera forma normal, con cuatro excepciones hechas a propósito:

| Dónde | Qué se repite o se agrupa | Motivo |
|---|---|---|
| `fragmentos.materia_id` | La materia del video o documento | Filtrar por materia dentro de la búsqueda sin unir tablas |
| `videos.vistas` | Cuántas personas lo han visto, que son las filas de `visualizaciones` | Ordenar la biblioteca por vistas |
| `transcripciones.segmentos`, `pizarras.elementos` | Listas en formato JSON | Se leen y se escriben siempre completas |
| `mensajes_asistente.fuentes`, `respuestas_reportadas.fuentes`, `resultados_evaluacion.fuentes` | Copia de los fragmentos citados | Conservar lo que se mostró, aunque después cambie o se borre el video |

### Reglas que cuida la base de datos

| Regla | Cómo |
|---|---|
| Un tutor no tiene dos sesiones que se crucen | Restricción de exclusión `tutor_sin_cruces` sobre el intervalo de horas |
| Una tutoría presencial siempre tiene lugar | Restricción sobre `modalidad` y `lugar` |
| Una sola solicitud pendiente por persona y materia | Índice único parcial `una_solicitud_pendiente` |
| Un fragmento es de un video o de un documento, nunca de ambos, y tiene minuto o página | Dos restricciones en `fragmentos` |
| Si hay asistencia se sabe cómo se registró | Restricción sobre `asistencia_en` y `metodo` |
| Cada persona denuncia un contenido una sola vez | Restricción única en `denuncias` |

El cupo no cabe en una restricción, porque depende de contar filas. Lo cuida la transacción que inscribe, que bloquea la fila de la tutoría mientras cuenta.

### Índices para buscar

| Índice | Tabla | Para qué |
|---|---|---|
| HNSW con distancia del coseno | `fragmentos.vector` | Búsqueda por significado |
| GIN | `fragmentos.busqueda`, `videos.busqueda` | Búsqueda por palabras, con la configuración `espanol`, que reduce las palabras a su raíz y quita los acentos |
| B-tree por materia y estado | `videos`, `materiales` | Listar la biblioteca |
| B-tree por materia e inicio | `tutorias` | Mostrar la agenda |

La cola de trabajos usa un esquema aparte, `pgboss`, que administra la biblioteca pg-boss.

<!-- generado:modelo -->

## Catálogo

```mermaid
erDiagram
  carreras {
    integer id PK
    text nombre
    text plan
    boolean activa
  }
  materias {
    integer id PK
    text codigo
    text nombre
    boolean activa
  }
  carrera_materias {
    integer carrera_id PK,FK
    integer materia_id PK,FK
    smallint semestre
    smallint unidades_credito
  }
  prelaciones {
    integer carrera_id PK,FK
    integer materia_id PK,FK
    integer requisito_id PK,FK
    tipo_prelacion tipo
  }
  temas {
    integer id PK
    integer materia_id FK
    text nombre
    smallint orden
  }
  carreras ||--o{ carrera_materias : carrera_id
  materias ||--o{ carrera_materias : materia_id
  carrera_materias ||--o{ prelaciones : materia_id
  materias ||--o{ prelaciones : requisito_id
  materias ||--o{ temas : materia_id
```

### carreras

Carreras de la universidad. Una carrera con dos planes vigentes ocupa dos filas.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | integer | Sí | Clave primaria |
| `nombre` | text | Sí | Única, junto con `plan` |
| `plan` | text | Sí | Única, junto con `nombre`. Identificación del plan de estudios, por ejemplo "Plan 2023" |
| `activa` | boolean | Sí |  |

### materias

Materias. Una misma materia puede pertenecer a varias carreras.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | integer | Sí | Clave primaria |
| `codigo` | text | Sí | Única |
| `nombre` | text | Sí |  |
| `activa` | boolean | Sí |  |

### carrera_materias

Plan de estudios: en qué semestre se cursa cada materia en cada carrera.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `carrera_id` | integer | Sí | Clave primaria, junto con `materia_id`. Referencia a `carreras` |
| `materia_id` | integer | Sí | Clave primaria, junto con `carrera_id`. Referencia a `materias` |
| `semestre` | smallint | Sí | De 1 a 12 |
| `unidades_credito` | smallint | Sí |  |
| `uc_requeridas` | smallint | No | Unidades de crédito aprobadas que exige la materia, cuando la prelación es por créditos |

### prelaciones

Materias que hay que aprobar antes (prelación) o cursar a la vez (correquisito).

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `carrera_id` | integer | Sí | Clave primaria, junto con `materia_id` y `requisito_id`. Referencia a `carrera_materias` |
| `materia_id` | integer | Sí | Clave primaria, junto con `carrera_id` y `requisito_id`. Referencia a `carrera_materias` |
| `requisito_id` | integer | Sí | Clave primaria, junto con `carrera_id` y `materia_id`. Referencia a `materias` |
| `tipo` | tipo_prelacion | Sí |  |

### temas

Temas en que se divide una materia.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | integer | Sí | Clave primaria |
| `materia_id` | integer | Sí | Única, junto con `nombre`. Referencia a `materias` |
| `nombre` | text | Sí | Única, junto con `materia_id` |
| `orden` | smallint | Sí |  |

## Perfiles y roles

```mermaid
erDiagram
  usuarios {
    uuid id PK
    text nombre
    text apellido
    citext correo
    text clave_hash
    integer carrera_id FK
  }
  sesiones {
    text token_hash PK
    uuid usuario_id FK
  }
  codigos_correo {
    bigint id PK
    uuid usuario_id FK
    tipo_codigo tipo
    text codigo_hash
    smallint intentos
  }
  materias_aprobadas {
    uuid usuario_id PK,FK
    integer materia_id PK,FK
  }
  inducciones {
    uuid usuario_id PK,FK
    smallint aciertos
  }
  solicitudes_tutor {
    uuid id PK
    uuid usuario_id FK
    integer materia_id FK
    numeric_4_1 nota
    text motivacion
    text profesor_nombre
    citext profesor_correo
    uuid revisada_por FK
  }
  tutor_materias {
    uuid usuario_id PK,FK
    integer materia_id PK,FK
    uuid verificado_por FK
  }
  usuarios ||--o{ codigos_correo : usuario_id
  usuarios ||--o| inducciones : usuario_id
  materias ||--o{ materias_aprobadas : materia_id
  usuarios ||--o{ materias_aprobadas : usuario_id
  usuarios ||--o{ sesiones : usuario_id
  materias ||--o{ solicitudes_tutor : materia_id
  usuarios |o--o{ solicitudes_tutor : revisada_por
  usuarios ||--o{ solicitudes_tutor : usuario_id
  materias ||--o{ tutor_materias : materia_id
  usuarios ||--o{ tutor_materias : usuario_id
  usuarios |o--o{ tutor_materias : verificado_por
  carreras |o--o{ usuarios : carrera_id
```

### usuarios

Cuentas. El estado pasa de pendiente a activo cuando se verifica el correo institucional.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `nombre` | text | Sí |  |
| `apellido` | text | Sí |  |
| `correo` | citext | Sí | Única |
| `clave_hash` | text | Sí |  |
| `rol` | rol_usuario | Sí |  |
| `estado` | estado_usuario | Sí |  |
| `carrera_id` | integer | No | Referencia a `carreras` |
| `semestre` | smallint | No | De 1 a 12 |
| `biografia` | text | Sí |  |
| `foto_clave` | text | No |  |
| `guarda_conversaciones` | boolean | No | Autorización para guardar las conversaciones con el asistente. NULL: todavía no ha respondido |
| `consentimiento_en` | timestamptz | No |  |
| `creado_en` | timestamptz | Sí |  |
| `ultimo_acceso_en` | timestamptz | No |  |

### sesiones

Sesiones abiertas. Solo se guarda el hash del token que lleva la cookie.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `token_hash` | text | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `creada_en` | timestamptz | Sí |  |
| `expira_en` | timestamptz | Sí |  |
| `agente` | text | No |  |

### codigos_correo

Códigos de seis dígitos que se envían por correo.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `tipo` | tipo_codigo | Sí |  |
| `codigo_hash` | text | Sí |  |
| `intentos` | smallint | Sí |  |
| `expira_en` | timestamptz | Sí |  |
| `usado_en` | timestamptz | No |  |
| `creado_en` | timestamptz | Sí |  |

### materias_aprobadas

Materias aprobadas que registra cada estudiante. No hay conexión con Control de Estudios.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `usuario_id` | uuid | Sí | Clave primaria, junto con `materia_id`. Referencia a `usuarios` |
| `materia_id` | integer | Sí | Clave primaria, junto con `usuario_id`. Referencia a `materias` |
| `registrada_en` | timestamptz | Sí |  |

### inducciones

Inducción breve para tutores, completada.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `usuario_id` | uuid | Sí | Clave primaria. Referencia a `usuarios` |
| `aciertos` | smallint | Sí |  |
| `completada_en` | timestamptz | Sí |  |

### solicitudes_tutor

Solicitudes para ser tutor de una materia, con sus tres requisitos: nota, recomendación e inducción.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `nota` | numeric(4,1) | Sí | De 0 a 20 |
| `motivacion` | text | Sí |  |
| `constancia_clave` | text | No |  |
| `profesor_nombre` | text | Sí |  |
| `profesor_correo` | citext | Sí |  |
| `recomendacion` | estado_recomendacion | Sí |  |
| `recomendacion_token_hash` | text | No | Única |
| `recomendacion_comentario` | text | No |  |
| `recomendacion_en` | timestamptz | No |  |
| `estado` | estado_solicitud | Sí |  |
| `motivo_rechazo` | text | No |  |
| `revisada_por` | uuid | No | Referencia a `usuarios` |
| `revisada_en` | timestamptz | No |  |
| `creada_en` | timestamptz | Sí |  |

### tutor_materias

Materias en las que un tutor está verificado. La verificación es por materia.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `usuario_id` | uuid | Sí | Clave primaria, junto con `materia_id`. Referencia a `usuarios` |
| `materia_id` | integer | Sí | Clave primaria, junto con `usuario_id`. Referencia a `materias` |
| `verificado_en` | timestamptz | Sí |  |
| `verificado_por` | uuid | No | Referencia a `usuarios` |

## Videos, cursos y documentos

```mermaid
erDiagram
  subidas {
    uuid id PK
    uuid usuario_id FK
    proposito_subida proposito
    text clave
    text id_multiparte
    text nombre_archivo
  }
  videos {
    uuid id PK
    uuid autor_id FK
    integer materia_id FK
    integer tema_id FK
    text titulo
    text descripcion
    estado_contenido estado
    smallint progreso
  }
  video_calidades {
    uuid video_id PK,FK
    text calidad PK
    text clave
    text tipo_mime
    bigint tamano
  }
  transcripciones {
    uuid video_id PK,FK
    text modelo
    jsonb segmentos
    uuid corregida_por FK
  }
  materiales {
    uuid id PK
    uuid autor_id FK
    integer materia_id FK
    integer tema_id FK
    text titulo
    text descripcion
    estado_contenido estado
    text clave
  }
  fragmentos {
    bigint id PK
    uuid video_id FK
    uuid material_id FK
    integer materia_id FK
    integer orden
    text texto
    vector_384 vector
  }
  valoraciones {
    uuid video_id PK,FK
    uuid usuario_id PK,FK
    smallint puntaje
  }
  comentarios {
    bigint id PK
    uuid video_id FK
    uuid usuario_id FK
    bigint respuesta_a FK
    text texto
    boolean oculto
  }
  visualizaciones {
    uuid video_id PK,FK
    uuid usuario_id PK,FK
    real ultimo_segundo
    boolean completado
  }
  cursos {
    uuid id PK
    uuid autor_id FK
    integer materia_id FK
    text titulo
    text descripcion
    boolean oculto
  }
  curso_videos {
    uuid curso_id PK,FK
    uuid video_id PK,FK
    smallint orden
  }
  denuncias {
    bigint id PK
    uuid usuario_id FK
    tipo_contenido tipo
    text contenido_id
    text motivo
    text detalle
    uuid resuelta_por FK
  }
  comentarios |o--o{ comentarios : respuesta_a
  usuarios ||--o{ comentarios : usuario_id
  videos ||--o{ comentarios : video_id
  materias ||--o{ cursos : materia_id
  usuarios ||--o{ cursos : autor_id
  cursos ||--o{ curso_videos : curso_id
  videos ||--o{ curso_videos : video_id
  usuarios |o--o{ denuncias : resuelta_por
  usuarios ||--o{ denuncias : usuario_id
  materiales |o--o{ fragmentos : material_id
  materias ||--o{ fragmentos : materia_id
  videos |o--o{ fragmentos : video_id
  materias ||--o{ materiales : materia_id
  temas |o--o{ materiales : tema_id
  usuarios ||--o{ materiales : autor_id
  usuarios ||--o{ subidas : usuario_id
  usuarios |o--o{ transcripciones : corregida_por
  videos ||--o| transcripciones : video_id
  usuarios ||--o{ valoraciones : usuario_id
  videos ||--o{ valoraciones : video_id
  videos ||--o{ video_calidades : video_id
  materias ||--o{ videos : materia_id
  temas |o--o{ videos : tema_id
  usuarios ||--o{ videos : autor_id
  usuarios ||--o{ visualizaciones : usuario_id
  videos ||--o{ visualizaciones : video_id
```

### subidas

Cargas por partes en curso. Si la conexión se corta, la carga sigue desde la última parte recibida.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `proposito` | proposito_subida | Sí |  |
| `clave` | text | Sí | Única |
| `id_multiparte` | text | Sí | Identificador de la carga multiparte en el almacenamiento de objetos |
| `nombre_archivo` | text | Sí |  |
| `tipo_mime` | text | Sí |  |
| `tamano` | bigint | No |  |
| `partes` | jsonb | Sí |  |
| `completada_en` | timestamptz | No |  |
| `creada_en` | timestamptz | Sí |  |

### videos

Videos educativos. Se publican al terminar la conversión; la transcripción continúa después.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `autor_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `tema_id` | integer | No | Referencia a `temas` |
| `titulo` | text | Sí | De 3 a 160 caracteres |
| `descripcion` | text | Sí |  |
| `estado` | estado_contenido | Sí |  |
| `progreso` | smallint | Sí | De 0 a 100 |
| `error` | text | No |  |
| `transcripcion` | estado_transcripcion | Sí |  |
| `duracion_s` | real | No |  |
| `clave_original` | text | Sí |  |
| `clave_miniatura` | text | No |  |
| `vistas` | integer | Sí |  |
| `busqueda` | tsvector | No |  |
| `creado_en` | timestamptz | Sí |  |
| `publicado_en` | timestamptz | No |  |
| `introductorio` | boolean | Sí | Presenta la materia. La planificación lo muestra en «Qué ver antes de empezar» |

### video_calidades

Versiones de cada video. "audio" sirve para conexiones muy lentas.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `video_id` | uuid | Sí | Clave primaria, junto con `calidad`. Referencia a `videos` |
| `calidad` | text | Sí | Clave primaria, junto con `video_id`. Valores: audio, 360p, 720p |
| `clave` | text | Sí |  |
| `tipo_mime` | text | Sí |  |
| `tamano` | bigint | Sí |  |

### transcripciones

Texto de cada video con sus tiempos. La genera Whisper y su autor puede corregirla.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `video_id` | uuid | Sí | Clave primaria. Referencia a `videos` |
| `modelo` | text | Sí |  |
| `segmentos` | jsonb | Sí | Lista de {inicio, fin, texto}, en segundos |
| `corregida_por` | uuid | No | Referencia a `usuarios` |
| `corregida_en` | timestamptz | No |  |
| `creada_en` | timestamptz | Sí |  |

### materiales

Documentos PDF: guías, apuntes y ejercicios resueltos.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `autor_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `tema_id` | integer | No | Referencia a `temas` |
| `titulo` | text | Sí | De 3 a 160 caracteres |
| `descripcion` | text | Sí |  |
| `estado` | estado_contenido | Sí |  |
| `error` | text | No |  |
| `clave` | text | Sí |  |
| `nombre_archivo` | text | Sí |  |
| `tamano` | bigint | Sí |  |
| `paginas` | integer | No |  |
| `creado_en` | timestamptz | Sí |  |
| `publicado_en` | timestamptz | No |  |

### fragmentos

Trozos de transcripciones y documentos. Alimentan el buscador y el asistente de IA.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `video_id` | uuid | No | Referencia a `videos` |
| `material_id` | uuid | No | Referencia a `materiales` |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `orden` | integer | Sí |  |
| `texto` | text | Sí |  |
| `inicio_s` | real | No |  |
| `fin_s` | real | No |  |
| `pagina` | integer | No |  |
| `vector` | vector(384) | Sí | Representación numérica del significado del texto (384 dimensiones) |
| `busqueda` | tsvector | No |  |

### valoraciones

Puntaje de 1 a 5 que cada persona da a un video.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `video_id` | uuid | Sí | Clave primaria, junto con `usuario_id`. Referencia a `videos` |
| `usuario_id` | uuid | Sí | Clave primaria, junto con `video_id`. Referencia a `usuarios` |
| `puntaje` | smallint | Sí | De 1 a 5 |
| `creada_en` | timestamptz | Sí |  |

### comentarios

Comentarios en los videos, con respuestas de un nivel y, si se quiere, el segundo del video al que se refieren.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `video_id` | uuid | Sí | Referencia a `videos` |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `respuesta_a` | bigint | No | Referencia a `comentarios` |
| `texto` | text | Sí | De 1 a 2000 caracteres |
| `segundo` | real | No |  |
| `oculto` | boolean | Sí |  |
| `creado_en` | timestamptz | Sí |  |

### visualizaciones

Hasta dónde vio cada estudiante cada video, para continuar donde quedó.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `video_id` | uuid | Sí | Clave primaria, junto con `usuario_id`. Referencia a `videos` |
| `usuario_id` | uuid | Sí | Clave primaria, junto con `video_id`. Referencia a `usuarios` |
| `ultimo_segundo` | real | Sí |  |
| `completado` | boolean | Sí |  |
| `actualizada_en` | timestamptz | Sí |  |

### cursos

Cursos pregrabados: una secuencia ordenada de videos de una materia.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `autor_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `titulo` | text | Sí | De 3 a 160 caracteres |
| `descripcion` | text | Sí |  |
| `oculto` | boolean | Sí |  |
| `creado_en` | timestamptz | Sí |  |

### curso_videos

Videos de cada curso y su orden.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `curso_id` | uuid | Sí | Clave primaria, junto con `video_id`. Referencia a `cursos` |
| `video_id` | uuid | Sí | Clave primaria, junto con `curso_id`. Referencia a `videos` |
| `orden` | smallint | Sí |  |

### denuncias

Avisos de contenido incorrecto o inapropiado que revisa la administración.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Única, junto con `tipo` y `contenido_id`. Referencia a `usuarios` |
| `tipo` | tipo_contenido | Sí | Única, junto con `usuario_id` y `contenido_id` |
| `contenido_id` | text | Sí | Única, junto con `usuario_id` y `tipo` |
| `motivo` | text | Sí |  |
| `detalle` | text | Sí |  |
| `resuelta_en` | timestamptz | No |  |
| `resuelta_por` | uuid | No | Referencia a `usuarios` |
| `accion` | text | No | Valores: ocultar, descartar |
| `creada_en` | timestamptz | Sí |  |

## Tutorías

```mermaid
erDiagram
  solicitudes_tutoria {
    uuid id PK
    uuid estudiante_id FK
    integer materia_id FK
    integer tema_id FK
    text detalle
    text disponibilidad
    text estado
    uuid tutoria_id FK
  }
  tutorias {
    uuid id PK
    uuid tutor_id FK
    integer materia_id FK
    integer tema_id FK
    modalidad_tutoria modalidad
    text titulo
    text descripcion
    smallint cupo
  }
  inscripciones {
    uuid tutoria_id PK,FK
    uuid estudiante_id PK,FK
    estado_inscripcion estado
  }
  tutoria_materiales {
    uuid tutoria_id PK,FK
    uuid material_id PK,FK
  }
  pizarras {
    uuid tutoria_id PK,FK
    jsonb elementos
  }
  pizarra_archivos {
    uuid tutoria_id PK,FK
    text archivo_id PK
    text clave
    text tipo_mime
  }
  mensajes_sala {
    bigint id PK
    uuid tutoria_id FK
    uuid usuario_id FK
    text texto
  }
  grabaciones {
    uuid id PK
    uuid tutoria_id FK
    uuid subida_id FK
    estado_grabacion estado
    uuid video_id FK
  }
  subidas ||--o{ grabaciones : subida_id
  tutorias ||--o{ grabaciones : tutoria_id
  videos |o--o{ grabaciones : video_id
  tutorias ||--o{ inscripciones : tutoria_id
  usuarios ||--o{ inscripciones : estudiante_id
  tutorias ||--o{ mensajes_sala : tutoria_id
  usuarios ||--o{ mensajes_sala : usuario_id
  tutorias ||--o{ pizarra_archivos : tutoria_id
  tutorias ||--o| pizarras : tutoria_id
  materias ||--o{ solicitudes_tutoria : materia_id
  temas |o--o{ solicitudes_tutoria : tema_id
  tutorias |o--o{ solicitudes_tutoria : tutoria_id
  usuarios ||--o{ solicitudes_tutoria : estudiante_id
  materiales ||--o{ tutoria_materiales : material_id
  tutorias ||--o{ tutoria_materiales : tutoria_id
  materias ||--o{ tutorias : materia_id
  temas |o--o{ tutorias : tema_id
  usuarios ||--o{ tutorias : tutor_id
```

### solicitudes_tutoria

Pedidos de estudiantes que no encontraron un horario publicado. Cuentan como demanda.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `estudiante_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `tema_id` | integer | No | Referencia a `temas` |
| `modalidad` | modalidad_tutoria | No |  |
| `detalle` | text | Sí | De 5 a 1000 caracteres |
| `disponibilidad` | text | Sí |  |
| `estado` | text | Sí | Valores: abierta, atendida, cerrada |
| `creada_en` | timestamptz | Sí |  |
| `atendida_en` | timestamptz | No |  |
| `tutoria_id` | uuid | No | Referencia a `tutorias`. Sesión que un tutor abrió para atender la solicitud |

### tutorias

Sesiones de tutoría, en línea o presenciales, en una misma agenda.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `tutor_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `tema_id` | integer | No | Referencia a `temas` |
| `modalidad` | modalidad_tutoria | Sí |  |
| `titulo` | text | Sí | De 3 a 160 caracteres |
| `descripcion` | text | Sí |  |
| `inicio` | timestamptz | Sí |  |
| `fin` | timestamptz | Sí |  |
| `cupo` | smallint | Sí | De 1 a 200 |
| `lugar` | text | No |  |
| `estado` | estado_tutoria | Sí |  |
| `serie_id` | uuid | No | Une las sesiones que se publicaron juntas, una por semana |
| `motivo_cancelacion` | text | No |  |
| `secreto_asistencia` | text | Sí | Clave de la que se deriva el código de asistencia, que cambia cada minuto |
| `recordatorio_en` | timestamptz | No |  |
| `iniciada_en` | timestamptz | No |  |
| `finalizada_en` | timestamptz | No |  |
| `creada_en` | timestamptz | Sí |  |

### inscripciones

Inscripción, asistencia y valoración de cada estudiante en cada tutoría.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `tutoria_id` | uuid | Sí | Clave primaria, junto con `estudiante_id`. Referencia a `tutorias` |
| `estudiante_id` | uuid | Sí | Clave primaria, junto con `tutoria_id`. Referencia a `usuarios` |
| `estado` | estado_inscripcion | Sí |  |
| `creada_en` | timestamptz | Sí |  |
| `asistencia_en` | timestamptz | No |  |
| `metodo` | metodo_asistencia | No | Cómo se registró la asistencia: al entrar a la sala, con QR, con código o a mano por el tutor |
| `puntaje` | smallint | No | De 1 a 5 |
| `comentario` | text | No |  |

### tutoria_materiales

Documentos que el tutor recomienda para una tutoría.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `tutoria_id` | uuid | Sí | Clave primaria, junto con `material_id`. Referencia a `tutorias` |
| `material_id` | uuid | Sí | Clave primaria, junto con `tutoria_id`. Referencia a `materiales` |

### pizarras

Último estado de la pizarra compartida de cada tutoría en línea.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `tutoria_id` | uuid | Sí | Clave primaria. Referencia a `tutorias` |
| `elementos` | jsonb | Sí |  |
| `actualizada_en` | timestamptz | Sí |  |

### pizarra_archivos

Imágenes y ecuaciones insertadas en la pizarra.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `tutoria_id` | uuid | Sí | Clave primaria, junto con `archivo_id`. Referencia a `tutorias` |
| `archivo_id` | text | Sí | Clave primaria, junto con `tutoria_id` |
| `clave` | text | Sí |  |
| `tipo_mime` | text | Sí |  |

### mensajes_sala

Chat de la sala de cada tutoría en línea.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `tutoria_id` | uuid | Sí | Referencia a `tutorias` |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `texto` | text | Sí | De 1 a 1000 caracteres |
| `creado_en` | timestamptz | Sí |  |

### grabaciones

Grabaciones de tutorías en línea. Las ven el tutor y quienes se inscribieron.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `tutoria_id` | uuid | Sí | Referencia a `tutorias` |
| `subida_id` | uuid | Sí | Referencia a `subidas` |
| `estado` | estado_grabacion | Sí |  |
| `clave` | text | No |  |
| `duracion_s` | real | No |  |
| `tamano` | bigint | No |  |
| `video_id` | uuid | No | Referencia a `videos`. Video del catálogo, si el tutor decidió publicar la grabación |
| `error` | text | No |  |
| `iniciada_en` | timestamptz | Sí |  |
| `terminada_en` | timestamptz | No |  |

## Planificación

```mermaid
erDiagram
  planes {
    uuid id PK
    uuid usuario_id FK
    text periodo
  }
  plan_materias {
    uuid plan_id PK,FK
    integer materia_id PK,FK
  }
  plan_temas {
    uuid plan_id PK,FK
    integer tema_id PK,FK
  }
  usuarios ||--o{ planes : usuario_id
  materias ||--o{ plan_materias : materia_id
  planes ||--o{ plan_materias : plan_id
  planes ||--o{ plan_temas : plan_id
  temas ||--o{ plan_temas : tema_id
```

### planes

Materias que un estudiante piensa cursar en un período.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Única, junto con `periodo`. Referencia a `usuarios` |
| `periodo` | text | Sí | Única, junto con `usuario_id` |
| `actualizado_en` | timestamptz | Sí |  |

### plan_materias

Materias de cada plan de estudio personal.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `plan_id` | uuid | Sí | Clave primaria, junto con `materia_id`. Referencia a `planes` |
| `materia_id` | integer | Sí | Clave primaria, junto con `plan_id`. Referencia a `materias` |

### plan_temas

Temas que el estudiante quiere reforzar. Suben en la lista de recomendaciones.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `plan_id` | uuid | Sí | Clave primaria, junto con `tema_id`. Referencia a `planes` |
| `tema_id` | integer | Sí | Clave primaria, junto con `plan_id`. Referencia a `temas` |

## Asistente de IA

```mermaid
erDiagram
  conversaciones {
    uuid id PK
    uuid usuario_id FK
    integer materia_id FK
    text titulo
  }
  mensajes_asistente {
    bigint id PK
    uuid conversacion_id FK
    text rol
    text contenido
    jsonb fuentes
    text tipo
    integer materia_id FK
    uuid calificada_por FK
  }
  uso_asistente {
    bigint id PK
    uuid usuario_id FK
    integer materia_id FK
    text proveedor
    text modelo
    text tipo
    integer tokens_entrada
  }
  respuestas_reportadas {
    bigint id PK
    uuid usuario_id FK
    integer materia_id FK
    text pregunta
    text respuesta
    jsonb fuentes
    text motivo
    uuid revisada_por FK
  }
  preguntas_evaluacion {
    integer id PK
    integer materia_id FK
    text pregunta
    text respuesta_esperada
    uuid revisada_por FK
    boolean activa
  }
  rondas_evaluacion {
    integer id PK
    text proveedor
    text modelo
    integer total
    uuid iniciada_por FK
  }
  resultados_evaluacion {
    bigint id PK
    integer ronda_id FK
    integer pregunta_id FK
    text respuesta
    text tipo
    jsonb fuentes
    integer milisegundos
    uuid calificada_por FK
  }
  materias |o--o{ conversaciones : materia_id
  usuarios ||--o{ conversaciones : usuario_id
  conversaciones ||--o{ mensajes_asistente : conversacion_id
  materias |o--o{ mensajes_asistente : materia_id
  usuarios |o--o{ mensajes_asistente : calificada_por
  materias ||--o{ preguntas_evaluacion : materia_id
  usuarios |o--o{ preguntas_evaluacion : revisada_por
  materias |o--o{ respuestas_reportadas : materia_id
  usuarios |o--o{ respuestas_reportadas : revisada_por
  usuarios ||--o{ respuestas_reportadas : usuario_id
  preguntas_evaluacion ||--o{ resultados_evaluacion : pregunta_id
  rondas_evaluacion ||--o{ resultados_evaluacion : ronda_id
  usuarios |o--o{ resultados_evaluacion : calificada_por
  usuarios |o--o{ rondas_evaluacion : iniciada_por
  materias |o--o{ uso_asistente : materia_id
  usuarios ||--o{ uso_asistente : usuario_id
```

### conversaciones

Conversaciones con el asistente. Solo se guardan si el usuario lo autorizó.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | uuid | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | No | Referencia a `materias` |
| `titulo` | text | Sí |  |
| `creada_en` | timestamptz | Sí |  |
| `actualizada_en` | timestamptz | Sí |  |

### mensajes_asistente

Preguntas y respuestas de las conversaciones guardadas con autorización.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `conversacion_id` | uuid | Sí | Referencia a `conversaciones` |
| `rol` | text | Sí | Valores: estudiante, asistente |
| `contenido` | text | Sí |  |
| `fuentes` | jsonb | Sí |  |
| `tipo` | text | Sí | Valores: respuesta, sin_resultados, fragmentos |
| `materia_id` | integer | No | Referencia a `materias` |
| `calificacion` | text | No | Valores: correcta, incompleta, incorrecta. Revisión de calidad: la pone un tutor de la materia, que ve la pregunta y la respuesta sin saber de quién son |
| `calificada_por` | uuid | No | Referencia a `usuarios` |
| `calificada_en` | timestamptz | No |  |
| `creado_en` | timestamptz | Sí |  |

### uso_asistente

Una fila por pregunta, sin su texto. Sirve para el límite diario y para medir costo y tiempo.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | No | Referencia a `materias` |
| `proveedor` | text | Sí |  |
| `modelo` | text | Sí |  |
| `tipo` | text | Sí |  |
| `tokens_entrada` | integer | Sí |  |
| `tokens_salida` | integer | Sí |  |
| `costo_usd` | numeric(10,6) | Sí |  |
| `milisegundos` | integer | Sí |  |
| `creado_en` | timestamptz | Sí |  |

### respuestas_reportadas

Respuestas del asistente que un estudiante marcó como incorrectas y que revisa un tutor.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `materia_id` | integer | No | Referencia a `materias` |
| `pregunta` | text | Sí |  |
| `respuesta` | text | Sí |  |
| `fuentes` | jsonb | Sí |  |
| `motivo` | text | Sí |  |
| `dictamen` | text | No | Valores: correcta, incompleta, incorrecta |
| `correccion` | text | No |  |
| `revisada_por` | uuid | No | Referencia a `usuarios` |
| `revisada_en` | timestamptz | No |  |
| `creada_en` | timestamptz | Sí |  |

### preguntas_evaluacion

Conjunto de preguntas con respuesta revisada por tutores, para medir la exactitud del asistente.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | integer | Sí | Clave primaria |
| `materia_id` | integer | Sí | Referencia a `materias` |
| `pregunta` | text | Sí |  |
| `respuesta_esperada` | text | Sí |  |
| `revisada_por` | uuid | No | Referencia a `usuarios` |
| `revisada_en` | timestamptz | No |  |
| `activa` | boolean | Sí |  |
| `creada_en` | timestamptz | Sí |  |

### rondas_evaluacion

Rondas de evaluación: cada una hace todas las preguntas del conjunto a un modelo de lenguaje.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | integer | Sí | Clave primaria |
| `proveedor` | text | Sí |  |
| `modelo` | text | Sí |  |
| `total` | integer | Sí |  |
| `iniciada_por` | uuid | No | Referencia a `usuarios` |
| `iniciada_en` | timestamptz | Sí |  |
| `terminada_en` | timestamptz | No |  |
| `error` | text | No |  |

### resultados_evaluacion

Respuesta del asistente a cada pregunta de una ronda y calificación que le da un tutor.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `ronda_id` | integer | Sí | Única, junto con `pregunta_id`. Referencia a `rondas_evaluacion` |
| `pregunta_id` | integer | Sí | Única, junto con `ronda_id`. Referencia a `preguntas_evaluacion` |
| `respuesta` | text | Sí |  |
| `tipo` | text | Sí |  |
| `fuentes` | jsonb | Sí |  |
| `milisegundos` | integer | Sí |  |
| `costo_usd` | numeric(10,6) | Sí |  |
| `calificacion` | text | No | Valores: correcta, incompleta, incorrecta |
| `calificada_por` | uuid | No | Referencia a `usuarios` |
| `calificada_en` | timestamptz | No |  |

## Administración

```mermaid
erDiagram
  notificaciones {
    bigint id PK
    uuid usuario_id FK
    text titulo
    text cuerpo
  }
  eventos_uso {
    bigint id PK
    uuid usuario_id FK
    text tipo
    jsonb datos
  }
  respuestas_sus {
    uuid usuario_id PK,FK
    smallint respuestas
    numeric_4_1 puntaje
    text comentario
  }
  parametros {
    text clave PK
    jsonb valor
    text descripcion
    uuid actualizado_por FK
  }
  bitacora {
    bigint id PK
    uuid administrador_id FK
    text accion
    jsonb detalle
  }
  usuarios |o--o{ bitacora : administrador_id
  usuarios |o--o{ eventos_uso : usuario_id
  usuarios ||--o{ notificaciones : usuario_id
  usuarios |o--o{ parametros : actualizado_por
  usuarios ||--o| respuestas_sus : usuario_id
```

### notificaciones

Avisos dentro de la aplicación. Los importantes también salen por correo.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `usuario_id` | uuid | Sí | Referencia a `usuarios` |
| `titulo` | text | Sí |  |
| `cuerpo` | text | Sí |  |
| `enlace` | text | No |  |
| `leida_en` | timestamptz | No |  |
| `creada_en` | timestamptz | Sí |  |

### eventos_uso

Registros de uso de la plataforma para la fase de validación.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `usuario_id` | uuid | No | Referencia a `usuarios` |
| `tipo` | text | Sí |  |
| `entidad_id` | text | No |  |
| `datos` | jsonb | Sí |  |
| `creado_en` | timestamptz | Sí |  |

### respuestas_sus

Respuestas a la System Usability Scale: diez afirmaciones, puntaje de 0 a 100.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `usuario_id` | uuid | Sí | Clave primaria. Referencia a `usuarios` |
| `respuestas` | smallint[] | Sí |  |
| `puntaje` | numeric(4,1) | Sí | De 0 a 100 |
| `comentario` | text | Sí |  |
| `creada_en` | timestamptz | Sí |  |

### parametros

Reglas que la administración cambia sin tocar el código: nota mínima, límites y encuesta.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `clave` | text | Sí | Clave primaria |
| `valor` | jsonb | Sí |  |
| `descripcion` | text | Sí |  |
| `actualizado_por` | uuid | No | Referencia a `usuarios` |
| `actualizado_en` | timestamptz | Sí |  |

### bitacora

Acciones de los administradores: cambios de rol, suspensiones, aprobaciones y moderación.

| Columna | Tipo | Obligatoria | Notas |
|---|---|---|---|
| `id` | bigint | Sí | Clave primaria |
| `administrador_id` | uuid | No | Referencia a `usuarios` |
| `accion` | text | Sí |  |
| `detalle` | jsonb | Sí |  |
| `creada_en` | timestamptz | Sí |  |

## Tipos enumerados

| Tipo | Valores |
|---|---|
| `estado_contenido` | en_proceso, publicado, oculto, error |
| `estado_grabacion` | grabando, en_proceso, lista, error |
| `estado_inscripcion` | inscrito, en_espera, cancelada |
| `estado_recomendacion` | pendiente, confirmada, rechazada |
| `estado_solicitud` | pendiente, aprobada, rechazada |
| `estado_transcripcion` | pendiente, en_proceso, lista, sin_voz, error |
| `estado_tutoria` | programada, en_curso, finalizada, cancelada |
| `estado_usuario` | pendiente, activo, suspendido |
| `metodo_asistencia` | sala, qr, codigo, manual |
| `modalidad_tutoria` | en_linea, presencial |
| `proposito_subida` | video, material, grabacion |
| `rol_usuario` | estudiante, tutor, administrador |
| `tipo_codigo` | verificar_correo, restablecer_clave |
| `tipo_contenido` | video, material, comentario |
| `tipo_prelacion` | prelacion, correquisito |

<!-- fin:modelo -->
