-- Módulo de perfiles y roles: cuentas, sesiones y verificación de tutores.

CREATE TYPE rol_usuario    AS ENUM ('estudiante', 'tutor', 'administrador');
CREATE TYPE estado_usuario AS ENUM ('pendiente', 'activo', 'suspendido');

CREATE TABLE usuarios (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre            text NOT NULL,
  apellido          text NOT NULL,
  correo            citext NOT NULL UNIQUE,
  clave_hash        text NOT NULL,
  rol               rol_usuario NOT NULL DEFAULT 'estudiante',
  estado            estado_usuario NOT NULL DEFAULT 'pendiente',
  carrera_id        integer REFERENCES carreras ON DELETE SET NULL,
  semestre          smallint CHECK (semestre BETWEEN 1 AND 12),
  biografia         text NOT NULL DEFAULT '',
  foto_clave        text,
  guarda_conversaciones  boolean,
  consentimiento_en      timestamptz,
  creado_en         timestamptz NOT NULL DEFAULT now(),
  ultimo_acceso_en  timestamptz
);
CREATE INDEX ON usuarios (rol);
COMMENT ON TABLE  usuarios IS 'Cuentas. El estado pasa de pendiente a activo cuando se verifica el correo institucional.';
COMMENT ON COLUMN usuarios.guarda_conversaciones IS 'Autorización para guardar las conversaciones con el asistente. NULL: todavía no ha respondido';

CREATE TABLE sesiones (
  token_hash  text PRIMARY KEY,
  usuario_id  uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  creada_en   timestamptz NOT NULL DEFAULT now(),
  expira_en   timestamptz NOT NULL,
  agente      text
);
CREATE INDEX ON sesiones (usuario_id);
CREATE INDEX ON sesiones (expira_en);
COMMENT ON TABLE sesiones IS 'Sesiones abiertas. Solo se guarda el hash del token que lleva la cookie.';

CREATE TYPE tipo_codigo AS ENUM ('verificar_correo', 'restablecer_clave');

CREATE TABLE codigos_correo (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  tipo         tipo_codigo NOT NULL,
  codigo_hash  text NOT NULL,
  intentos     smallint NOT NULL DEFAULT 0,
  expira_en    timestamptz NOT NULL,
  usado_en     timestamptz,
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON codigos_correo (usuario_id, tipo);
COMMENT ON TABLE codigos_correo IS 'Códigos de seis dígitos que se envían por correo.';

CREATE TABLE materias_aprobadas (
  usuario_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id     integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  registrada_en  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, materia_id)
);
COMMENT ON TABLE materias_aprobadas IS 'Materias aprobadas que registra cada estudiante. No hay conexión con Control de Estudios.';

CREATE TABLE inducciones (
  usuario_id     uuid PRIMARY KEY REFERENCES usuarios ON DELETE CASCADE,
  aciertos       smallint NOT NULL,
  completada_en  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE inducciones IS 'Inducción breve para tutores, completada.';

CREATE TYPE estado_recomendacion AS ENUM ('pendiente', 'confirmada', 'rechazada');
CREATE TYPE estado_solicitud     AS ENUM ('pendiente', 'aprobada', 'rechazada');

CREATE TABLE solicitudes_tutor (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id               uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id               integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  nota                     numeric(4,1) NOT NULL CHECK (nota BETWEEN 0 AND 20),
  motivacion               text NOT NULL DEFAULT '',
  constancia_clave         text,
  profesor_nombre          text NOT NULL,
  profesor_correo          citext NOT NULL,
  recomendacion            estado_recomendacion NOT NULL DEFAULT 'pendiente',
  recomendacion_token_hash text UNIQUE,
  recomendacion_comentario text,
  recomendacion_en         timestamptz,
  estado                   estado_solicitud NOT NULL DEFAULT 'pendiente',
  motivo_rechazo           text,
  revisada_por             uuid REFERENCES usuarios ON DELETE SET NULL,
  revisada_en              timestamptz,
  creada_en                timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX una_solicitud_pendiente ON solicitudes_tutor (usuario_id, materia_id) WHERE estado = 'pendiente';
CREATE INDEX ON solicitudes_tutor (estado, creada_en);
COMMENT ON TABLE solicitudes_tutor IS 'Solicitudes para ser tutor de una materia, con sus tres requisitos: nota, recomendación e inducción.';

CREATE TABLE tutor_materias (
  usuario_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  materia_id     integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  verificado_en  timestamptz NOT NULL DEFAULT now(),
  verificado_por uuid REFERENCES usuarios ON DELETE SET NULL,
  PRIMARY KEY (usuario_id, materia_id)
);
CREATE INDEX ON tutor_materias (materia_id);
COMMENT ON TABLE tutor_materias IS 'Materias en las que un tutor está verificado. La verificación es por materia.';
