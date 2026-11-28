import type pg from 'pg';
import { AppError } from '../middleware/error.middleware.js';
import type { AuthenticatedUser } from '../middleware/auth.middleware.js';
import { registrarAuditoria } from './auditoria.service.js';
import { withTransaction } from './inventario.service.js';

/**
 * Entrega del almuerzo (ADR 029). El pago y la entrega son dos momentos: de 7 a 9 am la persona
 * reserva y paga con el QR (o el instructor fía) y a las 12 pm recibe el almuerzo.
 *
 * Hoy el encargado marca la entrega a mano ('manual'). El módulo de reconocimiento facial, que
 * hacen otros compañeros, llamará a esta misma función (o a POST /api/entregas) con 'facial' y el
 * usuario que reconoció; no necesita saber el id de la venta.
 */
export const METODOS_ENTREGA = ['manual', 'facial'] as const;
export type MetodoEntrega = (typeof METODOS_ENTREGA)[number];

export interface VentaEntregada {
  venta_id: string;
  usuario_id: string;
  nombre: string;
  entregado_en: string;
  metodo_verificacion: MetodoEntrega;
}

/** Busca la reserva vigente de hoy de un usuario (hora de Colombia). */
const ventaDeHoyDe = async (client: pg.PoolClient, usuarioId: string): Promise<string> => {
  const res = await client.query(
    `SELECT v.id
     FROM ventas v
     JOIN menus_dia m ON m.id = v.menu_id
     WHERE v.usuario_id = $1 AND v.estado = 'completada'
       AND m.fecha = (NOW() AT TIME ZONE 'America/Bogota')::date
     ORDER BY v.fecha_hora DESC
     LIMIT 1;`,
    [usuarioId]
  );
  if (!res.rows[0]) throw new AppError('Esta persona no tiene una reserva de almuerzo para hoy.', 404);
  return res.rows[0].id;
};

/**
 * Marca como entregado el almuerzo de una venta, o el de hoy de un usuario.
 * Solo se entrega una reserva de hoy, no anulada, y pagada, gratis (beneficiario) o fiada por un
 * instructor; nunca dos veces. Responde 409 con el motivo en los demás casos.
 */
export const marcarEntrega = async (opciones: {
  ventaId?: string;
  usuarioId?: string;
  metodo: MetodoEntrega;
  usuario?: AuthenticatedUser;
}): Promise<VentaEntregada> =>
  withTransaction(async (client) => {
    const ventaId = opciones.ventaId ?? (await ventaDeHoyDe(client, opciones.usuarioId!));

    const ventaRes = await client.query(
      `SELECT v.id, v.usuario_id, v.estado, v.estado_pago, v.metodo_pago, v.entregado_en,
              (m.fecha = (NOW() AT TIME ZONE 'America/Bogota')::date) AS es_hoy,
              u.nombre
       FROM ventas v
       JOIN menus_dia m ON m.id = v.menu_id
       JOIN usuarios u ON u.id = v.usuario_id
       WHERE v.id = $1
       FOR UPDATE OF v;`,
      [ventaId]
    );
    const venta = ventaRes.rows[0];
    if (!venta) throw new AppError('Reserva no encontrada.', 404);
    if (venta.estado !== 'completada') throw new AppError('La reserva fue anulada: no se entrega el almuerzo.', 409);
    if (venta.entregado_en) throw new AppError(`El almuerzo de ${venta.nombre} ya se entregó.`, 409);
    if (!venta.es_hoy) throw new AppError('Solo se entrega el almuerzo del menú de hoy.', 409);

    const fiado = venta.metodo_pago === 'credito';
    const pagado = venta.estado_pago === 'pagado' || venta.estado_pago === 'gratis';
    if (!pagado && !fiado) {
      throw new AppError(`${venta.nombre} todavía no ha pagado el almuerzo: no se puede entregar.`, 409);
    }

    // El estado de la fila se repite en el WHERE: dos marcas a la vez no entregan dos veces
    const upd = await client.query(
      `UPDATE ventas
       SET entregado_en = NOW(), entregado_por = $2, metodo_verificacion = $3
       WHERE id = $1 AND entregado_en IS NULL AND estado = 'completada'
       RETURNING entregado_en;`,
      [ventaId, opciones.usuario?.id ?? null, opciones.metodo]
    );
    if (!upd.rows[0]) throw new AppError(`El almuerzo de ${venta.nombre} ya se entregó.`, 409);

    await registrarAuditoria(
      {
        usuario: opciones.usuario,
        accion: 'marcar_entregado',
        entidad: 'venta',
        entidadId: ventaId,
        antes: { entregado_en: null },
        despues: { entregado_en: upd.rows[0].entregado_en, metodo_verificacion: opciones.metodo },
      },
      client
    );

    return {
      venta_id: ventaId,
      usuario_id: venta.usuario_id,
      nombre: venta.nombre,
      entregado_en: new Date(upd.rows[0].entregado_en).toISOString(),
      metodo_verificacion: opciones.metodo,
    };
  });

