import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { deshacerEntrega, marcarEntrega, METODOS_ENTREGA } from '../services/entregas.service.js';
import { parseId } from '../utils/validacion.js';

const entregaSchema = z
  .object({
    venta_id: z.string().uuid().optional(),
    usuario_id: z.string().uuid().optional(),
    metodo: z.enum(METODOS_ENTREGA).default('manual'),
  })
  .refine((d) => Boolean(d.venta_id) !== Boolean(d.usuario_id), {
    message: 'Envía venta_id o usuario_id (uno de los dos).',
  });

/**
 * POST /api/entregas — marca entregado el almuerzo de una reserva (ADR 029).
 * Cuerpo: { venta_id } o { usuario_id } (la reserva de hoy de esa persona) y metodo ('manual' o
 * 'facial', por defecto 'manual'). El módulo de reconocimiento facial lo llamará con
 * { usuario_id, metodo: 'facial' }. Acceso: encargado
 */
export const registrarEntrega = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = entregaSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const enMetodo = parsed.error.issues.some((i) => i.path[0] === 'metodo');
      return res.status(400).json({
        message: enMetodo
          ? 'El método de entrega no es válido: usa "manual" o "facial".'
          : 'Envía el identificador de la reserva (venta_id) o de la persona (usuario_id).',
      });
    }
    const entrega = await marcarEntrega({
      ventaId: parsed.data.venta_id,
      usuarioId: parsed.data.usuario_id,
      metodo: parsed.data.metodo,
      usuario: req.user,
    });
    return res.json({ ...entrega, message: `Almuerzo entregado a ${entrega.nombre}.` });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/entregas/:ventaId — deshace una entrega marcada por error, el mismo día (ADR 029).
 * Acceso: encargado
 */
export const anularEntrega = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const ventaId = parseId(req.params.ventaId, 'El identificador de la reserva no es válido.');
    const resultado = await deshacerEntrega({ ventaId, usuario: req.user });
    return res.json({ ...resultado, message: `Se deshizo la entrega a ${resultado.nombre}.` });
  } catch (error) {
    next(error);
  }
};
