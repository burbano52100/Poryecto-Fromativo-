import type pg from 'pg';
import { pool } from '../db/index.js';
import { crearAlerta } from './alertas.service.js';
import { DIAS_AVISO_VENCIMIENTO } from './inventario.service.js';

/**
 * Avisos del inventario (ADR 034): materiales vencidos, por vencer y en el stock mínimo o por debajo.
 * La lista se calcula al consultarla, así siempre muestra cómo está la bodega ahora. Además, cada
 * vencimiento deja una alerta para el encargado (una sola por material y fecha).
 */
type Queryable = Pick<pg.PoolClient, 'query'>;

export type TipoAvisoInventario = 'vencido' | 'por_vencer' | 'bajo_minimo';

export interface AvisoInventario {
  tipo: TipoAvisoInventario;
  material_id: string;
  material: string;
  unidad: string;
  stock: number;
  stock_minimo: number;
  /** YYYY-MM-DD, solo en vencido y por_vencer. */
  fecha_vencimiento: string | null;
  /** Días que faltan para vencer (negativo si ya venció), solo en vencido y por_vencer. */
  dias: number | null;
}

const HOY = "(NOW() AT TIME ZONE 'America/Bogota')::date";

/**
 * Materiales activos que necesitan atención. Un material vencido o por vencer sin stock no avisa
 * (no hay nada que usar o retirar). Orden: vencidos, por vencer (el más próximo primero) y bajo mínimo.
 */
export async function listarAvisosInventario(db: Queryable = pool): Promise<AvisoInventario[]> {
  const res = await db.query<AvisoInventario>(
    `SELECT tipo, material_id, material, unidad, stock, stock_minimo, fecha_vencimiento, dias
     FROM (
       SELECT CASE WHEN m.fecha_vencimiento < ${HOY} THEN 'vencido' ELSE 'por_vencer' END AS tipo,
              m.id AS material_id, m.nombre AS material, m.unidad_medida AS unidad,
              m.stock_actual::float8 AS stock, m.stock_minimo::float8 AS stock_minimo,
              TO_CHAR(m.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
              (m.fecha_vencimiento - ${HOY})::int AS dias,
              CASE WHEN m.fecha_vencimiento < ${HOY} THEN 0 ELSE 1 END AS orden
       FROM materiales m
       WHERE m.activo = true AND m.stock_actual > 0 AND m.fecha_vencimiento IS NOT NULL
         AND m.fecha_vencimiento <= ${HOY} + ${DIAS_AVISO_VENCIMIENTO}
       UNION ALL
       SELECT 'bajo_minimo', m.id, m.nombre, m.unidad_medida,
              m.stock_actual::float8, m.stock_minimo::float8, NULL, NULL, 2
       FROM materiales m
       WHERE m.activo = true AND m.stock_minimo > 0 AND m.stock_actual <= m.stock_minimo
     ) avisos
     ORDER BY orden, dias NULLS LAST, stock / NULLIF(stock_minimo, 0) NULLS LAST, material;`
  );
  return res.rows;
}

/**
 * Crea una alerta por cada material vencido o por vencer que todavía no la tenga para esa fecha de
 * vencimiento y ese estado. La corre el servidor al arrancar y cada hora. Devuelve cuántas creó.
 */
export async function revisarVencimientos(db: Queryable = pool): Promise<number> {
  const avisos = (await listarAvisosInventario(db)).filter((a) => a.tipo !== 'bajo_minimo');
  let creadas = 0;
  for (const aviso of avisos) {
    const clave = `vencimiento:${aviso.material_id}:${aviso.fecha_vencimiento}:${aviso.tipo}`;
    const existe = await db.query("SELECT 1 FROM alertas WHERE datos->>'clave' = $1 LIMIT 1;", [clave]);
    if (existe.rowCount) continue;
    const cantidad = `${aviso.stock} ${aviso.unidad}`;
    const mensaje =
      aviso.tipo === 'vencido'
        ? `${aviso.material} venció el ${aviso.fecha_vencimiento} y quedan ${cantidad}. Retíralo y regístralo como merma.`
        : aviso.dias === 0
          ? `${aviso.material} vence hoy. Quedan ${cantidad}.`
          : `${aviso.material} vence en ${aviso.dias} día(s), el ${aviso.fecha_vencimiento}. Quedan ${cantidad}.`;
    await crearAlerta(
      aviso.tipo === 'vencido' ? 'material_vencido' : 'material_por_vencer',
      mensaje,
      { clave, materialId: aviso.material_id, fechaVencimiento: aviso.fecha_vencimiento },
      db
    );
    creadas += 1;
  }
  return creadas;
}
