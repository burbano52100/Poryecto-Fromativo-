# Pendientes para completar SARA

Estado al **30 de noviembre de 2026**, en `main` (Fase 10 y ADR 035 y 036: SARA.exe, reservas de 7 a 9 a. m. y calificación del almuerzo). Lo ya hecho está en [PROGRESO.md](PROGRESO.md) y las decisiones en [DECISIONES.md](DECISIONES.md) (ADR 001 a 036).

## Resultado de la última verificación (29 de noviembre)

| Prueba | Resultado |
|---|---|
| Backend: `npm run lint`, `npm run build`, `npm test` | ✅ 337/337 tests contra PostgreSQL real |
| Frontend: `npm run lint`, `npm run build`, `npm test` | ✅ 127/127 tests |
| Migraciones | 001 a 023. La base local `gastrosena` tenía hasta la 020: faltan la 021, la 022 y la 023 (`cd backend && npm run migrate:dev`, no borran datos) |
| Recorrido en navegador de los paneles | ⚠️ El último fue el 4 de noviembre, antes de HeroUI v3, del Coordinador, del QR y de las entregas |

### Resuelto desde el 22 de noviembre
- Almuerzos especiales por contrato (ADR 024) y precio aparte para instructores (ADR 025).
- Pago con el código QR y lectura del comprobante (ADR 027); el instructor puede fiar (ADR 028).
- **Marca de entrega del almuerzo**: ya no se deduce de la fecha (ADR 029). Lista de pagados sin recoger (ADR 030).
- Pantalla de cierre de caja, que compara con la cuenta del QR (ADR 031).
- **Visitas institucionales**: se pueden cancelar con motivo, y el botón para marcarlas realizadas volvió a la pantalla (ADR 032).
- **Cierre de menús**: los menús de días pasados se cierran solos y no se pueden reservar ni reabrir (ADR 033).
- **Inventario**: stock y mínimo con 3 decimales, costo promedio ponderado, estado Vencido y avisos de stock bajo y de vencimiento (ADR 034).
- **Horario de reservas**: de 7:00 a 9:00 a. m., como trabaja el comedor (ADR 036).
- **Calificar el almuerzo**: tarjeta para el aprendiz y el instructor después de recibirlo, y sección Calificaciones para el encargado (ADR 036).
- **SARA.exe**: versión de escritorio con PostgreSQL propio (ADR 035).
- **Documentación**: los ADR 017 a 023 ya están escritos; `API.md`, `BASE_DE_DATOS.md` y `PROGRESO.md` están al día.

---

## 1. Antes de desplegar
- [ ] **Un solo encargado.** El registro ya no ofrece la cuenta de encargado y el bootstrap solo crea uno si no existe ninguno. Decidir si hace falta una forma de agregar más.

## 1b. Marca SARA (antes GastroSENA)
- [ ] **Símbolo oficial del SENA.** En el diseño original va dentro del globo; hoy ese lugar lo ocupa un tercer punto. Se necesita el archivo oficial (SVG) del manual de identidad del SENA; no se dibuja a mano para no deformarlo. El manual fija el verde oficial en `#39A900` y prohíbe cambiarle el color.
- [ ] **Verde del logo y del sitio web.** El logo usa `#308B57` y el acento del tema de HeroUI es un verde un poco más amarillo (`oklch(0.52 0.15 140)`). Decidir si se igualan.
- [ ] **WhatsApp e IA.** El nombre original decía "vía WhatsApp y IA". Hoy no existe ninguna de las dos; queda para una fase posterior.
- [ ] **Correo de contacto.** El centro de ayuda muestra `gastrosena@sena.edu.co`. Confirmar cuál es el correo real.
- Se conservan a propósito con el nombre viejo: la base de datos `gastrosena`, los servicios de Render (`gastrosena-backend`, `gastrosena-db`), las claves de sesión del navegador (`gastrosena_token`; cambiarlas cerraría la sesión de todos) y el nombre del repositorio.