/**
 * Deshace una entrega marcada por error. Solo el mismo día del menú: después ya no se sabe si
 * la persona recibió el almuerzo. Responde 409 si la reserva no estaba entregada.
 */
export const deshacerEntrega = async (opciones: {
  ventaId: string;
  usuario?: AuthenticatedUser;
}): Promise<{ venta_id: string; nombre: string }> =>
  withTransaction(async (client) => {
    const ventaRes = await client.query(
      `SELECT v.id, v.entregado_en, v.metodo_verificacion,
              (m.fecha = (NOW() AT TIME ZONE 'America/Bogota')::date) AS es_hoy,
              u.nombre
       FROM ventas v
       JOIN menus_dia m ON m.id = v.menu_id
       JOIN usuarios u ON u.id = v.usuario_id
       WHERE v.id = $1
       FOR UPDATE OF v;`,
      [opciones.ventaId]
    );
    const venta = ventaRes.rows[0];
    if (!venta) throw new AppError('Reserva no encontrada.', 404);
    if (!venta.entregado_en) throw new AppError(`El almuerzo de ${venta.nombre} no estaba entregado.`, 409);
    if (!venta.es_hoy) throw new AppError('Solo se deshace la entrega del menú de hoy.', 409);

    await client.query(
      "UPDATE ventas SET entregado_en = NULL, entregado_por = NULL, metodo_verificacion = 'manual' WHERE id = $1;",
      [opciones.ventaId]
    );
    await registrarAuditoria(
      {
        usuario: opciones.usuario,
        accion: 'revertir',
        entidad: 'venta',
        entidadId: opciones.ventaId,
        antes: { entregado_en: venta.entregado_en, metodo_verificacion: venta.metodo_verificacion },
        despues: { entregado_en: null },
      },
      client
    );
    return { venta_id: opciones.ventaId, nombre: venta.nombre };
  });

/** Condición SQL: la reserva ya se pagó, es gratis o es fiada, y por eso se debía entregar. */
export const SE_DEBIA_ENTREGAR = "(v.estado_pago IN ('pagado', 'gratis') OR v.metodo_pago = 'credito')";

export interface SinRecoger {
  venta_id: string;
  usuario_id: string;
  nombre: string;
  cedula: string;
  rol: 'aprendiz' | 'instructor';
  ficha: string | null;
  precio: number;
  estado_pago: 'pendiente' | 'pagado' | 'gratis';
  fiado: boolean;
}

/**
 * Personas que pagaron (o fiaron, o tenían almuerzo gratis) el menú de un día y no lo recogieron
 * (ADR 030). Sirve para saber cuánta comida sobró y quién no vino.
 */
export async function listarSinRecoger(fecha: string, db: Pick<pg.PoolClient, 'query'>): Promise<SinRecoger[]> {
  const res = await db.query(
    `SELECT v.id AS venta_id, u.id AS usuario_id, u.nombre, u.cedula, u.rol, f.codigo_ficha AS ficha,
            v.precio_cobrado::float8 AS precio, v.estado_pago, (v.metodo_pago = 'credito') AS fiado
     FROM ventas v
     JOIN menus_dia m ON m.id = v.menu_id
     JOIN usuarios u ON u.id = v.usuario_id
     LEFT JOIN fichas f ON f.id = u.ficha_id
     WHERE v.estado = 'completada' AND v.entregado_en IS NULL AND ${SE_DEBIA_ENTREGAR}
       AND m.fecha = $1::date
     ORDER BY u.nombre ASC;`,
    [fecha]
  );
  return res.rows;
}
