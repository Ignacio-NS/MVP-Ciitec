-- Migración idempotente (HU-002): resolución de inconsistencias por el Comandante.
--   1) acción de auditoría RESOLUCION_INCONSISTENCIA,
--   2) quién resolvió cada inconsistencia, cuándo y con qué nota.
--
-- `db/schema.sql` solo corre al crear el volumen; para bases ya existentes:
--   docker compose exec -T db psql -U $DB_USER -d $DB_NAME < db/migrations/005_resolucion_inconsistencias.sql
--
-- OBLIGATORIA: sin ella fallan la consulta de inconsistencias y la aprobación.

ALTER TYPE accion_audit ADD VALUE IF NOT EXISTS 'RESOLUCION_INCONSISTENCIA';

ALTER TABLE inconsistencias ADD COLUMN IF NOT EXISTS resuelto_por    UUID REFERENCES usuarios(id);
ALTER TABLE inconsistencias ADD COLUMN IF NOT EXISTS resuelto_en     TIMESTAMPTZ;
ALTER TABLE inconsistencias ADD COLUMN IF NOT EXISTS nota_resolucion TEXT;