## 2. Despliegue (configuración manual, requiere acceso a las cuentas)
- [ ] En Render: crear el Blueprint desde `render.yaml` y cargar `ADMIN_DOCUMENT`, `ADMIN_PASSWORD`, `ADMIN_EMAIL`, `COORDINADOR_DOCUMENT`, `COORDINADOR_PASSWORD` y `COORDINADOR_EMAIL`. El coordinador necesita un documento y un correo distintos de los del encargado.
- [ ] En GitHub → Settings → Variables: crear `VITE_API_URL` con la URL del backend en Render terminada en `/api`.
- [ ] **Correo (opcional)**: cargar en Render `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` y, si se quiere, `SMTP_FROM`. Sin `SMTP_HOST`, los recordatorios de deuda solo se imprimen en el log ("modo prueba").
- [ ] Recordar que la base gratuita de Render expira a los 30 días (ver `DESPLIEGUE.md`).

## 3. Verificación pendiente
- [ ] Recorrido en navegador, en escritorio y celular, de los paneles con HeroUI v3: Coordinador, Pagos con QR, entregas en Grupos, Cierre de caja, Visitas (cancelar) e Inventario (avisos y costo promedio).
- [ ] La base local `gastrosena` tenía datos de una semilla anterior: deudas que no cuadraban con las ventas y porciones infladas. No se volvió a revisar. Dejarla limpia exige vaciarla y volver a sembrarla (`npm run db:init` y `npm run db:seed`), lo cual **borra los datos actuales**.

## 4. Mejoras funcionales
- [ ] **Porción según quién come.** La porción del aprendiz, la del instructor y la del visitante son distintas. El descuento por receta (ADR 020) usa la misma cantidad para todos. Falta que cocina diga cuánto más lleva cada porción para agregar un factor por tipo en Configuración.
- [ ] **Almuerzos especiales (ADR 024)**: no se pueden editar después de registrados, ni deshacer un pago marcado por error (queda en Auditoría).
- [ ] **Visitas institucionales**: falta marcarlas como pagadas (`estado_pago` existe en la tabla, sin pantalla).
- [ ] **Pantalla de alertas.** La tabla `alertas` ya guarda stock insuficiente, stock bajo, vencimientos, menú sin receta y beneficios; el panel solo muestra cuántas hay sin leer. Los avisos del inventario sí se ven en Control de stock.
- [ ] **Reconocimiento facial** (lo construyen otros compañeros y se integrará después): confirmará la entrega del almuerzo a las 12 m. La tabla `reconocimiento_facial` y `ventas.metodo_verificacion` ya existen.
- [ ] **Tarifas de Almuerzos Invitados editables desde el sitio web (opcional)**: hoy están en `backend/src/config/almuerzosInvitados.ts` (ADR 016). La tabla `configuracion` ya existe, así que bastaría agregar las claves y su pantalla.
- [ ] **Recargas de saldo** (`movimientos_saldo`, `usuarios.saldo`) y **compras a proveedores** (`compras`, `compra_detalle`): las tablas existen pero el sitio web no tiene esos flujos.

## 5. Limpieza del repositorio
- [ ] El `package.json` y el `package-lock.json` de la raíz son restos de una estructura anterior. Revisar que nadie los use y eliminarlos.
- [ ] La carpeta externa `PROYECTO SENA/` tiene su propio `.git` residual; el proyecto real es `Poryecto-Fromativo-/`.
- [ ] Borrar las ramas remotas cuyo contenido ya está en `main`:
  - `BURBANO`, `KevinDEV`, `julianDEV` y `julianDEV-wip`.
  - `chore/quitar-facial-login`, `fix/cerrar-sesion`, `fix/campos-solo-numeros` y `feat/grupos-por-reservas`.
- [ ] Quitar `fichas.vocero` y `fichas.cantidad_estudiantes` del esquema. Hoy solo los escriben la semilla y `cuentas.service.ts` al crear una ficha nueva. Es una migración que borra columnas.
