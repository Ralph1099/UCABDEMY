-- Agenda común de tutorías en línea y presenciales, asistencia y sala en línea.

CREATE TYPE modalidad_tutoria AS ENUM ('en_linea', 'presencial');
CREATE TYPE estado_tutoria    AS ENUM ('programada', 'en_curso', 'finalizada', 'cancelada');

CREATE TABLE solicitudes_tutoria (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estudiante_id  uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id     integer NOT NULL REFERENCES materias,
  tema_id        integer REFERENCES temas ON DELETE SET NULL,
  modalidad      modalidad_tutoria,
  detalle        text NOT NULL CHECK (length(detalle) BETWEEN 5 AND 1000),
  disponibilidad text NOT NULL DEFAULT '',
  estado         text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'atendida', 'cerrada')),
  creada_en      timestamptz NOT NULL DEFAULT now(),
  atendida_en    timestamptz
);
CREATE INDEX ON solicitudes_tutoria (materia_id, estado);
CREATE INDEX ON solicitudes_tutoria (estudiante_id);
COMMENT ON TABLE solicitudes_tutoria IS 'Pedidos de estudiantes que no encontraron un horario publicado. Cuentan como demanda.';

CREATE TABLE tutorias (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id            uuid NOT NULL REFERENCES usuarios,
  materia_id          integer NOT NULL REFERENCES materias,
  tema_id             integer REFERENCES temas ON DELETE SET NULL,
  modalidad           modalidad_tutoria NOT NULL,
  titulo              text NOT NULL CHECK (length(titulo) BETWEEN 3 AND 160),
  descripcion         text NOT NULL DEFAULT '',
  inicio              timestamptz NOT NULL,
  fin                 timestamptz NOT NULL,
  cupo                smallint NOT NULL CHECK (cupo BETWEEN 1 AND 200),
  lugar               text,
  estado              estado_tutoria NOT NULL DEFAULT 'programada',
  serie_id            uuid,
  motivo_cancelacion  text,
  secreto_asistencia  text NOT NULL,
  recordatorio_en     timestamptz,
  iniciada_en         timestamptz,
  finalizada_en       timestamptz,
  creada_en           timestamptz NOT NULL DEFAULT now(),
  CHECK (fin > inicio),
  CHECK (modalidad = 'en_linea' OR lugar IS NOT NULL),
  -- Un tutor no puede tener dos sesiones que se crucen.
  CONSTRAINT tutor_sin_cruces EXCLUDE USING gist (
    tutor_id WITH =, tstzrange(inicio, fin) WITH &&
  ) WHERE (estado IN ('programada', 'en_curso'))
);
CREATE INDEX ON tutorias (inicio);
CREATE INDEX ON tutorias (materia_id, inicio);
CREATE INDEX ON tutorias (serie_id);
COMMENT ON TABLE  tutorias IS 'Sesiones de tutoría, en línea o presenciales, en una misma agenda.';
COMMENT ON COLUMN tutorias.secreto_asistencia IS 'Clave de la que se deriva el código de asistencia, que cambia cada minuto';
COMMENT ON COLUMN tutorias.serie_id IS 'Une las sesiones que se publicaron juntas, una por semana';

ALTER TABLE solicitudes_tutoria ADD COLUMN tutoria_id uuid REFERENCES tutorias ON DELETE SET NULL;
COMMENT ON COLUMN solicitudes_tutoria.tutoria_id IS 'Sesión que un tutor abrió para atender la solicitud';

CREATE TYPE estado_inscripcion AS ENUM ('inscrito', 'en_espera', 'cancelada');
CREATE TYPE metodo_asistencia  AS ENUM ('sala', 'qr', 'codigo', 'manual');

CREATE TABLE inscripciones (
  tutoria_id      uuid NOT NULL REFERENCES tutorias ON DELETE CASCADE,
  estudiante_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  estado          estado_inscripcion NOT NULL DEFAULT 'inscrito',
  creada_en       timestamptz NOT NULL DEFAULT now(),
  asistencia_en   timestamptz,
  metodo          metodo_asistencia,
  puntaje         smallint CHECK (puntaje BETWEEN 1 AND 5),
  comentario      text,
  PRIMARY KEY (tutoria_id, estudiante_id),
  CHECK ((asistencia_en IS NULL) = (metodo IS NULL))
);
CREATE INDEX ON inscripciones (estudiante_id, creada_en DESC);
COMMENT ON TABLE  inscripciones IS 'Inscripción, asistencia y valoración de cada estudiante en cada tutoría.';
COMMENT ON COLUMN inscripciones.metodo IS 'Cómo se registró la asistencia: al entrar a la sala, con QR, con código o a mano por el tutor';

CREATE TABLE tutoria_materiales (
  tutoria_id  uuid NOT NULL REFERENCES tutorias ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES materiales ON DELETE CASCADE,
  PRIMARY KEY (tutoria_id, material_id)
);
CREATE INDEX ON tutoria_materiales (material_id);
COMMENT ON TABLE tutoria_materiales IS 'Documentos que el tutor recomienda para una tutoría.';

CREATE TABLE pizarras (
  tutoria_id      uuid PRIMARY KEY REFERENCES tutorias ON DELETE CASCADE,
  elementos       jsonb NOT NULL DEFAULT '[]',
  actualizada_en  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE pizarras IS 'Último estado de la pizarra compartida de cada tutoría en línea.';

CREATE TABLE pizarra_archivos (
  tutoria_id  uuid NOT NULL REFERENCES tutorias ON DELETE CASCADE,
  archivo_id  text NOT NULL,
  clave       text NOT NULL,
  tipo_mime   text NOT NULL,
  PRIMARY KEY (tutoria_id, archivo_id)
);
COMMENT ON TABLE pizarra_archivos IS 'Imágenes y ecuaciones insertadas en la pizarra.';

CREATE TABLE mensajes_sala (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tutoria_id  uuid NOT NULL REFERENCES tutorias ON DELETE CASCADE,
  usuario_id  uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  texto       text NOT NULL CHECK (length(texto) BETWEEN 1 AND 1000),
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON mensajes_sala (tutoria_id, id);
COMMENT ON TABLE mensajes_sala IS 'Chat de la sala de cada tutoría en línea.';

CREATE TYPE estado_grabacion AS ENUM ('grabando', 'en_proceso', 'lista', 'error');

CREATE TABLE grabaciones (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutoria_id   uuid NOT NULL REFERENCES tutorias ON DELETE CASCADE,
  subida_id    uuid NOT NULL REFERENCES subidas ON DELETE CASCADE,
  estado       estado_grabacion NOT NULL DEFAULT 'grabando',
  clave        text,
  duracion_s   real,
  tamano       bigint,
  video_id     uuid REFERENCES videos ON DELETE SET NULL,
  error        text,
  iniciada_en  timestamptz NOT NULL DEFAULT now(),
  terminada_en timestamptz
);
CREATE INDEX ON grabaciones (tutoria_id);
COMMENT ON TABLE  grabaciones IS 'Grabaciones de tutorías en línea. Las ven el tutor y quienes se inscribieron.';
COMMENT ON COLUMN grabaciones.video_id IS 'Video del catálogo, si el tutor decidió publicar la grabación';
