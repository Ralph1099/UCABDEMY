-- Módulo del asistente de IA: conversaciones, límites, revisión y evaluación de exactitud.

CREATE TABLE conversaciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id  integer REFERENCES materias ON DELETE SET NULL,
  titulo      text NOT NULL,
  creada_en   timestamptz NOT NULL DEFAULT now(),
  actualizada_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON conversaciones (usuario_id, actualizada_en DESC);
COMMENT ON TABLE conversaciones IS 'Conversaciones con el asistente. Solo se guardan si el usuario lo autorizó.';

CREATE TABLE mensajes_asistente (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversacion_id  uuid NOT NULL REFERENCES conversaciones ON DELETE CASCADE,
  rol              text NOT NULL CHECK (rol IN ('estudiante', 'asistente')),
  contenido        text NOT NULL,
  fuentes          jsonb NOT NULL DEFAULT '[]',
  tipo             text NOT NULL DEFAULT 'respuesta' CHECK (tipo IN ('respuesta', 'sin_resultados', 'fragmentos')),
  materia_id       integer REFERENCES materias ON DELETE SET NULL,
  calificacion     text CHECK (calificacion IN ('correcta', 'incompleta', 'incorrecta')),
  calificada_por   uuid REFERENCES usuarios ON DELETE SET NULL,
  calificada_en    timestamptz,
  creado_en        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON mensajes_asistente (conversacion_id, id);
CREATE INDEX ON mensajes_asistente (materia_id, creado_en) WHERE rol = 'asistente';
COMMENT ON TABLE mensajes_asistente IS 'Preguntas y respuestas de las conversaciones guardadas con autorización.';
COMMENT ON COLUMN mensajes_asistente.calificacion IS 'Revisión de calidad: la pone un tutor de la materia, que ve la pregunta y la respuesta sin saber de quién son.';

CREATE TABLE uso_asistente (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id      uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id      integer REFERENCES materias ON DELETE SET NULL,
  proveedor       text NOT NULL,
  modelo          text NOT NULL,
  tipo            text NOT NULL,
  tokens_entrada  integer NOT NULL DEFAULT 0,
  tokens_salida   integer NOT NULL DEFAULT 0,
  costo_usd       numeric(10,6) NOT NULL DEFAULT 0,
  milisegundos    integer NOT NULL DEFAULT 0,
  creado_en       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON uso_asistente (usuario_id, creado_en);
COMMENT ON TABLE uso_asistente IS 'Una fila por pregunta, sin su texto. Sirve para el límite diario y para medir costo y tiempo.';

CREATE TABLE respuestas_reportadas (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id   integer REFERENCES materias ON DELETE SET NULL,
  pregunta     text NOT NULL,
  respuesta    text NOT NULL,
  fuentes      jsonb NOT NULL DEFAULT '[]',
  motivo       text NOT NULL DEFAULT '',
  dictamen     text CHECK (dictamen IN ('correcta', 'incompleta', 'incorrecta')),
  correccion   text,
  revisada_por uuid REFERENCES usuarios ON DELETE SET NULL,
  revisada_en  timestamptz,
  creada_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON respuestas_reportadas (creada_en) WHERE revisada_en IS NULL;
COMMENT ON TABLE respuestas_reportadas IS 'Respuestas del asistente que un estudiante marcó como incorrectas y que revisa un tutor.';

CREATE TABLE preguntas_evaluacion (
  id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  materia_id          integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  pregunta            text NOT NULL,
  respuesta_esperada  text NOT NULL,
  revisada_por        uuid REFERENCES usuarios ON DELETE SET NULL,
  revisada_en         timestamptz,
  activa              boolean NOT NULL DEFAULT true,
  creada_en           timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE preguntas_evaluacion IS 'Conjunto de preguntas con respuesta revisada por tutores, para medir la exactitud del asistente.';

CREATE TABLE rondas_evaluacion (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proveedor     text NOT NULL,
  modelo        text NOT NULL,
  total         integer NOT NULL,
  iniciada_por  uuid REFERENCES usuarios ON DELETE SET NULL,
  iniciada_en   timestamptz NOT NULL DEFAULT now(),
  terminada_en  timestamptz,
  error         text
);
COMMENT ON TABLE rondas_evaluacion IS 'Rondas de evaluación: cada una hace todas las preguntas del conjunto a un modelo de lenguaje.';

CREATE TABLE resultados_evaluacion (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ronda_id      integer NOT NULL REFERENCES rondas_evaluacion ON DELETE CASCADE,
  pregunta_id     integer NOT NULL REFERENCES preguntas_evaluacion ON DELETE CASCADE,
  respuesta       text NOT NULL,
  tipo            text NOT NULL,
  fuentes         jsonb NOT NULL DEFAULT '[]',
  milisegundos    integer NOT NULL,
  costo_usd       numeric(10,6) NOT NULL DEFAULT 0,
  calificacion    text CHECK (calificacion IN ('correcta', 'incompleta', 'incorrecta')),
  calificada_por  uuid REFERENCES usuarios ON DELETE SET NULL,
  calificada_en   timestamptz,
  UNIQUE (ronda_id, pregunta_id)
);
COMMENT ON TABLE resultados_evaluacion IS 'Respuesta del asistente a cada pregunta de una ronda y calificación que le da un tutor.';
