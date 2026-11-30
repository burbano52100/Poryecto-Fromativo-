# Registro de Decisiones de Arquitectura (ADR) — SARA

Este documento recopila las decisiones técnicas clave tomadas durante el desarrollo de SARA (antes GastroSENA), la justificación de cada una y las alternativas evaluadas y descartadas.

---

## ADR 001: Unificación de Motor en PostgreSQL
- **Fecha**: 2026-10-12
- **Estado**: Aceptada
- **Contexto**: El repositorio contenía scripts de MySQL/SQLAlchemy (`database.py`, `models.py`) y un esquema detallado en PostgreSQL (`gastrosena_schema.sql`). Mantener dos motores generaba inconsistencias y fricción en despliegues.
- **Decisión**: Unificar exclusivamente en **PostgreSQL 14+**.
- **Consecuencias**: Se eliminaron los prototipos de SQLAlchemy/MySQL. Todo el backend interactúa mediante consultas parametrizadas con `pg`.
- **Alternativas descartadas**:
  - *MySQL*: Menor compatibilidad con Supabase/Render y types avanzados.
  - *SQLite*: No apto para despliegue en contenedores efímeros sin persistencia compartida.

---

## ADR 002: Sistema de Migraciones Versionadas y Runner Idempotente
- **Fecha**: 2026-10-12
- **Estado**: Aceptada
- **Contexto**: En Render (plan gratuito) no existen hooks de pre-despliegue. Si la migración se ejecuta en cada inicio del servicio (`node dist/db/migrate.js && node dist/index.js`), debe ser estrictamente idempotente. `CREATE TYPE` en Postgres falla si el enum ya existe. Además, un solo archivo monolithic impediría evolucionar la base de datos sin romper instancias ya migradas.
- **Decisión**:
  1. Dividir las migraciones en archivos SQL numerados en `backend/src/db/migrations/` (`001_initial_schema.sql`, etc.).
  2. Implementar una tabla de control `schema_migrations (version text primary key, applied_at timestamptz default now())`.
  3. Ejecutar las migraciones pendientes dentro de una transacción.
  4. Generar automáticamente un bundle TypeScript (`migrationsMap.ts`) en el prebuild para que viaje compilado a `dist/` sin utilidades de copia externas.
- **Alternativas descartadas**:
  - *ORM pesado (Prisma/TypeORM)*: Demasiada sobrecarga y dependencias binarias para el monorepo.
  - *Un solo archivo `schema.sql`*: No permitía aplicar cambios incrementales en producción.

---

## ADR 003: Bootstrap Seguro del Primer Administrador en Producción
- **Fecha**: 2026-10-12
- **Estado**: Aceptada
- **Contexto**: El seed con usuarios demo (`demo123`) es un riesgo de seguridad en servidores públicos. A su vez, el endpoint de auto-registro `/api/auth/register` prohíbe explícitamente registrar roles `encargado` o `instructor`. Por tanto, una base de datos desplegada en Render iniciaría sin administradores.
- **Decisión**: Implementar `bootstrapAdmin` al finalizar las migraciones. Si la tabla `usuarios` no contiene ningún usuario con rol `encargado`, y existen las variables de entorno `ADMIN_DOCUMENT` y `ADMIN_PASSWORD`, se inserta automáticamente el primer encargado con contraseña cifrada en bcrypt.
- **Alternativas descartadas**:
  - *Habilitar rol encargado en el formulario de registro*: Vulnerabilidad crítica que permite a cualquier usuario ganar privilegios.
  - *Correr el seed demo en producción*: Expone contraseñas conocidas (`demo123`) públicamente.

---

## ADR 004: HashRouter para Despliegue en GitHub Pages
- **Fecha**: 2026-10-12
- **Estado**: Aceptada
- **Contexto**: GitHub Pages sirve sitios estáticos. Con `BrowserRouter` y la subruta base `/Poryecto-Fromativo-/`, al recargar una ruta como `/encargado/inicio` el servidor de GitHub responde 404 porque no existe un archivo HTML físico en esa subruta, requiriendo un truco con `404.html`.
- **Decisión**: Adoptar `HashRouter` (`#/login`, `#/aprendiz/inicio`, etc.).
- **Consecuencias**: Las recargas en cualquier página funcionan de forma transparente en GitHub Pages y en local, sin configuraciones complejas de rewrite.
- **Alternativas descartadas**:
  - *BrowserRouter con script de redirección 404.html*: Frágil, añade destellos de carga y problemas de sincronización de estado.
  - *Navegación manual con `window.history.pushState`*: No actualizaba correctamente la UI ni permitía botones de retroceso/avance del navegador.

---

## ADR 005: Almacenamiento de JWT en LocalStorage para Monorepo Cross-Domain
- **Fecha**: 2026-10-12
- **Estado**: Aceptada
- **Contexto**: El frontend se aloja en `burbano52100.github.io` y el backend en `gastrosena-backend.onrender.com`. Al ser dominios distintos, las cookies `HttpOnly` requieren configuración de `SameSite=None; Secure`, políticas estrictas de CORS y enfrentan bloqueo por políticas de privacidad de navegadores modernos contra cookies de terceros.
- **Decisión**: Conservar el token JWT en `localStorage` y enviarlo mediante el encabezado `Authorization: Bearer <token>`.
- **Consecuencias**: Adecuado y estándar para este proyecto formativo distribuido entre GitHub Pages y Render.
- **Alternativas descartadas**:
  - *Cookies HttpOnly SameSite=None*: Bloqueadas frecuentemente por navegadores al estar frontend y backend en dominios distintos de nivel superior.

---

## ADR 006: Eliminación del Header de Confianza `x-user-role`
- **Fecha**: 2026-10-12
- **Estado**: Aceptada
- **Contexto**: El prototipo anterior confiaba en el header `x-user-role` enviado desde el cliente, permitiendo a cualquier aprendiz enviar `x-user-role: encargado` y acceder a funciones restringidas.
- **Decisión**: El middleware `requireRole` lee el rol **exclusivamente** desde el payload del JWT firmado y verificado con `JWT_SECRET`. Se eliminó el header `x-user-role` tanto en el cliente como en el servidor.

