-- Módulo de videos y cursos: contenido, transcripciones y fragmentos indexados.

CREATE TYPE proposito_subida AS ENUM ('video', 'material', 'grabacion');

CREATE TABLE subidas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  proposito      proposito_subida NOT NULL,
  clave          text NOT NULL UNIQUE,
  id_multiparte  text NOT NULL,
  nombre_archivo text NOT NULL,
  tipo_mime      text NOT NULL,
  tamano         bigint,
  partes         jsonb NOT NULL DEFAULT '[]',
  completada_en  timestamptz,
  creada_en      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON subidas (creada_en) WHERE completada_en IS NULL;
COMMENT ON TABLE  subidas IS 'Cargas por partes en curso. Si la conexión se corta, la carga sigue desde la última parte recibida.';
COMMENT ON COLUMN subidas.id_multiparte IS 'Identificador de la carga multiparte en el almacenamiento de objetos';

CREATE TYPE estado_contenido     AS ENUM ('en_proceso', 'publicado', 'oculto', 'error');
CREATE TYPE estado_transcripcion AS ENUM ('pendiente', 'en_proceso', 'lista', 'sin_voz', 'error');

CREATE TABLE videos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  autor_id          uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id        integer NOT NULL REFERENCES materias,
  tema_id           integer REFERENCES temas ON DELETE SET NULL,
  titulo            text NOT NULL CHECK (length(titulo) BETWEEN 3 AND 160),
  descripcion       text NOT NULL DEFAULT '',
  estado            estado_contenido NOT NULL DEFAULT 'en_proceso',
  progreso          smallint NOT NULL DEFAULT 0 CHECK (progreso BETWEEN 0 AND 100),
  error             text,
  transcripcion     estado_transcripcion NOT NULL DEFAULT 'pendiente',
  duracion_s        real,
  clave_original    text NOT NULL,
  clave_miniatura   text,
  vistas            integer NOT NULL DEFAULT 0,
  busqueda          tsvector,
  creado_en         timestamptz NOT NULL DEFAULT now(),
  publicado_en      timestamptz
);
CREATE INDEX ON videos (materia_id, estado);
CREATE INDEX ON videos (tema_id);
CREATE INDEX ON videos (autor_id);
CREATE INDEX ON videos USING gin (busqueda);
COMMENT ON TABLE videos IS 'Videos educativos. Se publican al terminar la conversión; la transcripción continúa después.';

-- El texto de búsqueda combina título, materia, tema y descripción, con ese orden de importancia.
CREATE FUNCTION videos_actualizar_busqueda() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.busqueda :=
    setweight(to_tsvector('espanol', NEW.titulo), 'A') ||
    setweight(to_tsvector('espanol', coalesce((SELECT nombre FROM materias WHERE id = NEW.materia_id), '') || ' ' ||
                                     coalesce((SELECT nombre FROM temas WHERE id = NEW.tema_id), '')), 'B') ||
    setweight(to_tsvector('espanol', NEW.descripcion), 'C');
  RETURN NEW;
END $$;
CREATE TRIGGER videos_busqueda BEFORE INSERT OR UPDATE OF titulo, descripcion, materia_id, tema_id
  ON videos FOR EACH ROW EXECUTE FUNCTION videos_actualizar_busqueda();

CREATE TABLE video_calidades (
  video_id   uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
  calidad    text NOT NULL CHECK (calidad IN ('audio', '360p', '720p')),
  clave      text NOT NULL,
  tipo_mime  text NOT NULL,
  tamano     bigint NOT NULL,
  PRIMARY KEY (video_id, calidad)
);
COMMENT ON TABLE video_calidades IS 'Versiones de cada video. "audio" sirve para conexiones muy lentas.';

