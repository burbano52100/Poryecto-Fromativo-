-- =====================================================================
-- SARA - MIGRACION 022: VISITAS CANCELADAS (ADR 032)
-- =====================================================================
-- El encargado puede cancelar una visita institucional que todavía está
-- programada (la institución avisó que no viene, cambió la fecha, etc.).
-- El valor 'cancelada' ya existe en estado_visita desde la migración 001;
-- se asegura por si la base viene de otra versión. Se guarda cuándo se
-- canceló, quién la canceló y el motivo, que es obligatorio.
-- Es idempotente y no borra datos.

ALTER TYPE estado_visita ADD VALUE IF NOT EXISTS 'cancelada';

ALTER TABLE visitas_institucionales ADD COLUMN IF NOT EXISTS fecha_hora_cancelada TIMESTAMPTZ;
ALTER TABLE visitas_institucionales
  ADD COLUMN IF NOT EXISTS cancelada_por UUID REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE visitas_institucionales ADD COLUMN IF NOT EXISTS motivo_cancelacion TEXT;

DO $$ BEGIN
  ALTER TABLE visitas_institucionales
    ADD CONSTRAINT chk_visita_motivo_cancelacion
    CHECK (motivo_cancelacion IS NULL OR (BTRIM(motivo_cancelacion) <> '' AND CHAR_LENGTH(motivo_cancelacion) <= 300));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
