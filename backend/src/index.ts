import dotenv from 'dotenv';
import { createApp } from './app.js';
import { withTransaction } from './services/inventario.service.js';
import { finalizarBeneficiosVencidos } from './services/beneficios.service.js';
import { liberarReservasVencidas } from './services/pagoQr.service.js';
import { cerrarMenusPasados } from './services/menus.service.js';
import { revisarVencimientos } from './services/avisosInventario.service.js';

dotenv.config();

// Validación estricta de JWT_SECRET
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.trim().length === 0) {
  console.error('[FATAL] JWT_SECRET no está configurado en las variables de entorno.');
  console.error('[FATAL] El servidor se rehúsa a iniciar por motivos de seguridad.');
  process.exit(1);
}

const app = createApp();
const PORT = process.env.PORT || 3000;

/** Cada hora terminan los beneficios cuya fecha de fin ya pasó y se avisa al encargado (ADR 019). */
const UNA_HORA_MS = 60 * 60 * 1000;
const revisarBeneficios = () =>
  withTransaction((client) => finalizarBeneficiosVencidos(client))
    .then((n) => {
      if (n > 0) console.log(`[Beneficios] ${n} beneficio(s) finalizado(s) por fecha de fin.`);
    })
    .catch((error) => console.error('[Beneficios] No se pudieron revisar los beneficios vencidos:', error));

/** Cada minuto se anulan las reservas con QR que no recibieron comprobante a tiempo (ADR 027). */
const revisarReservasQr = () =>
  liberarReservasVencidas({ forzar: true })
    .then((n) => {
      if (n > 0) console.log(`[Pago QR] ${n} reserva(s) vencida(s) sin comprobante; porciones liberadas.`);
    })
    .catch((error) => console.error('[Pago QR] No se pudieron revisar las reservas vencidas:', error));

/**
 * Cada hora: se cierran los menús de días pasados (ADR 033) y se avisa de los materiales vencidos
 * o por vencer (ADR 034). También corre al arrancar, así el primer día del despliegue queda al día.
 */
const revisarDiaAnterior = () =>
  cerrarMenusPasados({ forzar: true })
    .then((n) => {
      if (n > 0) console.log(`[Menús] ${n} menú(s) de días pasados cerrado(s).`);
    })
    .then(() => withTransaction((client) => revisarVencimientos(client)))
    .then((n) => {
      if (n > 0) console.log(`[Inventario] ${n} aviso(s) nuevo(s) de vencimiento.`);
    })
    .catch((error) => console.error('[Menús e inventario] No se pudo hacer la revisión diaria:', error));

app.listen(PORT, () => {
  console.log(`🚀 Servidor Express de SARA escuchando en http://localhost:${PORT}`);
  console.log(`🔒 Modo seguro activo (JWT verificado, Helmet, CORS configurado)`);
  void revisarBeneficios();
  void revisarDiaAnterior();
  setInterval(revisarDiaAnterior, UNA_HORA_MS).unref();
  setInterval(revisarBeneficios, UNA_HORA_MS).unref();
  setInterval(revisarReservasQr, 60 * 1000).unref();
});
