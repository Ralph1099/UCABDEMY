-- Catálogo compartido por los seis módulos: carreras, materias, prelaciones y temas.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS citext;

-- Búsqueda en español que no distingue acentos: "integración" e "integracion" coinciden.
CREATE TEXT SEARCH CONFIGURATION espanol (COPY = pg_catalog.spanish);
ALTER TEXT SEARCH CONFIGURATION espanol
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, spanish_stem;

CREATE TABLE carreras (
  id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre  text NOT NULL,
  plan    text NOT NULL DEFAULT '',
  activa  boolean NOT NULL DEFAULT true,
  UNIQUE (nombre, plan)
);
COMMENT ON TABLE  carreras IS 'Carreras de la universidad. Una carrera con dos planes vigentes ocupa dos filas.';
COMMENT ON COLUMN carreras.plan IS 'Identificación del plan de estudios, por ejemplo "Plan 2023"';

CREATE TABLE materias (
  id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo  text NOT NULL UNIQUE,
  nombre  text NOT NULL,
  activa  boolean NOT NULL DEFAULT true
);
COMMENT ON TABLE materias IS 'Materias. Una misma materia puede pertenecer a varias carreras.';

CREATE TABLE carrera_materias (
  carrera_id        integer NOT NULL REFERENCES carreras ON DELETE CASCADE,
  materia_id        integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  semestre          smallint NOT NULL CHECK (semestre BETWEEN 1 AND 12),
  unidades_credito  smallint NOT NULL DEFAULT 0 CHECK (unidades_credito >= 0),
  uc_requeridas     smallint CHECK (uc_requeridas > 0),
  PRIMARY KEY (carrera_id, materia_id)
);
CREATE INDEX ON carrera_materias (materia_id);
COMMENT ON TABLE  carrera_materias IS 'Plan de estudios: en qué semestre se cursa cada materia en cada carrera.';
COMMENT ON COLUMN carrera_materias.uc_requeridas IS 'Unidades de crédito aprobadas que exige la materia, cuando la prelación es por créditos';

CREATE TYPE tipo_prelacion AS ENUM ('prelacion', 'correquisito');

CREATE TABLE prelaciones (
  carrera_id    integer NOT NULL,
  materia_id    integer NOT NULL,
  requisito_id  integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  tipo          tipo_prelacion NOT NULL DEFAULT 'prelacion',
  PRIMARY KEY (carrera_id, materia_id, requisito_id),
  FOREIGN KEY (carrera_id, materia_id) REFERENCES carrera_materias ON DELETE CASCADE,
  CHECK (materia_id <> requisito_id)
);
CREATE INDEX ON prelaciones (requisito_id);
COMMENT ON TABLE prelaciones IS 'Materias que hay que aprobar antes (prelación) o cursar a la vez (correquisito).';

CREATE TABLE temas (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  materia_id  integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  nombre      text NOT NULL,
  orden       smallint NOT NULL DEFAULT 0,
  UNIQUE (materia_id, nombre)
);
COMMENT ON TABLE temas IS 'Temas en que se divide una materia.';
