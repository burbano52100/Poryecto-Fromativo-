import fs from 'node:fs';
import path from 'node:path';
import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';

import authRoutes from './routes/auth.routes.js';
import menuRoutes from './routes/menu.routes.js';
import ventasRoutes from './routes/ventas.routes.js';
import consumosRoutes from './routes/consumos.routes.js';
import deudasRoutes from './routes/deudas.routes.js';
import inventarioRoutes from './routes/inventario.routes.js';
import gruposRoutes from './routes/grupos.routes.js';
import sugerenciasRoutes from './routes/sugerencias.routes.js';
import institucionesRoutes from './routes/instituciones.routes.js';
import visitasRoutes from './routes/visitas.routes.js';
import perfilRoutes from './routes/perfil.routes.js';
import beneficiariosRoutes from './routes/beneficiarios.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import coordinadorRoutes from './routes/coordinador.routes.js';
import almuerzosInvitadosRoutes from './routes/almuerzosInvitados.routes.js';
import almuerzosEspecialesRoutes from './routes/almuerzosEspeciales.routes.js';
import comprobantesRoutes from './routes/comprobantes.routes.js';
import entregasRoutes from './routes/entregas.routes.js';
import auditoriaRoutes from './routes/auditoria.routes.js';
import configuracionRoutes from './routes/configuracion.routes.js';
import alertasRoutes from './routes/alertas.routes.js';
import cierresCajaRoutes from './routes/cierresCaja.routes.js';
import calificacionesRoutes from './routes/calificaciones.routes.js';
import reportesRoutes from './routes/reportes.routes.js';
import healthRoutes from './routes/health.routes.js';
import { getInstructoresList } from './controllers/instituciones.controller.js';
import { authenticateToken } from './middleware/auth.middleware.js';
import { errorHandler } from './middleware/error.middleware.js';

dotenv.config();

export const createApp = (): Express => {
  const app = express();

  // 1. Confianza en el proxy inverso (Render, Heroku, Cloudflare)
  app.set('trust proxy', 1);

  // Versión de escritorio (SARA.exe): el mismo servidor entrega el sitio web desde esta carpeta
  const carpetaSitio = process.env.SARA_FRONTEND_DIR;
  const sirveSitio = !!carpetaSitio && fs.existsSync(path.join(carpetaSitio, 'index.html'));

  // 2. Encabezados de seguridad HTTP. Cuando el servidor entrega el sitio por http (en la red del
  //    comedor), la CSP no puede pedir "upgrade-insecure-requests": el celular intentaría https y fallaría.
  app.use(
    sirveSitio
      ? helmet({
          contentSecurityPolicy: {
            useDefaults: true,
            directives: { 'upgrade-insecure-requests': null, 'img-src': ["'self'", 'data:', 'blob:', 'https:'] },
          },
          strictTransportSecurity: false,
          crossOriginOpenerPolicy: false,
          originAgentCluster: false,
        })
      : helmet()
  );

  // 3. Orígenes permitidos para CORS
  const configuredOrigin = process.env.FRONTEND_URL;
  const allowedOrigins = [
    'http://localhost:5173',
    'https://burbano52100.github.io',
  ];
  if (configuredOrigin && !allowedOrigins.includes(configuredOrigin)) {
    allowedOrigins.push(configuredOrigin);
  }

  const opcionesCors = {
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'ngrok-skip-browser-warning', 'X-Nombre-Archivo'],
    // Nombre del archivo en las descargas de Excel y PDF
    exposedHeaders: ['Content-Disposition'],
    credentials: true,
  };

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      // Sin Origin (curl, apps) o en la lista permitida
      let permitido = !origin || allowedOrigins.includes(origin);
      // Cuando este servidor entrega el sitio, el navegador manda su propio origen (localhost o la IP
      // del computador del comedor): se acepta si coincide con el host al que llegó la petición.
      if (!permitido && sirveSitio && origin) {
        try {
          permitido = new URL(origin).host === req.headers.host;
        } catch {
          permitido = false;
        }
      }
      if (!permitido) return callback(new Error('Origin not allowed by CORS'));
      return callback(null, { ...opcionesCors, origin: true });
    })
  );

  // 4. Parser de cuerpos JSON
  app.use(express.json());

  // 5. Montaje de rutas API
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/menus', menuRoutes);
  app.use('/api/ventas', ventasRoutes);
  app.use('/api/consumos', consumosRoutes);
  app.use('/api/deudas', deudasRoutes);
  app.use('/api/inventario', inventarioRoutes);
  app.use('/api/grupos', gruposRoutes);
  app.use('/api/sugerencias', sugerenciasRoutes);
  app.use('/api/instituciones', institucionesRoutes);
  app.use('/api/visitas', visitasRoutes);
  app.get('/api/instructores', authenticateToken, getInstructoresList);
  app.use('/api/perfil', perfilRoutes);
  app.use('/api/beneficiarios', beneficiariosRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/coordinador', coordinadorRoutes);
  app.use('/api/almuerzos-invitados', almuerzosInvitadosRoutes);
  app.use('/api/almuerzos-especiales', almuerzosEspecialesRoutes);
  app.use('/api/comprobantes', comprobantesRoutes);
  app.use('/api/entregas', entregasRoutes);
  app.use('/api/auditoria', auditoriaRoutes);
  app.use('/api/configuracion', configuracionRoutes);
  app.use('/api/alertas', alertasRoutes);
  app.use('/api/cierres-caja', cierresCajaRoutes);
  app.use('/api/calificaciones', calificacionesRoutes);
  app.use('/api/reportes', reportesRoutes);

  // 5b. Sitio web (solo en la versión de escritorio). Usa HashRouter, así que basta con index.html.
  if (sirveSitio && carpetaSitio) {
    app.use(express.static(carpetaSitio, { index: 'index.html', maxAge: '1h' }));
  }

  // 6. Manejo de rutas inexistentes (404)
  app.use((_req, res) => {
    res.status(404).json({ message: 'Ruta no encontrada en el servidor de SARA.' });
  });

  // 7. Middleware global de errores
  app.use(errorHandler);

  return app;
};
