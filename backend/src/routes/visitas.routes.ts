import { Router } from 'express';
import {
  getVisitas,
  getVisitasKPI,
  createVisita,
  marcarVisitaRealizada,
  cancelarVisita,
} from '../controllers/visitas.controller.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

const router = Router();

router.use(authenticateToken);
router.use(requireRole('encargado'));

router.get('/', getVisitas);
router.get('/kpi', getVisitasKPI);
router.post('/', createVisita);
router.patch('/:id/realizada', marcarVisitaRealizada);
router.patch('/:id/cancelar', cancelarVisita);

export default router;
