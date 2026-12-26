-- Notificaciones, registros de uso, escala SUS y parámetros del sistema.

CREATE TABLE notificaciones (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  titulo      text NOT NULL,
  cuerpo      text NOT NULL DEFAULT '',
  enlace      text,
  leida_en    timestamptz,
  creada_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notificaciones (usuario_id, id DESC);
COMMENT ON TABLE notificaciones IS 'Avisos dentro de la aplicación. Los importantes también salen por correo.';

CREATE TABLE eventos_uso (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  uuid REFERENCES usuarios ON DELETE SET NULL,
  tipo        text NOT NULL,
  entidad_id  text,
  datos       jsonb NOT NULL DEFAULT '{}',
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON eventos_uso (tipo, creado_en);
CREATE INDEX ON eventos_uso (usuario_id, creado_en);
COMMENT ON TABLE eventos_uso IS 'Registros de uso de la plataforma para la fase de validación.';

CREATE TABLE respuestas_sus (
  usuario_id  uuid PRIMARY KEY REFERENCES usuarios ON DELETE CASCADE,
  respuestas  smallint[] NOT NULL CHECK (array_length(respuestas, 1) = 10),
  puntaje     numeric(4,1) NOT NULL CHECK (puntaje BETWEEN 0 AND 100),
  comentario  text NOT NULL DEFAULT '',
  creada_en   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE respuestas_sus IS 'Respuestas a la System Usability Scale: diez afirmaciones, puntaje de 0 a 100.';

CREATE TABLE parametros (
  clave            text PRIMARY KEY,
  valor            jsonb NOT NULL,
  descripcion      text NOT NULL,
  actualizado_por  uuid REFERENCES usuarios ON DELETE SET NULL,
  actualizado_en   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE parametros IS 'Reglas que la administración cambia sin tocar el código: nota mínima, límites y encuesta.';
INSERT INTO parametros (clave, valor, descripcion) VALUES
  ('nota_minima_tutor',          '15',    'Nota mínima (0 a 20) en la materia para solicitar ser tutor'),
  ('preguntas_diarias',          '30',    'Preguntas al asistente que puede hacer cada usuario por día'),
  ('encuesta_sus_abierta',       'false', 'Muestra la encuesta de usabilidad a estudiantes y tutores'),
  ('espacio_por_persona_gb',     '5',     'Espacio que pueden ocupar los videos y documentos de cada persona, en GB. No cuenta las grabaciones'),
  ('cupo_maximo_en_linea',       '8',     'Cupo máximo de una tutoría en línea. Con más personas la videollamada directa entre navegadores se vuelve pesada');

CREATE TABLE bitacora (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  administrador_id  uuid REFERENCES usuarios ON DELETE SET NULL,
  accion            text NOT NULL,
  detalle           jsonb NOT NULL DEFAULT '{}',
  creada_en         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE bitacora IS 'Acciones de los administradores: cambios de rol, suspensiones, aprobaciones y moderación.';