---

## ADR 007: Login solo con documento y contraseña
- **Fecha**: 2026-11-02
- **Estado**: Aceptada
- **Contexto**: El login pedía elegir el tipo de cuenta y, para aprendices, la ficha. El backend ya conoce el rol de cada usuario, y pedirlo en el formulario solo agregaba pasos y errores (un aprendiz que marcaba "Instructor" recibía "Credenciales inválidas").
- **Decisión**: `POST /api/auth/login` recibe `{ document, password }`. El rol sale de `usuarios.rol`, viaja en el JWT y en la respuesta, y el frontend redirige a `#/{rol}/inicio`. Cualquier `accountType` enviado se ignora. El mensaje de error sigue siendo genérico. El registro sí pide tipo de cuenta, pero solo ofrece Aprendiz e Invitado.

## ADR 008: Períodos de ventas "en curso" en hora de Colombia
- **Fecha**: 2026-11-02
- **Estado**: Aceptada
- **Decisión**: En `GET /api/ventas`, Día = hoy, Semana = desde el lunes, Mes = desde el día 1, y trimestre, semestre y año calendario, todos en `America/Bogota`. Se separan almuerzos servidos (incluye gratis), ingresos cobrados (`estado_pago = 'pagado'`) y por cobrar (`'pendiente'`).
- **Alternativa descartada**: últimos N días (por ejemplo, "Mes" = últimos 30 días), porque no coincide con los cortes que usa el comedor.

## ADR 009: Un pago de deuda marca las ventas más antiguas que alcanza a cubrir
- **Fecha**: 2026-11-02
- **Estado**: Aceptada
- **Contexto**: Pagar la deuda de un instructor no cambiaba el `estado_pago` de sus ventas, así que "por cobrar" en Ventas no cuadraba con la Cartera.
- **Decisión**: `POST /api/deudas/:id/pagar` corre en una transacción. Tras el abono, siguen pendientes las ventas más recientes cuyo total cubre el saldo restante; las demás pasan a `pagado`. Al saldar la deuda, todas quedan pagadas. Así, el total pendiente de las ventas nunca supera el saldo de la deuda en más de un almuerzo.

## ADR 010: "Reservado" y "Consumido" según la fecha del menú
- **Fecha**: 2026-11-02
- **Estado**: Aceptada
- **Contexto**: La base de datos no registra la entrega física del almuerzo.
- **Decisión**: Una reserva se muestra como **Reservado** mientras su menú sea de hoy o de un día futuro, y como **Consumido** cuando ese día ya pasó.
- **Alternativa descartada por ahora**: agregar una marca de entrega (migración nueva y un botón "Entregado" para el Encargado). Queda como mejora si se necesita controlar la entrega.

## ADR 011: Las reservas pendientes de aprendiz se guardan como `efectivo`
- **Fecha**: 2026-11-02
- **Estado**: Aceptada
- **Decisión**: Las reservas nuevas de aprendices no beneficiarios se guardan con `metodo_pago = 'efectivo'` y `estado_pago = 'pendiente'`, porque se pagan en la ventanilla. Antes se guardaban como `saldo`, que no se usa en ningún flujo. La interfaz muestra solo `estado_pago`. No se migraron los datos anteriores.

## ADR 012: Horario de reservas validado en el servidor
- **Fecha**: 2026-11-02
- **Estado**: Aceptada
- **Decisión**: `POST /api/consumos/reservar` solo acepta reservas de 7:00 a. m. a 9:00 p. m. (hora de Colombia; desde el ADR 036, de 7:00 a 9:00 a. m.) y responde `409` fuera de ese horario. `GET /api/menus/activo` informa `horario`, `reservable` y `motivo_no_reservable` para que el frontend deshabilite el botón con el motivo. Se usa el reloj de Node (`Date`) para poder fijarlo en los tests.

## ADR 013: PostgreSQL local, sin Docker
- **Fecha**: 2026-11-02
- **Estado**: Aceptada
- **Decisión**: Se eliminó `docker-compose.yml`. El desarrollo usa PostgreSQL instalado localmente, y la CI usa un servicio `postgres:16` de GitHub Actions.

## ADR 014: El token se valida contra la cuenta vigente
- **Fecha**: 2026-11-04
- **Estado**: Aceptada
- **Contexto**: El JWT dura 7 días y `authenticateToken` confiaba en él sin consultar la base. Una cuenta desactivada, o un encargado al que se le quitaba el rol, seguía entrando con su token hasta que vencía.
- **Decisión**: En cada petición protegida se busca al usuario por `id` (llave primaria) y se exige `activo = true`. `req.user`, incluido el rol, se arma con los datos de la base. Si la cuenta no existe o está inactiva responde `401`, y el frontend cierra la sesión.
- **Costo**: una consulta por llave primaria en cada petición, aceptable para el volumen del comedor.
- **Alternativa descartada**: tokens de pocos minutos con *refresh token*. Requiere más infraestructura y aun así deja una ventana abierta.
- **Relacionado**: el rate limit del login ahora cuenta solo los intentos fallidos (`skipSuccessfulRequests`), para que los aprendices que comparten la IP del wifi no se bloqueen entre sí.

## ADR 015: Cuentas de instructor y encargado por solicitud aprobada
- **Fecha**: 2026-11-04
- **Estado**: Aceptada (amplía los ADR 003 y 007)
- **Contexto**: El registro público solo permitía aprendiz e invitado. Abrirlo a encargado daría privilegios a cualquiera (ADR 003), pero no existía ninguna forma de crear instructores ni encargados desde la aplicación.
- **Decisión**:
  - El registro ofrece los 4 tipos de cuenta. Para instructor y encargado no se crea el usuario: se guarda una fila en `solicitudes_cuenta` (migración 005) con la contraseña ya cifrada, y se responde `202` sin token.
  - **Cualquier encargado** aprueba o rechaza desde la sección "Solicitudes de cuenta" de su panel. Al aprobar, se crea el usuario en la misma transacción.
  - Si la persona intenta entrar antes de la aprobación, con la contraseña correcta ve si su solicitud está pendiente o fue rechazada (con el motivo). Con una incorrecta recibe el error genérico de siempre.
  - Tabla aparte y no `usuarios.activo = false`: una cuenta pendiente nunca aparece en listas de instructores, fichas, cartera ni reportes, y "pendiente" no se confunde con "desactivada".
