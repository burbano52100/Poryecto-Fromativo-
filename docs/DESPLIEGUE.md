# Guía de Despliegue — SARA

Esta guía detalla los pasos para desplegar el backend en **Render** y el frontend en **GitHub Pages**, así como la configuración de variables y el bootstrap del primer encargado en producción.

---

## 1. Despliegue del Backend en Render

### 1.1 Blueprint (`render.yaml`)
La forma recomendada es **New + → Blueprint** apuntando a este repositorio. El archivo `render.yaml` de la raíz:
- Crea la base de datos `gastrosena-db` (PostgreSQL, plan free).
- Conecta `DATABASE_URL` del servicio con `fromDatabase` (`name: gastrosena-db`, `property: connectionString`).
- Genera `JWT_SECRET` automáticamente (`generateValue: true`).
- Pide en el panel `ADMIN_DOCUMENT`, `ADMIN_PASSWORD`, `ADMIN_EMAIL`, `COORDINADOR_DOCUMENT`, `COORDINADOR_PASSWORD` y `COORDINADOR_EMAIL` (`sync: false`), que nunca se versionan.

> La base de datos gratuita de Render expira a los 30 días. Como alternativa permanente se puede usar Neon o Supabase: en ese caso se reemplaza `DATABASE_URL` por la URL externa en el panel de Render.

### 1.2 Servicio Web
- **Runtime**: Node
- **Root Directory**: `backend`
- **Build Command**: `npm ci --include=dev && npm run build`
  *(`--include=dev` es necesario: con `NODE_ENV=production`, npm omitiría `typescript` y `tsx`, que el build usa).*
- **Start Command**: `npm run migrate && npm run start`
  *(El plan gratuito no tiene pre-deploy: las migraciones, que son idempotentes, se aplican en cada arranque y luego se levanta Express).*
- **Health Check Path**: `/api/health`

### 1.3 Variables de Entorno en Render
| Variable | Descripción | Ejemplo / Valor |
|---|---|---|
| `DATABASE_URL` | Cadena de conexión a PostgreSQL | `postgres://user:pass@host/gastrosena` |
| `JWT_SECRET` | Clave para firmar los JWT (Render la genera con el Blueprint) | `generateValue: true` |
| `FRONTEND_URL` | URL pública de tu frontend en GitHub Pages | `https://burbano52100.github.io` |
| `PORT` | Puerto HTTP (Render lo asigna en 10000) | `10000` |
| `NODE_ENV` | Modo de entorno | `production` |
| `ADMIN_DOCUMENT` | Cédula del primer encargado (Bootstrap) | `1012345678` |
| `ADMIN_PASSWORD` | Contraseña del primer encargado | `TuClaveSegura2026!` |
| `ADMIN_NAME` | Nombre del primer encargado (Opcional) | `Administrador General Comedor` |
| `ADMIN_EMAIL` | Correo del primer encargado (Opcional) | `admin@sena.edu.co` |
| `COORDINADOR_DOCUMENT` | Cédula del primer coordinador (Bootstrap) | `1023456789` |
| `COORDINADOR_PASSWORD` | Contraseña del primer coordinador | `OtraClaveSegura2026!` |
| `COORDINADOR_NAME` | Nombre del primer coordinador (Opcional) | `Coordinación Académica` |
| `COORDINADOR_EMAIL` | Correo del primer coordinador (Opcional) | `coordinacion@sena.edu.co` |
| `SMTP_HOST` | Servidor SMTP de los recordatorios de deuda (Opcional) | `smtp.gmail.com` |
| `SMTP_PORT` | Puerto SMTP: `587` (STARTTLS) o `465` (TLS directo) | `587` |
| `SMTP_USER` | Usuario de la cuenta de correo | `tu-cuenta@gmail.com` |
| `SMTP_PASS` | Contraseña de la cuenta (en Gmail, una contraseña de aplicación) | *(la contraseña de aplicación)* |
| `SMTP_FROM` | Remitente; si se deja vacío se usa `SMTP_USER` (Opcional) | `SARA <tu-cuenta@gmail.com>` |
| `DESTINATARIO_PAGO_QR` | Palabras del dueño del QR que deben aparecer en el comprobante (Opcional, ADR 027) | `SURCOLOM` |

