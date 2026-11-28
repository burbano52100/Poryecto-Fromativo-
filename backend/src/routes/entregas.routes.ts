import { Router } from 'express';
import { anularEntrega, registrarEntrega } from '../controllers/entregas.controller.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

/** Entrega del almuerzo (ADR 029). Solo el encargado del comedor. */
const router = Router();

router.post('/', authenticateToken, requireRole('encargado'), registrarEntrega);
router.delete('/:ventaId', authenticateToken, requireRole('encargado'), anularEntrega);

export default router;