- **Alternativas descartadas**:
  - *Que solo el Encargado General apruebe encargados*: requiere distinguir un superadministrador (columna y reglas nuevas). Se puede agregar después sin cambiar la tabla.
  - *Que el encargado cree cuentas directamente*: obliga al encargado a conocer o inventar la contraseña de la otra persona.


## ADR 016: Sin perfil invitado; Almuerzos Invitados registrados por el encargado
- **Fecha**: 2026-11-16
- **Estado**: Aceptada (reemplaza el registro de invitados de los ADR 007 y 015)
- **Contexto**: El perfil "invitado" obligaba a una persona externa a crear una cuenta para comprar un almuerzo a $8.000, y su compra quedaba `pagado` aunque se pagara en la caja (pendiente de la fase 6). En la práctica los almuerzos de externos los cobra el encargado en la ventanilla, a veces para un grupo, y con tarifas distintas según quién sea el invitado.
- **Decisión**:
  - Se elimina el perfil: el rol `invitado` sale del enum `rol_usuario`, de los tipos y esquemas del frontend y del backend, de las rutas (`#/invitado/inicio`) y del Menú del Día (`precio_invitado`). La migración 006 borra los usuarios invitados y sus datos sin tocar el resto de la base. El registro con `accountType: "invitado"` responde `400` y un token antiguo de invitado responde `401` (ADR 014).
  - Nueva sección del encargado, **Almuerzos Invitados**, con tres tipos de tarifa fija: instructores $10.000, aprendices $5.000 y corrientes $11.000. El encargado indica el **número de personas** y el total (personas × tarifa) se calcula en vivo. Tabla `almuerzos_invitados` (migración 007) con un registro por grupo.
  - Las tarifas y el máximo de personas por registro (500) se definen en un solo lugar, `backend/src/config/almuerzosInvitados.ts`. El frontend las lee de `GET /api/almuerzos-invitados/tarifas` y el servidor siempre cobra con ellas, ignorando cualquier precio del cliente.
  - Cada registro copia su `precio_unitario` y su `total` es una columna generada: si las tarifas cambian, el histórico no cambia. Al editar se puede corregir personas, nombre y fecha; el tipo y el precio guardado no cambian.
  - Los registros se pagan al registrarlos, así que suman en Ventas como cobrados: almuerzos servidos, ingresos, gráfico y transacciones, con desglose por tipo. El encabezado del panel también los incluye.
  - El precio por defecto de una visita institucional, que antes salía de `precio_invitado`, ahora es la tarifa `corriente`.
- **Alternativas descartadas**:
  - *Tarifas en una tabla de configuración editable*: requiere pantalla y permisos para editarla. Con una constante en el backend basta un cambio de código, y la tabla se puede agregar después sin cambiar los registros.
  - *Conservar el rol invitado sin usarlo*: deja código y datos muertos y la posibilidad de crear cuentas que ya no tienen panel.

## ADR 017: Auditoría, configuración y alertas
- **Fecha**: 2026-11-17
- **Estado**: Aceptada
- **Contexto**: Con varios encargados y el coordinador tocando dinero, cuentas e inventario, hacía falta saber quién hizo qué y cuándo. Algunos números (el cupo de beneficiarios, el margen de la sugerencia de preparación) estaban fijos en el código, y el sistema no tenía cómo avisarle al encargado de algo que pasó sin que él lo viera.
- **Decisión**:
  - Tabla `auditoria` (migración 009) de solo inserción: dos triggers rechazan cualquier `UPDATE` o `DELETE`. Cada registro guarda usuario, nombre y rol (copiados, sin llave foránea, para que sobrevivan si se borra el usuario), acción, entidad, id y los datos antes y después en JSONB. `registrarAuditoria` se llama dentro de la misma transacción del cambio, así no queda un cambio sin su registro.
  - `GET /api/auditoria` (encargado y coordinador) filtra por fecha, usuario, entidad y acción; `GET /api/auditoria/opciones` da los valores para los filtros.
  - Tabla `configuracion` (clave → valor JSONB) con `beneficiarios_cupo_maximo` (50), `sugerencia_margen_pct` (10) y `sugerencia_semanas` (4). El encargado la cambia en Inventario → Configuración (`GET`/`PUT /api/configuracion`), dentro de límites que valida el servidor, y cada cambio queda en la auditoría.
  - Tabla `alertas` para el encargado: stock insuficiente al descontar una receta, menú sin receta, beneficio finalizado, beneficiario inactivo y cupo liberado (y desde el ADR 034, stock bajo y materiales vencidos o por vencer). `GET /api/alertas`, `PATCH /api/alertas/:id/leida` y `POST /api/alertas/leer-todas`.
- **Consecuencias**: la auditoría crece sin límite y no se puede borrar desde el sitio web; en la base gratuita de Render hay que vigilar su tamaño. El panel solo muestra el número de alertas sin leer: todavía no hay una pantalla para leerlas una por una.