> **Nota sobre el Bootstrap del Encargado y del Coordinador**:
> En cada arranque, después de las migraciones, el backend revisa cada rol por separado. Si la base no tiene ningún encargado y `ADMIN_DOCUMENT` y `ADMIN_PASSWORD` están definidos, crea el encargado. Si no tiene ningún coordinador y `COORDINADOR_DOCUMENT` y `COORDINADOR_PASSWORD` están definidos, crea el coordinador. Las dos cuentas quedan activas y con la contraseña hasheada. No necesitas activar el seed demo en producción.
>
> **Correo (opcional)**: las variables `SMTP_*` solo las usan los recordatorios de deuda que el encargado envía a los instructores desde la Cartera (ADR 023). Sin `SMTP_HOST`, el sitio web funciona igual, pero los recordatorios no salen: se imprimen en el log de Render ("modo prueba") y la respuesta de la API lo indica.
>
> **Lector de comprobantes (ADR 027)**: el pago con QR lee las capturas con Tesseract dentro del backend. La primera lectura descarga los datos del español (unos MB, desde el CDN de tesseract.js) a la carpeta temporal, así que el servicio necesita salida a internet; en Render funciona sin configurar nada. Cada lectura usa ~1 s de CPU. `DESTINATARIO_PAGO_QR` (opcional, por defecto `SURCOLOM`) son las palabras que identifican al dueño del QR en el comprobante, separadas por coma.
>
> **El coordinador es obligatorio en producción**: el registro solo crea cuentas pendientes de aprendiz e instructor, y solo el coordinador las aprueba (ADR 018). Usa un documento y un correo distintos de los del encargado. Si alguno ya pertenece a otra cuenta, el backend no crea el coordinador y lo avisa en el log.

---

## 2. Despliegue del Frontend en GitHub Pages

El frontend se despliega automáticamente en cada `push` a la rama `main` a través del workflow `.github/workflows/deploy.yml`.

### 2.1 Configuración de `VITE_API_URL` en GitHub Actions
> **IMPORTANTE**:
> `deploy.yml` lee la variable mediante `${{ vars.VITE_API_URL }}`.
> Debe crearse como **Variable**, **NO como Secreto**:
>
> 1. Ve a tu repositorio en GitHub.
> 2. Entra en **Settings** → **Secrets and variables** → **Actions** → pestaña **Variables**.
> 3. Clic en **New repository variable**.
> 4. Name: `VITE_API_URL`
> 5. Value: la URL pública de tu backend en Render con `/api` al final (por ejemplo: `https://gastrosena-backend.onrender.com/api`).
> 6. Guarda la variable.
> 7. Ve a la pestaña **Actions** de GitHub y ejecuta nuevamente el workflow **Deploy frontend to GitHub Pages** (Run workflow) para que el build compile con la URL de producción.

---

## 3. Verificación Post-Despliegue

1. Abre la URL de salud del backend: `https://gastrosena-backend.onrender.com/api/health`. Deberías recibir:
   ```json
   { "status": "OK", "database": "connected", "system": "SARA API" }
   ```
2. Abre la URL de GitHub Pages (ej. `https://burbano52100.github.io/Poryecto-Fromativo-/#/login`).
3. Inicia sesión solo con documento y contraseña del primer encargado (`ADMIN_DOCUMENT` y `ADMIN_PASSWORD`); el sitio web abre `#/encargado/inicio`. Luego repite con el coordinador (`COORDINADOR_DOCUMENT` y `COORDINADOR_PASSWORD`); el sitio web abre su panel, donde se aprueban las cuentas nuevas.
4. Navega entre las pestañas y recarga la página. Gracias a `HashRouter`, la ruta se mantendrá sin arrojar 404.

---

## 4. Integración continua

`.github/workflows/ci.yml` corre en cada push a `main` y en cada pull request:
- **Backend:** `npm ci`, `npm run lint`, `npm run build` y `npm test` contra un servicio `postgres:16` (`DATABASE_URL_TEST` apunta a `gastrosena_test`).
- **Frontend:** `npm ci`, `npm run lint`, `npm run build` y `npm test`.

## Versión de escritorio (SARA.exe, ADR 035)
En un Windows con Node.js 22+, PostgreSQL instalado y `npm ci` hecho en `backend/` y `frontend/`:
```bash
node escritorio/construir.mjs
```
El resultado queda en `dist-escritorio/SARA`. Esa carpeta se copia completa al computador del comedor y se abre `SARA.exe`; las instrucciones para el usuario están en `LEEME.txt`. Si PostgreSQL no está en `C:\Program Files\PostgreSQL\17`, se indica con `SARA_PG_DIR`.
