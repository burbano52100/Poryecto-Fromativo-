# Bitácora de Progreso — SARA

Registro cronológico de tareas, fases, comandos ejecutados y resultados obtenidos.

---

## FASE 1: Base de Datos (PostgreSQL)
- **Fecha**: 2026-10-12
- **Objetivo**: Unificar PostgreSQL como único motor relacional, estructurar migraciones versionadas con control de estados, docker-compose para desarrollo local, runner idempotente, bootstrap de encargado y seed demo condicional.

### Tareas Realizadas:
1. **Eliminación de prototipo obsoleto**:
   - Eliminados: `database/database.py`, `database/models.py`, `database/create_tables.py`.
   - Actualizado: `database/README.md` aclarando que PostgreSQL es el único motor y que las migraciones residen en `backend/src/db/migrations/`.
2. **Creación de la carpeta de documentación `docs/`**:
   - `docs/DECISIONES.md`, `docs/BASE_DE_DATOS.md`, `docs/API.md`, `docs/DESPLIEGUE.md`, `docs/PROBLEMAS.md`, `docs/PROGRESO.md`.
3. **Estructura de migraciones versionadas y scripts de base de datos**:
   - `backend/src/db/migrations/001_initial_schema.sql`.
   - `backend/scripts/bundle-migrations.ts`.
   - `backend/src/db/migrate.ts`.
   - `backend/src/db/bootstrapAdmin.ts`.
   - `backend/src/db/seed.ts`.
4. **Infraestructura y Configuración**:
   - Creado `docker-compose.yml` en la raíz con PostgreSQL 16 Alpine persistente en puerto 5432. *(Eliminado en la Fase 5: el proyecto usa PostgreSQL local, ADR 013).*
   - `backend/.env.example` y `backend/.env` actualizados.
   - Scripts en `backend/package.json` (`prebuild`, `build`, `migrate`, `seed`).
- **Commit**: `feat(db): migraciones versionadas postgresql, docker-compose, runner idempotente y bootstrap admin` (7a2424d)

---

## FASE 2: Backend (Express 5 + TypeScript)
- **Fecha**: 2026-10-12
- **Objetivo**: Modularizar en capas (`routes/`, `controllers/`, `middleware/`, `db/`), sustitución de arrays mock por consultas parametrizadas SQL, JWT seguro, eliminación de `x-user-role`, validación con Zod, helmet, rate-limit y pruebas.

### Tareas Realizadas:
1. **Middlewares de Seguridad y Manejo de Peticiones**:
   - `auth.middleware.ts`: Verificación criptográfica estricta de token JWT Bearer, expiración a 7 días y extracción segura de `req.user`.
   - `role.middleware.ts`: Autorización de roles (`requireRole`) leyendo exclusivamente el rol del JWT verificado. Eliminado por completo el uso del header no confiable `x-user-role`.
   - `error.middleware.ts`: Manejador centralizado de errores con captura de `ZodError` (400), códigos de error Postgres (`23505` duplicados -> 409, `23503` FKs -> 400, `23514` check constraints -> 400) y `AppError`.
   - `rateLimit.middleware.ts`: Limitador contra fuerza bruta en `/api/auth/login` (15 intentos por 15 min).
