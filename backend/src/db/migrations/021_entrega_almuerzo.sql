-- =====================================================================
-- SARA - MIGRACION 021: ENTREGA DEL ALMUERZO (ADR 029)
-- =====================================================================
-- El pago y la entrega son dos momentos distintos: de 7 a 9 am la persona
-- reserva y paga (o el instructor fía) y a las 12 pm recibe el almuerzo.
--
-- * ventas.entregado_en: cuándo se entregó el almuerzo. NULL = falta entregar.
-- * ventas.entregado_por: quién marcó la entrega (el encargado, o NULL si la
--   marcó el módulo de reconocimiento facial sin una persona detrás).
-- * ventas.metodo_verificacion (de la migración 001) guarda cómo se confirmó
--   la entrega: 'manual' mientras llega el reconocimiento facial, 'facial'
--   después.
-- Es idempotente y no borra datos.

ALTER TABLE ventas ADD COLUMN IF NOT EXISTS entregado_en TIMESTAMPTZ;
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS entregado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_ventas_entregado ON ventas (entregado_en) WHERE entregado_en IS NOT NULL;