## ADR 018: Rol coordinador
- **Fecha**: 2026-11-17
- **Estado**: Aceptada (reemplaza la aprobación por cualquier encargado del ADR 015)
- **Contexto**: Cualquier encargado aprobaba las cuentas de aprendices e instructores, y las fichas se cargaban una por una. En el centro, quien administra las cuentas y las fichas es la coordinación académica, no el comedor.
- **Decisión**:
  - Nuevo rol `coordinador` (migración 010, aparte porque PostgreSQL no deja usar un valor de enum en la misma transacción que lo crea), con su propio panel.
  - `usuarios.estado` (`pendiente`, `activo`, `inactivo`, `rechazado`, migración 011) reemplaza al booleano `activo`, que se conserva como columna generada para no romper consultas viejas. Las solicitudes pendientes de la migración 005 pasan a ser cuentas pendientes.
  - El coordinador aprueba o rechaza (con motivo) las cuentas, activa y desactiva usuarios, restablece contraseñas (la persona debe cambiarla al entrar: `debe_cambiar_clave`) y activa o finaliza fichas. Desactivar una cuenta o finalizar una ficha termina los beneficios de esos aprendices y avisa al encargado.
  - Carga masiva desde `.xlsx` o `.csv` (máximo 5 MB y 2.000 filas): primero una vista previa que valida fila por fila, después la confirmación que crea solo las válidas. Cada carga guarda su historial y un archivo de resultado descargable; hay plantillas para instructores y aprendices.
  - El registro público solo ofrece aprendiz e instructor. El primer coordinador lo crea `bootstrapAdmin.ts` con `COORDINADOR_*`, como el primer encargado con `ADMIN_*`.

## ADR 019: Beneficios con cupo y lista de espera
- **Fecha**: 2026-11-17
- **Estado**: Aceptada
- **Contexto**: Ser beneficiario era un booleano (`usuarios.es_beneficiario`) sin fechas, sin motivo y sin límite. Bienestar necesita un cupo, saber desde cuándo y hasta cuándo es cada apoyo, por qué terminó y quién sigue cuando se libera un cupo.
- **Decisión**:
  - Tabla `beneficios` (migración 013): un registro por cada alta, con estado (`activo`, `en_espera`, `finalizado`), fechas de inicio y fin, prioridad (1 = la más alta) y motivo de fin (fecha cumplida, retiro, inasistencias, mal uso, información falsa, cuenta desactivada, ficha finalizada u otro). Un solo beneficio vigente por aprendiz.
  - El cupo es `beneficiarios_cupo_maximo` (ADR 017). Si no hay cupo, el alta queda en lista de espera, ordenada por prioridad y fecha. Cuando un cupo se libera, el sistema avisa al encargado quién es el primero de la lista; el encargado lo confirma.
  - `usuarios.es_beneficiario` se conserva para la reserva a $0 y un trigger lo mantiene igual a "tiene un beneficio activo".
  - Cada hora el servidor termina los beneficios cuya fecha de fin ya pasó (también antes de cada reserva).

## ADR 020: Descuento del inventario por receta
- **Fecha**: 2026-11-17
- **Estado**: Aceptada (el ADR 034 lleva el stock a 3 decimales)
- **Contexto**: El inventario solo bajaba con salidas manuales, así que nunca coincidía con lo que se cocinaba.
- **Decisión**:
  - Cada menú del día puede tener una receta (`menus_dia.receta_id`, migración 014). Cada almuerzo vendido, cada registro de Almuerzos invitados y cada almuerzo especial entregado descuenta los ingredientes de esa receta con una salida en el kardex que apunta a lo que la generó (`referencia_tipo`, `referencia_id`).
  - Si el stock no alcanza, la venta no se bloquea: se descuenta lo que haya (el stock nunca queda negativo) y se crea la alerta `stock_insuficiente` con lo que faltó.
  - Anular una reserva o borrar un registro de invitados devuelve exactamente lo que se descontó, con un movimiento inverso.
  - Un menú sin receta no descuenta nada; el encargado recibe una alerta `menu_sin_receta` una sola vez por menú.

## ADR 021: Cierre de caja diario
- **Fecha**: 2026-11-17
- **Estado**: Aceptada (el ADR 031 cambia lo esperado)
- **Contexto**: No había un momento en que el día quedara cuadrado: cualquier venta o pago se podía cambiar después.
- **Decisión**:
  - Tabla `cierres_caja` (migración 015), un cierre por fecha de Colombia, con lo esperado, lo recibido, la diferencia y quién cerró.
  - Mientras el día está cerrado no se crean, editan ni borran reservas, registros de invitados ni pagos de esa fecha (`verificarDiaAbierto` responde `409`).
  - Reabrir exige motivo y queda en la auditoría. `GET /api/cierres-caja/resumen`, `GET /api/cierres-caja`, `POST /api/cierres-caja` y `POST /api/cierres-caja/:fecha/reabrir`.

## ADR 022: Calificación del almuerzo
- **Fecha**: 2026-11-17
- **Estado**: Aceptada
- **Contexto**: El buzón de sugerencias recoge quejas sueltas, pero el comedor quería saber cómo le fue a cada menú.
- **Decisión**:
  - Aprendices e instructores califican de 1 a 5 estrellas, con un comentario opcional, el almuerzo que reservaron (migración 016). Una calificación por persona y menú, que se puede editar hasta que termina ese día.
  - El encargado ve el promedio y los comentarios por menú sin el nombre de quien calificó, para que la gente opine con libertad.

## ADR 023: Recordatorios de deuda por correo
- **Fecha**: 2026-11-17
- **Estado**: Aceptada
- **Contexto**: Los instructores que fían acumulan deuda y el encargado los llamaba uno por uno.
- **Decisión**:
  - Desde la Cartera de deudas el encargado envía un recordatorio a un instructor o a todos los que deben. Se envía con Nodemailer usando `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`; sin `SMTP_HOST` el correo solo se imprime en el log ("modo prueba").
  - Como máximo un recordatorio enviado por instructor cada 24 horas. Los omitidos (sin correo o ya avisado) también quedan con su motivo en `recordatorios_deuda` (migración 017).