2. **Controladores y Rutas Modulares**:
   - **Auth** (`auth.controller.ts`, `auth.routes.ts`):
     - `login`: Búsqueda en base de datos, comparación con `bcryptjs`, emisión de JWT.
     - `register`: Validación Zod, prohibición estricta de auto-registrarse como `encargado` o `instructor`, hash bcrypt, creación de usuario en Postgres.
     - `facialLogin`: Simulación dev segura (retorna 403 en producción).
     - `getMe`: Consulta en base de datos con ficha asociada.
     - `getUsers`: Solo para encargado, sanitizado (sin `password_hash`).
   - **Menú del Día** (`menu.controller.ts`, `menu.routes.ts`):
     - `getActiveMenu`: Menú activo actual para aprendices e instructores.
     - `getAllMenus`: Historial completo para encargado.
     - `createMenu`: Publicación/creación de menú.
     - `updateMenuStatus`: Cambio de estado (`activo`, `borrador`, etc.).
   - **Ventas** (`ventas.controller.ts`, `ventas.routes.ts`):
     - `getVentasReport`: Reporte dinámico filtrado por periodos (`Día`, `Semana`, `Mes`, `Trimestre`, `Semestre`, `Año`) con desglose diario y listado de transacciones.
   - **Consumos** (`consumos.controller.ts`, `consumos.routes.ts`):
     - `getUserConsumos`: Historial de almuerzos del usuario autenticado (para aprendiz e instructor).
     - `reservarAlmuerzo`: Registro de consumo contra menú activo, actualización de stock vendido y deudas automáticas para instructor.
   - **Cartera / Deudas** (`deudas.controller.ts`, `deudas.routes.ts`):
     - `getDeudas`: Instructores con deudas pendientes, almuerzos pendientes y días vencidos calculados en consulta.
     - `getMiCuenta`: Saldo actual, acumulado mensual y consumo para el instructor.
     - `registrarPagoDeuda`: Registro de abonos/pagos y actualización de cartera.
   - **Inventario** (`inventario.controller.ts`, `inventario.routes.ts`):
     - `getMateriales` y `addMaterial`: Control de materias primas y stock.
     - `getRecetas`: Fórmulas de platos con ingredientes y costos.
     - `getKardex`: Historial de entradas, salidas y mermas.
     - `getMermas` y `addMerma`: Registro de desperdicios con actualización automática de stock en Kardex.
   - **Grupos y Fichas** (`grupos.controller.ts`, `grupos.routes.ts`):
     - `getGrupos`: Listado de fichas SENA con programa, aprendices, jornada y vocero.
     - `getMisFichasInstructor`: Fichas asignadas al instructor autenticado.
   - **Buzón de Sugerencias** (`sugerencias.controller.ts`, `sugerencias.routes.ts`):
     - `getSugerencias`: Lista de sugerencias (encargado ve todas; usuarios ven las suyas).
     - `createSugerencia`: Enviar sugerencia asociando automáticamente el autor del JWT.
     - `responderSugerencia`: Respuesta exclusiva del encargado.
   - **Instituciones & Visitas** (`instituciones.controller.ts`, `visitas.controller.ts`, `instituciones.routes.ts`, `visitas.routes.ts`):
     - `getInstituciones` y `createInstitucion`: Instituciones educativas y de visita.
     - `getVisitas`: Visitas registradas con institución real y cálculo dinámico de precio.
     - `getVisitasKPI`: Métricas del mes (total visitas, personas atendidas, ingresos).
     - `createVisita`: Validación Zod con restricción XOR de instructor.
   - **Perfil** (`perfil.controller.ts`, `perfil.routes.ts`):
     - `updatePerfil`: Actualización de nombre, correo y ficha del usuario autenticado.
   - **Health Check** (`health.routes.ts`):
     - `/api/health`: Ejecuta `SELECT 1` activo en PostgreSQL; reporta `connected` o 503 `disconnected`.
3. **Punto de Entrada y Servidor**:
   - `backend/src/app.ts`: Configurado con `app.set('trust proxy', 1)`, `helmet()`, CORS con lista de orígenes, parsers JSON y montaje de rutas.
   - `backend/src/index.ts`: Validación estricta de `JWT_SECRET` al arranque (cancela proceso si falta).
4. **Pruebas Automatizadas**:
   - `backend/src/tests/auth.test.ts`: Pruebas de middleware de autenticación (rechazo 401 sin token, rechazo 401 con token inválido, aceptación de JWT válido) y de autorización de roles (aprobación de roles coincidentes y rechazo 403 de roles no autorizados).

### Comandos Ejecutados y Resultados:
- `npm run test`: 5 pruebas ejecutadas exitosamente (5 pasadas, 0 fallidas, exit code 0).
- `npm run build`: Generación limpia de `prebuild` y `tsc -b` en `dist/` (exit code 0).

---

## FASE 3: Frontend (React 19 + Vite + TypeScript)
- **Estado**: Completada en la Fase 5 (ver abajo)
- **Objetivo**: HashRouter, rutas protegidas por rol, code splitting lazy(), conexión con React Query en todas las pantallas y corrección de oxlint.

---

## FASE 4: Despliegue, CI/CD y Calidad
- **Estado**: Completada en la Fase 5 (ver abajo)
- **Objetivo**: `render.yaml` configurado, GitHub Actions con `npm ci` y validación de PRs, limpieza de raíz, pruebas y README.

---

## FASE 5: Endpoints faltantes, integración entre roles, rutas, CI y despliegue
- **Fecha**: 2026-11-02
- **Rama**: `julianDEV-front`, integrada a `main`.