CREATE TABLE transcripciones (
  video_id    uuid PRIMARY KEY REFERENCES videos ON DELETE CASCADE,
  modelo      text NOT NULL,
  segmentos   jsonb NOT NULL,
  corregida_por uuid REFERENCES usuarios ON DELETE SET NULL,
  corregida_en  timestamptz,
  creada_en   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE transcripciones IS 'Texto de cada video con sus tiempos. La genera Whisper y su autor puede corregirla.';
COMMENT ON COLUMN transcripciones.segmentos IS 'Lista de {inicio, fin, texto}, en segundos';

CREATE TABLE materiales (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  autor_id        uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id      integer NOT NULL REFERENCES materias,
  tema_id         integer REFERENCES temas ON DELETE SET NULL,
  titulo          text NOT NULL CHECK (length(titulo) BETWEEN 3 AND 160),
  descripcion     text NOT NULL DEFAULT '',
  estado          estado_contenido NOT NULL DEFAULT 'en_proceso',
  error           text,
  clave           text NOT NULL,
  nombre_archivo  text NOT NULL,
  tamano          bigint NOT NULL,
  paginas         integer,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  publicado_en    timestamptz
);
CREATE INDEX ON materiales (materia_id, estado);
CREATE INDEX ON materiales (autor_id);
COMMENT ON TABLE materiales IS 'Documentos PDF: guías, apuntes y ejercicios resueltos.';

CREATE TABLE fragmentos (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  video_id     uuid REFERENCES videos ON DELETE CASCADE,
  material_id  uuid REFERENCES materiales ON DELETE CASCADE,
  materia_id   integer NOT NULL REFERENCES materias,
  orden        integer NOT NULL,
  texto        text NOT NULL,
  inicio_s     real,
  fin_s        real,
  pagina       integer,
  vector       vector(384) NOT NULL,
  busqueda     tsvector GENERATED ALWAYS AS (to_tsvector('espanol'::regconfig, texto)) STORED,
  CHECK (num_nonnulls(video_id, material_id) = 1),
  CHECK ((video_id IS NOT NULL AND inicio_s IS NOT NULL) OR (material_id IS NOT NULL AND pagina IS NOT NULL))
);
CREATE INDEX ON fragmentos (video_id, orden);
CREATE INDEX ON fragmentos (material_id, orden);
CREATE INDEX ON fragmentos (materia_id);
CREATE INDEX ON fragmentos USING gin (busqueda);
CREATE INDEX ON fragmentos USING hnsw (vector vector_cosine_ops);
COMMENT ON TABLE  fragmentos IS 'Trozos de transcripciones y documentos. Alimentan el buscador y el asistente de IA.';
COMMENT ON COLUMN fragmentos.vector IS 'Representación numérica del significado del texto (384 dimensiones)';

CREATE TABLE valoraciones (
  video_id    uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
  usuario_id  uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  puntaje     smallint NOT NULL CHECK (puntaje BETWEEN 1 AND 5),
  creada_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, usuario_id)
);
COMMENT ON TABLE valoraciones IS 'Puntaje de 1 a 5 que cada persona da a un video.';

-- La valoración ponderada parte de cinco votos de 3,5 para que un video con un solo
-- voto de 5 no quede por encima de uno con treinta votos y promedio de 4,8.
CREATE VIEW valoracion_videos AS
SELECT v.id AS video_id,
       count(r.puntaje)::integer                                             AS cantidad,
       avg(r.puntaje)::float8                                                AS promedio,
       ((5 * 3.5 + coalesce(sum(r.puntaje), 0)) / (5 + count(r.puntaje)))::float8 AS ponderada
FROM videos v
LEFT JOIN valoraciones r ON r.video_id = v.id
GROUP BY v.id;

CREATE TABLE comentarios (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  video_id     uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
  usuario_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  respuesta_a  bigint REFERENCES comentarios ON DELETE CASCADE,
  texto        text NOT NULL CHECK (length(texto) BETWEEN 1 AND 2000),
  segundo      real,
  oculto       boolean NOT NULL DEFAULT false,
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON comentarios (video_id, creado_en);
COMMENT ON TABLE comentarios IS 'Comentarios en los videos, con respuestas de un nivel y, si se quiere, el segundo del video al que se refieren.';

CREATE TABLE visualizaciones (
  video_id         uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
  usuario_id       uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  ultimo_segundo   real NOT NULL DEFAULT 0,
  completado       boolean NOT NULL DEFAULT false,
  actualizada_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, usuario_id)
);
CREATE INDEX ON visualizaciones (usuario_id, actualizada_en DESC);
COMMENT ON TABLE visualizaciones IS 'Hasta dónde vio cada estudiante cada video, para continuar donde quedó.';

CREATE TABLE cursos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  autor_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id   integer NOT NULL REFERENCES materias,
  titulo       text NOT NULL CHECK (length(titulo) BETWEEN 3 AND 160),
  descripcion  text NOT NULL DEFAULT '',
  oculto       boolean NOT NULL DEFAULT false,
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON cursos (materia_id);
COMMENT ON TABLE cursos IS 'Cursos pregrabados: una secuencia ordenada de videos de una materia.';

CREATE TABLE curso_videos (
  curso_id  uuid NOT NULL REFERENCES cursos ON DELETE CASCADE,
  video_id  uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
  orden     smallint NOT NULL,
  PRIMARY KEY (curso_id, video_id)
);
CREATE INDEX ON curso_videos (video_id);
COMMENT ON TABLE curso_videos IS 'Videos de cada curso y su orden.';

CREATE TYPE tipo_contenido AS ENUM ('video', 'material', 'comentario');

CREATE TABLE denuncias (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  tipo         tipo_contenido NOT NULL,
  contenido_id text NOT NULL,
  motivo       text NOT NULL,
  detalle      text NOT NULL DEFAULT '',
  resuelta_en  timestamptz,
  resuelta_por uuid REFERENCES usuarios ON DELETE SET NULL,
  accion       text CHECK (accion IN ('ocultar', 'descartar')),
  creada_en    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, tipo, contenido_id)
);
CREATE INDEX ON denuncias (creada_en) WHERE resuelta_en IS NULL;
COMMENT ON TABLE denuncias IS 'Avisos de contenido incorrecto o inapropiado que revisa la administración.';
