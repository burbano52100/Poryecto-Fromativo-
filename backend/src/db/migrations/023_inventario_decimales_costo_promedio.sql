-- =====================================================================
-- SARA - MIGRACION 023: INVENTARIO CON 3 DECIMALES Y COSTO PROMEDIO (ADR 034)
-- =====================================================================
-- * materiales.stock_actual y stock_minimo pasan de NUMERIC(12,2) a
--   NUMERIC(12,3), igual que el kardex, las mermas y los ingredientes de
--   las recetas. Así 0,125 kg de una receta se descuenta completo y no se
--   redondea a 0,13. Ampliar la escala no cambia ningún valor guardado.
-- * movimientos_kardex.costo_unitario: lo que costó cada unidad de una
--   entrada (la compra), y costo_promedio: el costo del material después
--   del movimiento (promedio ponderado). NULL en los movimientos viejos.
-- Es idempotente y no borra datos.

ALTER TABLE materiales ALTER COLUMN stock_actual TYPE NUMERIC(12,3);
ALTER TABLE materiales ALTER COLUMN stock_minimo TYPE NUMERIC(12,3);

ALTER TABLE movimientos_kardex ADD COLUMN IF NOT EXISTS costo_unitario NUMERIC(12,2);
ALTER TABLE movimientos_kardex ADD COLUMN IF NOT EXISTS costo_promedio NUMERIC(12,2);