### Backend (`ba54850`)
- Login solo con documento y contraseña; el rol sale de la BD (ADR 007). `login`, `me`, `register` y `perfil` devuelven `es_beneficiario`.
- Rutas de beneficiarios montadas (solo Encargado), `GET /api/dashboard/encargado` y `GET /api/consumos/resumen`.
- Reservas con horario 7:00–21:00 (ADR 012), el Encargado no reserva, pendientes de aprendiz como `efectivo` (ADR 011).
- `GET /api/menus/activo` informa `mi_reserva`, `horario`, `reservable` y `motivo_no_reservable`.
- Consumos con estado `RESERVED`/`CONSUMED` (ADR 010).
- Reporte de ventas con períodos en curso, totales separados y gráfico completo (ADR 008).
- Pago de deudas transaccional que marca las ventas cubiertas (ADR 009).
- Grupos con conteos reales y sin vocero; el control de pago solo acepta ventas de aprendices.
- Tests de integración por módulo y un flujo completo entre roles (`flujo.integration.test.ts`).

### Frontend (`de87ca4`, `41cae31`)
- `HashRouter` con lazy loading y `ProtectedRoute`; login sin selector de tipo de cuenta; fondo y logo con `import.meta.env.BASE_URL`; TypeScript `strict`.
- Todos los paneles conectados a la API con React Query, sin datos mock (detalle en `frontend/docs/CHANGELOG.md`).
- Vitest + Testing Library.

### Despliegue y calidad
- `.github/workflows/ci.yml` con servicio `postgres:16`: lint, build y tests de backend y frontend.
- `render.yaml` con base de datos, `DATABASE_URL` vía `fromDatabase`, `JWT_SECRET` generado y migraciones al arrancar.
- Se eliminó `docker-compose.yml` (ADR 013).

## FASE 6: Seguridad, solicitudes de cuenta y cierre de pendientes
- **Fecha**: 2026-11-03 y 2026-11-04
- **Rama**: `integracion/pendientes` (incluye las ramas de facial, cierre de sesión, campos numéricos y grupos).

### Backend
- El token exige que la cuenta siga activa y el rol sale de la base de datos (ADR 014).
- El rate limit del login cuenta solo los intentos fallidos.
- Solicitudes de cuenta de instructor y encargado con aprobación de cualquier encargado (migración 005, `/api/solicitudes-cuenta`, ADR 015).
- `GET /api/visitas` devuelve la fecha como `YYYY-MM-DD` y los montos como número.
- Semilla: fecha en hora de Colombia, porciones vendidas reales y deudas calculadas desde las ventas.
- `bundle-migrations` normaliza CRLF: `migrationsMap.ts` ya no cambia en Windows sin que cambie el SQL.
- `npm audit fix`: 0 vulnerabilidades.

### Frontend
- Registro con 4 tipos de cuenta; instructor y encargado quedan pendientes ("Solicitud enviada").
- Panel del Encargado:
  - Nuevas secciones "Solicitudes de Cuenta" y "Visitas Institucionales" (antes era una página sin ruta).
  - Contadores del Sidebar con datos reales.
- Campos numéricos que solo aceptan números, cierre de sesión sin recargar y fichas de Grupos ordenadas por reservas.
- `npm audit fix`: 0 vulnerabilidades.

### Verificación
- Backend: 142 tests contra PostgreSQL. Frontend: 54 tests.
- Recorrido en Chrome de las 25 secciones de los 4 paneles, en escritorio y celular.
- Flujos de solicitud, aprobación, rechazo y registro de visita probados sobre la base de tests.


## FASE 7: Sin perfil invitado y Almuerzos Invitados (ADR 016)
- **Fecha**: 2026-11-16
- **Rama**: `integracion/pendientes`

### Base de datos y backend
- Migración 006: elimina los usuarios invitados y sus datos, el valor `invitado` del enum `rol_usuario` y `menus_dia.precio_invitado`. El registro rechaza `accountType: "invitado"` con `400`.
- Migración 007: tabla `almuerzos_invitados` (tipo, personas, precio unitario guardado, total generado, nombre opcional, encargado y fecha) con índices por fecha y tipo y trigger de `updated_at`.
- `/api/almuerzos-invitados` (solo encargado): tarifas, historial con filtro de fechas y tipo, resumen de hoy y del período, registrar, editar y eliminar. Tarifas en `backend/src/config/almuerzosInvitados.ts`.
- Ventas y el panel del encargado suman los almuerzos invitados, con desglose por tipo. El precio por defecto de las visitas es la tarifa corriente.
- `database/migracion_almuerzos_invitados.sql` aplica la 006 y la 007 con `psql`; el esquema de referencia de `database/` quedó al día.

