import { withTransaction } from './inventario.service.js';
import { registrarAuditoria } from './auditoria.service.js';
import { fechaBogota } from '../utils/horario.js';

/**
 * Cierre de los menús de días pasados (ADR 033). Un menú solo sirve el día de su fecha: al pasar
 * la medianoche de Colombia, el que quedó 'activo' o 'agotado' pasa a 'completado'. Los borradores
 * se dejan como están (nunca se publicaron).
 */
const INTERVALO_MINIMO_MS = 60_000;
let ultimaRevision = 0;

/** SQL de "hoy en Colombia" para comparar con menus_dia.fecha. */
export const HOY_BOGOTA_SQL = "(NOW() AT TIME ZONE 'America/Bogota')::date";

export const MENSAJE_MENU_PASADO = 'Ese menú es de un día que ya pasó: quedó cerrado y no se puede volver a abrir.';

/**
 * Pasa a 'completado' los menús activos o agotados con fecha anterior a hoy y deja cada cierre en
 * la auditoría. Sin `forzar`, corre como mucho una vez por minuto (se llama desde consultas
 * frecuentes); el servidor además lo corre al arrancar y cada hora. Devuelve cuántos cerró.
 */
export async function cerrarMenusPasados(opciones: { forzar?: boolean } = {}): Promise<number> {
  const ahora = Date.now();
  if (!opciones.forzar && ahora - ultimaRevision < INTERVALO_MINIMO_MS) return 0;
  ultimaRevision = ahora;

  return withTransaction(async (client) => {
    const cerrados = await client.query<{ id: string; nombre: string; fecha: string; estado_anterior: string }>(
      `UPDATE menus_dia m
       SET estado = 'completado'
       FROM (
         SELECT id, estado FROM menus_dia
         WHERE fecha < ${HOY_BOGOTA_SQL} AND estado IN ('activo', 'agotado')
         FOR UPDATE SKIP LOCKED
       ) anterior
       WHERE m.id = anterior.id
       RETURNING m.id, m.nombre, TO_CHAR(m.fecha, 'YYYY-MM-DD') AS fecha, anterior.estado AS estado_anterior;`
    );
    for (const menu of cerrados.rows) {
      await registrarAuditoria(
        {
          usuario: null,
          accion: 'cerrar',
          entidad: 'menu_dia',
          entidadId: menu.id,
          antes: { estado: menu.estado_anterior, nombre: menu.nombre, fecha: menu.fecha },
          despues: { estado: 'completado', motivo: 'El día del menú ya pasó' },
        },
        client
      );
    }
    return cerrados.rows.length;
  });
}

/** true si la fecha (YYYY-MM-DD) es anterior a hoy en Colombia. */
export const esMenuDeDiaPasado = (fecha: string): boolean => fecha < fechaBogota();

/** Solo para pruebas: que la siguiente llamada sin `forzar` no se salte por el intervalo. */
export const reiniciarRevisionMenus = (): void => {
  ultimaRevision = 0;
};