## ADR 024: Almuerzos especiales por contrato
- **Fecha**: 2026-11-24
- **Estado**: Aceptada
- **Contexto**: El encargado del comedor contó que el menú es el mismo para todos, salvo cuando una dependencia del SENA pide almuerzos especiales: Bienestar al Aprendiz, la Regional o Dirección General, casi siempre para directivos y bajo un contrato. Ese menú cambia y el precio es más alto. No encaja en Almuerzos Invitados (ventanilla, tarifa fija, pago inmediato) ni en Visitas institucionales (menú normal a precio fijo).
- **Decisión**:
  - Sección nueva del encargado, **Almuerzos especiales**, con la tabla `almuerzos_especiales` (migración 018). Cada pedido guarda quién lo pide, el responsable, el número de contrato (opcional), la fecha, las personas, qué se sirve, una receta opcional y el precio por persona. El total (personas × precio) es una columna generada.
  - Flujo: `programado` → `entregado` → pagado. Mientras está programado se puede cancelar; entregado ya no.
  - Al marcarlo entregado (el día del pedido o después) se descuentan de la bodega los ingredientes de su receta por cada persona (ADR 020), con `referencia_tipo = 'almuerzo_especial'` en el kardex. Sin receta no se descuenta nada y la respuesta lo avisa.
  - El pago se registra cuando el contrato paga, y solo después de la entrega. Desde ese momento cuenta en Ventas por la fecha del pago: totales, gráfico (tercer color) y transacciones (`origen = 'especial'`, con la dependencia y el contrato). También suma en las ventas de hoy del encabezado del encargado.
  - No entra al cierre de caja: el contrato no paga en efectivo en la ventanilla.
- **Pendiente relacionado**: la porción del aprendiz, la del instructor y la del visitante son distintas. El descuento por receta todavía usa la misma cantidad para todos; se ajustará cuando cocina dé las medidas.
- **Alternativas descartadas**:
  - *Un tipo "especial" dentro de Visitas institucionales*: mezcla dos procesos distintos (quién pide, cómo se cobra y qué se sirve).
  - *Contarlo en Ventas el día de la entrega*: mostraría como cobrado un dinero que el contrato todavía no ha pagado.

## ADR 025: Precio del almuerzo para instructores
- **Fecha**: 2026-11-24
- **Estado**: Aceptada
- **Contexto**: El aprendiz y el instructor pagan precios distintos por el mismo almuerzo. El menú solo tenía `precio_aprendiz` y el instructor pagaba ese mismo valor; solo Almuerzos invitados distinguía tarifas (ADR 016).
- **Decisión**:
  - Cada menú guarda `precio_instructor` (migración 019) y el encargado lo escribe al publicarlo, junto al de aprendices. El formulario arranca en $10.000, la tarifa de instructores de Almuerzos invitados.
  - La reserva del instructor se cobra con ese precio y suma ese valor a su deuda mensual. `GET /api/menus/activo` le muestra su precio en `precio_aplicable`.
  - `NULL` significa "el mismo precio del aprendiz": así quedan los menús publicados antes, que se cobraron así. Las ventas guardan su `precio_cobrado`, así que el histórico y las deudas ya registradas no cambian.
- **Alternativa descartada**: *una tarifa fija en el código, como en Almuerzos invitados*. El precio del aprendiz ya se define en cada menú; poner el del instructor al lado evita tener dos lugares distintos para lo mismo.

## ADR 026: El instructor elige fiado o pago en la ventanilla
- **Fecha**: 2026-11-24
- **Estado**: Reemplazada por el ADR 027 (las reservas nuevas se pagan con el código QR; lo fiado antes sigue en Cartera)
- **Contexto**: Todo almuerzo de instructor quedaba fiado: se sumaba a su deuda del mes y se cobraba en Cartera de Deudas. Algunos instructores prefieren pagarlo en el momento.
- **Decisión**:
  - Al confirmar la reserva, el instructor elige **Fiado** (por defecto) o **Pago en la ventanilla**. La API recibe `forma_pago: 'fiado' | 'contado'`; sin valor es fiado, como antes.
  - Fiado: `metodo_pago = 'credito'` y suma a la deuda. De contado: `metodo_pago = 'efectivo'`, queda pendiente y no toca la deuda.
  - El encargado cobra los de contado en Grupos, en la tarjeta "Instructores que pagan en la ventanilla" (`GET /api/grupos/instructores-contado`), con el mismo Pagado / No pagado de los aprendices. Los fiados siguen yendo a Cartera.
  - Pagar una deuda marca como pagados solo los almuerzos fiados. Cancelar una reserva solo baja la deuda si era fiada.
  - El cierre de caja espera el dinero de los de contado (`instructores_contado`) y deja los fiados como crédito informativo.
  - El historial del instructor marca con "Fiado" los almuerzos cargados a su cuenta.

## ADR 027: Pago con el código QR y lectura del comprobante
- **Fecha**: 2026-11-25
- **Estado**: Aceptada (reemplaza el ADR 026; el ADR 028 devuelve al instructor la opción de fiar)
- **Contexto**: El comedor recibe los pagos con el código QR de Bancolombia del Centro de Gestión ("CENTR GEST SURCOLOM"). Se quiere que todo almuerzo se pague así, que la persona suba la captura del comprobante y que el sistema la revise sola: que sea de hoy, por el valor del almuerzo, a la hora de la reserva y que no se use dos veces, aunque la suban desde otra cuenta. No hace falta confirmar con el banco que el dinero llegó. Debe ser gratis.
- **Decisión**:
  - Aprendices e instructores pagan con el QR; ya no hay fiado ni ventanilla para reservas nuevas (la API ignora `forma_pago`). Los beneficiarios siguen en $0 sin pagar. Lo fiado antes del cambio se sigue cobrando en Cartera.
  - Al reservar, la venta queda `metodo_pago = 'qr'`, `pendiente` y con `vence_en` = ahora + 15 minutos: la porción queda apartada. Si no llega un comprobante válido a tiempo, la reserva se anula y se devuelven la porción y los ingredientes (`liberarReservasVencidas`, cada minuto y antes de reservar, mostrar el menú o subir un comprobante).
  - El comprobante se sube a `POST /api/consumos/:id/comprobante` (la imagen es el cuerpo: PNG, JPG o WEBP de hasta 5 MB). Lo lee **Tesseract** (tesseract.js, OCR gratuito ya entrenado para español; no se entrena ningún modelo) y unas reglas sacan banco, valor, fecha, hora, número y destinatario. Las capturas de pantalla de las apps se leen con confianza de 90 a 95.
  - Resultado: **aceptado** si todo cuadra (la reserva queda pagada); **rechazado** si es de otro día, de otro valor, de más de una hora antes de la reserva, ya usado o no parece un comprobante (puede subir otro mientras no venza); **en revisión** si falta algún dato, la imagen no es nítida o el OCR falla. En revisión la porción no vence y el encargado decide en "Pagos con QR" (`/api/comprobantes`), viendo la captura.
  - Un comprobante no se usa dos veces: la huella SHA-256 de la imagen y el par banco + número son únicos entre los aceptados y en revisión (índices parciales en `comprobantes_pago`), sin importar la cuenta.
  - Se guarda cada intento con lo que leyó el OCR. La imagen solo se guarda mientras está en revisión, para no llenar la base gratuita.
  - El cierre de caja informa aparte lo pagado con QR (`qr_pagados`, `qr_pendientes`): ese dinero llega a la cuenta, no a la caja.