### Frontend
- Sin panel, ruta, sidebar, encabezado ni color del invitado; Menú del Día solo con precio para estudiantes; registro con 3 tipos de cuenta.
- Sección "Almuerzos Invitados" del encargado: tres tarjetas con número de personas (− / +), total en vivo, resumen, historial, edición y eliminación con confirmación.
- Ventas muestra los almuerzos invitados en las tarjetas, por tipo, en el gráfico y en las transacciones.

### Verificación
- Backend: 172 tests contra PostgreSQL. Frontend: 69 tests. Lint y build sin errores en los dos proyectos.
- `database/migracion_almuerzos_invitados.sql` probado con `psql` sobre una base temporal (dos corridas).


## FASE 8: Coordinador, módulos de gestión y HeroUI v3
- **Fecha**: 2026-11-17 a 2026-11-22
- **Rama**: `main` e `integracion/pendientes`

### Base de datos y backend
- Migraciones 009 a 017: auditoría, configuración y alertas (ADR 017), rol coordinador con estado de cuentas y cargas masivas (ADR 018), visitas realizadas, beneficios con cupo y lista de espera (ADR 019), descuento de inventario por receta (ADR 020), cierre de caja (ADR 021), calificaciones (ADR 022) y recordatorios de deuda por correo (ADR 023).
- Reportes en PDF y Excel (`/api/reportes/:tipo`).
- `bootstrapAdmin.ts` crea también el primer coordinador con `COORDINADOR_*`.

### Frontend
- Toda la interfaz pasó a HeroUI v3, con skeletons, toasts, Meter y ProgressBar.
- Panel del Coordinador: solicitudes, usuarios, fichas y carga masiva.
- El sistema pasa a llamarse **SARA**, con su ícono en SVG y un color para cada perfil.

## FASE 9: Pago con QR, entrega y cierre de caja
- **Fecha**: 2026-11-24 a 2026-11-29

### Base de datos y backend
- Migraciones 018 a 021: almuerzos especiales por contrato (ADR 024), precio del instructor (ADR 025), pago con el código QR y lectura del comprobante con Tesseract (ADR 027), entrega del almuerzo aparte del pago (ADR 029).
- El instructor puede fiar con un botón (ADR 028). Almuerzos pagados que nadie recogió (ADR 030). El cierre de caja compara con lo que llega a la cuenta del QR (ADR 031).

### Frontend
- Pantallas de Pagos con QR, Almuerzos especiales y Cierre de caja. Botón Entregar en Grupos y tarjeta "Aún no recogen su almuerzo".

## FASE 10: Visitas canceladas, cierre de menús e inventario
- **Fecha**: 2026-11-29

### Base de datos y backend
- Migración 022: una visita programada se cancela con motivo (`PATCH /api/visitas/:id/cancelar`, ADR 032).
- Los menús activos o agotados de días pasados se cierran solos al arrancar, cada hora y antes de mostrar el menú; no se pueden reservar, reabrir ni publicar con fecha pasada (ADR 033).
- Migración 023: stock y stock mínimo con 3 decimales, costo promedio ponderado en las entradas con el costo de cada compra en el kardex, estado Vencido, `GET /api/inventario/avisos` y alertas de stock bajo y de vencimiento (ADR 034).

### Frontend
- Visitas: estado de cada una, botones Realizada (volvió a la pantalla) y Cancelar con motivo.
- Menú del día: un menú de un día pasado aparece como Cerrado y la fecha no deja elegir días pasados.
- Inventario: tarjeta "Necesita atención", formularios con 3 decimales, vista previa del costo promedio en las entradas y columna de costo en el Kardex.

### Verificación
- Backend: 337 tests contra PostgreSQL. Frontend: 127 tests. Lint y build sin errores en los dos proyectos.

## FASE 11: SARA.exe, horario de 7 a 9 a. m. y calificación del almuerzo
- **Fecha**: 2026-11-29 a 2026-11-30
- Versión de escritorio: `node escritorio/construir.mjs` arma `dist-escritorio/SARA` con SARA.exe y PostgreSQL portátil (ADR 035). Probada de punta a punta: primer y segundo arranque, ingreso por localhost y por la IP de la red.
- Las reservas se reciben de 7:00 a 9:00 a. m. (ADR 036).
- Calificación del almuerzo con pantalla: el aprendiz y el instructor califican después de recibirlo; el encargado ve los comentarios sin nombres en Calificaciones (ADR 036).
