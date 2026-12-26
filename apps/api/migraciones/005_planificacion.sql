-- Módulo de planificación académica.

CREATE TABLE planes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id      uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  periodo         text NOT NULL,
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, periodo)
);
COMMENT ON TABLE planes IS 'Materias que un estudiante piensa cursar en un período.';

CREATE TABLE plan_materias (
  plan_id     uuid NOT NULL REFERENCES planes ON DELETE CASCADE,
  materia_id  integer NOT NULL REFERENCES materias ON DELETE CASCADE,
  PRIMARY KEY (plan_id, materia_id)
);
COMMENT ON TABLE plan_materias IS 'Materias de cada plan de estudio personal.';

CREATE TABLE plan_temas (
  plan_id  uuid NOT NULL REFERENCES planes ON DELETE CASCADE,
  tema_id  integer NOT NULL REFERENCES temas ON DELETE CASCADE,
  PRIMARY KEY (plan_id, tema_id)
);
COMMENT ON TABLE plan_temas IS 'Temas que el estudiante quiere reforzar. Suben en la lista de recomendaciones.';