- **Consecuencias**: el sistema no prueba que el dinero llegó; una captura editada podría pasar. El encargado debe cruzar de vez en cuando "Pagos con QR" con los movimientos de la cuenta. El backend descarga una vez los datos del español de Tesseract (necesita internet la primera vez) y usa ~1 s de CPU por comprobante; por eso hay un límite de 20 comprobantes cada 10 minutos por usuario. El dueño del QR se reconoce por `DESTINATARIO_PAGO_QR` (por defecto `SURCOLOM`).

## ADR 028: El instructor puede fiar el almuerzo
- **Fecha**: 2026-11-25
- **Estado**: Aceptada (amplía el ADR 027)
- **Contexto**: Con el pago por QR (ADR 027) el instructor perdió la opción de fiar. Se pide un botón "Fiar" en su perfil que reserve el almuerzo de una vez, sin pasar por el QR.
- **Decisión**:
  - En la tarjeta del menú, el instructor ve "Fiar" junto a "Solicitar almuerzo". Un clic reserva el almuerzo con `forma_pago: 'fiado'`: la venta queda `metodo_pago = 'credito'`, `pendiente`, sin `vence_en` (no hay comprobante que esperar), y su valor se suma a la deuda abierta del instructor o abre una.
  - "Solicitar almuerzo" sigue siendo el pago con QR. La API acepta `forma_pago` = `qr` (o sin valor) y `fiado`; `contado` ya no existe (`400`). Un aprendiz que envía `fiado` recibe `403`.
  - Lo fiado se cobra en Cartera de Deudas, se ve en Mi cuenta y en el historial marcado como "Fiado", y el cierre de caja lo informa como crédito. Cancelar un fiado baja la deuda.

## ADR 029: Entrega del almuerzo, aparte del pago
- **Fecha**: 2026-11-28
- **Estado**: Aceptada
- **Contexto**: De 7 a 9 am la persona reserva y paga con el código QR (ADR 027) o el instructor fía (ADR 028), y con el conteo de ventas gastronomía sabe cuánto cocinar. A las 12 m se entrega el almuerzo y el rostro de la persona debe confirmar que pagó. Hasta ahora `ventas` solo guardaba el pago (`estado_pago`) y la anulación (`estado`), no si el almuerzo ya se entregó. El reconocimiento facial lo hacen otros compañeros y se integrará después.
- **Decisión**:
  - La migración 021 agrega a `ventas` `entregado_en` (NULL = falta entregar) y `entregado_por` (quién la marcó). `metodo_verificacion`, que existía desde la migración 001 sin usarse, guarda cómo se confirmó la entrega: `manual` ahora, `facial` después.
  - `POST /api/entregas` (encargado) marca la entrega con `{ venta_id }` o con `{ usuario_id }` (la reserva de hoy de esa persona) y `metodo`. Solo se entrega una reserva del menú de hoy, no anulada, y pagada, gratis (beneficiario) o fiada por un instructor. Una reserva con QR que falta pagar, una anulada, la de otro día o una ya entregada responden `409` con el motivo. El `UPDATE` exige `entregado_en IS NULL`, así que dos marcas a la vez no entregan dos veces. Cada entrega queda en la auditoría (`marcar_entregado`).
  - La lógica vive en `services/entregas.service.ts` (`marcarEntrega`). El módulo facial puede llamar al endpoint con `{ usuario_id, metodo: 'facial' }` o a la función directamente: solo necesita saber a quién reconoció, no el id de la venta.
  - La tarjeta del menú del aprendiz y del instructor muestra "Pagado · falta entregar" (o "Gratis" / "Fiado · falta entregar") y luego "Entregado" con la hora. El historial también dice "Entregado".
  - En Grupos, cada persona de la ficha tiene su pago y el botón **Entregar** (mientras llega el reconocimiento facial); lo entregado muestra un chip con la hora. Las fichas cuentan cuántos entregados llevan y la franja de cifras dice cuántos faltan. La tarjeta de instructores ahora lista a todos los que reservaron hoy (`GET /api/grupos/instructores-hoy`), fiados incluidos, para poder entregarles. En Ventas cada reserva entregada lleva el chip "Entregado" y el CSV una columna de entrega.
  - Un almuerzo entregado no se puede cancelar ni volver a "No pagado".
  - Si el encargado marca una entrega por error, la deshace en Grupos con el botón junto al chip "Entregado" (`DELETE /api/entregas/:ventaId`). Solo el mismo día del menú; queda en la auditoría como `revertir`.
- **Consecuencias**: Cuando llegue el reconocimiento facial habrá que decidir si el módulo usa la sesión del encargado de turno o una credencial propia; hoy el endpoint solo acepta al encargado.

