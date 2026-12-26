-- Videos introductorios: los que conviene ver antes de que empiece la materia.
ALTER TABLE videos ADD COLUMN introductorio boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN videos.introductorio IS 'Presenta la materia. La planificación lo muestra en «Qué ver antes de empezar»';