## ADR 030: Almuerzos pagados que nadie recogió
- **Fecha**: 2026-11-28
- **Estado**: Aceptada (amplía el ADR 029)
- **Contexto**: Con la entrega registrada (ADR 029) se puede saber quién pagó y no vino por su almuerzo. El comedor quiere saber cuánta comida sobró y a quién le faltó recoger.
- **Decisión**:
  - "Sin recoger" es una reserva no anulada del menú de ese día, pagada, gratis o fiada, y sin `entregado_en`. Lo que falta pagar con el QR no cuenta: esa porción se libera sola al vencer.
  - `GET /api/entregas/sin-recoger?fecha=` (encargado, hoy por defecto) da la lista (nombre, cédula, rol, ficha, valor, si es fiado o gratis), cuántos son y su valor.
  - El resumen del cierre de caja (`GET /api/cierres-caja/resumen`) trae `sin_recoger: { almuerzos, valor }`. No cambia lo esperado en caja: esos almuerzos ya se pagaron o se fiaron.
  - En Grupos, desde las 12 m, la tarjeta "Aún no recogen su almuerzo" lista a esas personas con el botón Entregar. Antes de las 12 m no aparece, porque todavía nadie ha recogido.
- **Consecuencias**: el número se guarda solo en el resumen calculado, no en la fila del cierre; si después se marca o se deshace una entrega de ese día, el resumen cambia. El encargado lo ve en la sección "Cierre de caja" del sitio web, junto al efectivo esperado, lo contado y la diferencia; ahí también cierra y reabre la caja (con motivo) y ve los cierres de los últimos 30 días.

## ADR 031: El cierre de caja compara con la cuenta del QR
- **Fecha**: 2026-11-28
- **Estado**: Aceptada (cambia lo esperado del ADR 021)
- **Contexto**: Todo se paga con el código QR de Bancolombia (ADR 027): ya no hay efectivo que contar. El cierre esperaba efectivo de aprendices, instructores de contado, invitados y abonos de deuda, y dejaba el QR aparte.
- **Decisión**:
  - `ingresos_esperados` es lo que debe llegar ese día a la cuenta: reservas pagadas con QR (comprobantes aceptados) + almuerzos invitados + abonos a la Cartera de deudas. Si ese día hubo reservas en efectivo o de contado de antes del QR (ADR 026), también se suman.
  - `ingresos_recibidos` es lo que el encargado ve en los movimientos de Bancolombia de ese día. La API no cambia de forma; solo de significado.
  - La pantalla "Cierre de caja" dice "Recibido en la cuenta" en lugar de "Efectivo contado", separa lo que debe llegar a la cuenta de lo que no (QR sin confirmar, fiado, pagados sin recoger) y avisa si hay pagos con QR sin confirmar antes de cerrar.
- **Consecuencias**: los cierres guardados antes de este cambio conservan sus valores, calculados sin el QR. Un comprobante aprobado después del cierre exige reabrir la caja de ese día para que cuente. Los almuerzos invitados y los abonos de deuda también se pagan con el QR (confirmado el 2026-11-29): en el comedor no se recibe efectivo.

## ADR 032: Cancelar una visita institucional
- **Fecha**: 2026-11-29
- **Estado**: Aceptada (amplía la migración 012)
- **Contexto**: Una visita se podía registrar y marcar como realizada, pero no cancelar. Si el colegio avisaba que no venía, la visita quedaba "programada" para siempre y seguía contando como pendiente. El estado `cancelada` existía en el enum desde la migración 001 sin usarse. Además, la pantalla había perdido el botón para marcarla como realizada; solo quedaba el endpoint.
- **Decisión**:
  - `PATCH /api/visitas/:id/cancelar` con `{ motivo }` (obligatorio, de 3 a 300 caracteres). Solo se cancela una visita programada, de cualquier fecha. Una ya realizada o ya cancelada responde `409`, y una cancelada tampoco se puede marcar como realizada.
  - La migración 022 agrega `fecha_hora_cancelada`, `cancelada_por` y `motivo_cancelacion`, con un CHECK que no deja el motivo vacío. La cancelación queda en la auditoría (`cancelar`).
  - En la tabla de visitas cada fila muestra su estado (Programada, Realizada, Cancelada con el motivo debajo). Las programadas tienen dos botones: **Realizada** (con confirmación, activo desde el día de la visita) y **Cancelar** (abre un formulario con el motivo).
  - Una visita cancelada no cuenta en las cifras del mes ni como pendiente.
- **Pendiente relacionado**: marcar una visita como pagada sigue sin pantalla (`estado_pago` existe en la tabla).

## ADR 033: Los menús de días pasados se cierran solos
- **Fecha**: 2026-11-29
- **Estado**: Aceptada
- **Contexto**: Un menú solo pasaba a `completado` cuando se publicaba otro activo el mismo día. Los de días anteriores se quedaban `activo`, y si un día no se publicaba menú, la consulta del menú del día podía tomar el de ayer y dejar reservarlo.
- **Decisión**:
  - `cerrarMenusPasados()` (`services/menus.service.ts`) pasa a `completado` los menús `activo` o `agotado` con fecha anterior a hoy en Colombia y deja cada cierre en la auditoría (acción `cerrar`, hecho por el sistema). Los borradores no se tocan.
  - Corre al arrancar el servidor, cada hora y antes de mostrar el menú del día o la lista del encargado (como mucho una vez por minuto).
  - Por si el cierre no ha corrido, el menú del día y la reserva sin id solo toman menús de hoy o de días siguientes, y reservar un menú de un día pasado por su id responde `409`.
  - Un menú de un día pasado no se puede volver a abrir (`409`) ni publicar con fecha pasada (`400`). En el panel aparece como "Cerrado", con el botón de disponibilidad apagado, y el campo de fecha no deja elegir días pasados.
- **Consecuencias**: las ventas y entregas de esos días no cambian; el historial (Reservado o Consumido) ya dependía de la fecha del menú y no de su estado (ADR 010).

## ADR 034: Inventario con 3 decimales, costo promedio y avisos
- **Fecha**: 2026-11-29
- **Estado**: Aceptada (amplía el ADR 020)
- **Contexto**: `materiales.stock_actual` y `stock_minimo` tenían 2 decimales mientras el kardex, las mermas y las recetas usaban 3: 0,125 kg de arroz por plato se descontaba como 0,13. Una entrada con costo nuevo reemplazaba el costo del material, aunque el resto del stock se hubiera comprado más barato. Y solo había alerta cuando una receta no alcanzaba, no cuando un material bajaba del mínimo o se vencía.
- **Decisión**:
  - La migración 023 lleva `stock_actual` y `stock_minimo` a `NUMERIC(12,3)`. Entradas, salidas, mermas y el stock mínimo admiten 3 decimales en el backend y en los formularios. Ampliar la escala no cambia ningún valor guardado.
  - **Costo promedio ponderado**: una entrada con costo deja el material en (stock anterior × costo anterior + cantidad × costo de la compra) ÷ (stock anterior + cantidad), redondeado a 2 decimales. Si no había stock, queda el costo de la compra. Sin costo, la entrada se valora al costo actual y el promedio no cambia. Si el costo cambia, se recalculan las recetas que usan el material.
  - El kardex guarda en cada movimiento `costo_unitario` (lo que costó la compra) y `costo_promedio` (el costo después del movimiento), y la pantalla del Kardex los muestra en las entradas. El formulario de entrada muestra el promedio que va a quedar antes de guardar.
  - Nuevo estado **Vencido** (fecha de vencimiento anterior a hoy), aparte de **Venciendo** (hoy o en los próximos 5 días).
  - **Avisos**: `GET /api/inventario/avisos` lista los materiales vencidos, por vencer y en el mínimo o por debajo, calculados al consultar. En Control de stock aparecen arriba en la tarjeta "Necesita atención", solo si hay alguno. Además se guardan alertas para el encargado: `stock_bajo` cuando una salida, una merma o un descuento por receta deja el stock en el mínimo o por debajo (solo al cruzar el límite, no en cada venta), y `material_vencido` o `material_por_vencer` una vez por material y fecha de vencimiento, revisados al arrancar y cada hora.
- **Consecuencias**: el costo de las entradas viejas no se conoce (queda `NULL` en el kardex). El costo promedio solo cambia con entradas: corregirlo a mano sigue siendo posible editando el material.

## ADR 035: Versión de escritorio en SARA.exe
- **Fecha**: 2026-11-29
- **Estado**: Aceptada (convive con el despliegue en Render y GitHub Pages)
- **Contexto**: Se pidió poder correr SARA con un solo ejecutable en el computador del comedor, sin instalar Node.js ni PostgreSQL y sin depender de internet.
- **Decisión**:
  - `node escritorio/construir.mjs` arma la carpeta `dist-escritorio/SARA`: `SARA.exe` (Node SEA con `escritorio/sara.cjs`), `app/backend` (dist y dependencias de producción), `app/public` (el sitio web compilado con `VITE_API_URL=/api` y base `/`), `app/tessdata` (idioma español del OCR), `pgsql/` (bin, lib y share de un PostgreSQL instalado) y `SARA.config.json`.
  - Al abrirlo, `SARA.exe` crea la base la primera vez (`initdb` con datos en `datos/postgres`, solo en 127.0.0.1), la enciende, aplica las migraciones, crea el encargado y el coordinador de `SARA.config.json`, carga los datos demo si `datos_demo` es `true`, inicia el servidor y abre el navegador. Al cerrar la ventana apaga PostgreSQL.
  - Con `SARA_FRONTEND_DIR` el backend entrega también el sitio web, acepta peticiones cuyo `Origin` coincide con el host al que llegaron (localhost o la IP del computador en la red) y quita de la CSP `upgrade-insecure-requests` y HSTS, porque en la red del comedor se entra por http. Sin esa variable, todo funciona igual que antes.
  - `SARA_TESSDATA` le dice al lector de comprobantes dónde está `spa.traineddata`, así no necesita internet.
- **Consecuencias**: los celulares solo entran si están en la misma red Wi-Fi y el computador queda encendido con la ventana abierta. La carpeta pesa unos 350 MB. El JWT se firma con un secreto que se genera una vez en `datos/secreto.txt`. Las copias de seguridad son copiar la carpeta `datos` con SARA cerrado.

## ADR 036: Reservas de 7 a 9 a. m. y calificación después de recibir el almuerzo
- **Fecha**: 2026-11-30
- **Estado**: Aceptada (cambia el horario del ADR 012 y amplía el ADR 022)
- **Contexto**: El comedor confirmó que las reservas se reciben de 7:00 a 9:00 a. m.: con lo vendido en esas dos horas gastronomía sabe cuánto cocinar, y el almuerzo se entrega a las 12 m. El servidor aceptaba hasta las 9:00 p. m. La calificación del almuerzo (ADR 022) existía en la API pero no tenía pantalla, y se podía calificar con solo haber reservado, antes de comer.
- **Decisión**:
  - `HORARIO_RESERVA` pasa a `{ abre: '07:00', cierra: '09:00' }`. Fuera de ese horario la reserva responde `409` y el menú del día dice "Las reservas de almuerzo solo se reciben de 7:00 a. m. a 9:00 a. m.". El plazo de 15 minutos para subir el comprobante (ADR 027) sigue igual, así que una reserva de las 8:55 se puede pagar hasta las 9:10.
  - Solo se califica el almuerzo después de recibirlo (`ventas.entregado_en`, ADR 029). Antes, `GET /api/calificaciones/hoy` responde `puede_calificar: false` con el motivo y `POST` responde `403`.
  - Pantallas: en el inicio del aprendiz y del instructor aparece la tarjeta "¿Cómo estuvo el almuerzo?" con 1 a 5 estrellas y un comentario opcional, solo después de la entrega; se puede cambiar el mismo día. El encargado tiene la sección **Calificaciones** con los comentarios sin nombres, cuántas estrellas dan, el promedio por día y las calificaciones bajas.
