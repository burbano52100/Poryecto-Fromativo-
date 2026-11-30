# Especificación de la API REST — SARA

Contrato de endpoints del backend de SARA (Express 5 + TypeScript). Todos los endpoints protegidos requieren el encabezado:
```http
Authorization: Bearer <jwt_token>
```
En cada petición se verifica el JWT y se consulta al usuario en la base de datos: si ya no existe o está inactivo responde `401` ("Tu cuenta no existe o fue desactivada..."), aunque el token no haya vencido. El rol se toma de la base de datos, no del token (ADR 014). Los encabezados no confiables como `x-user-role` son ignorados.

**Convenciones**
- "Hoy", los períodos y el horario de reservas usan la hora de Colombia (`America/Bogota`).
- Un identificador que no es UUID responde `400` ("El identificador ... no es válido.").
- Los errores de validación Zod responden `400` con `{ message, errors }`.

---

## 1. Autenticación (`/api/auth`)

### `POST /api/auth/login`
- **Público**: Sí
- **Rate Limit**: 15 intentos **fallidos** por IP cada 15 minutos (los ingresos exitosos no cuentan, porque muchos aprendices comparten la IP del wifi del SENA). Al pasarse responde `429`.
- **Body**: solo documento y contraseña. El rol **no** se envía: sale de `usuarios.rol` en la base de datos y viaja en el token y en la respuesta. Si el cliente envía `accountType` o `ficha`, se ignoran.
  ```json
  {
    "document": "1005678901",
    "password": "••••••••"
  }
  ```
- **Respuesta 200**:
  ```json
  {
    "token": "eyJhbGciOi...",
    "user": {
      "id": "uuid",
      "document": "1005678901",
      "name": "Carlos Ruiz",
      "role": "aprendiz",
      "email": "carlos.ruiz@misena.edu.co",
      "ficha": "2847251",
      "status": "ACTIVE",
      "es_beneficiario": false
    },
    "message": "Inicio de sesión exitoso"
  }
  ```
- **Errores**: `400` (faltan campos), `401` con el mensaje genérico `"Credenciales inválidas"` sea cual sea la causa (documento inexistente, contraseña incorrecta o cuenta inactiva), `429` (rate limit).
- **Solicitud sin aprobar**: si el documento corresponde a una solicitud de instructor o encargado `pendiente` o `rechazada` y la contraseña coincide, responde `403` con `{ "message", "estado_solicitud": "pendiente" | "rechazada" }` (el mensaje incluye el motivo del rechazo). Con contraseña incorrecta responde el `401` genérico.

### `POST /api/auth/register`
- **Público**: Sí
- **Rate Limit**: 10 registros por IP cada hora (desactivado con `NODE_ENV=test`).
- **Tipos de cuenta**: `aprendiz` crea la cuenta e inicia sesión (`201`). `instructor` y `encargado` **no** crean la cuenta: guardan una solicitud que un encargado debe aprobar (`202`, sin token; ver sección 12 y ADR 015). Cualquier otro valor (incluido el antiguo `invitado`) responde `400` ("El tipo de cuenta no es válido..."; ADR 016).
- **Body**:
  ```json
  {
    "name": "Pedro Pérez",
    "document": "1001234567",
    "accountType": "aprendiz | instructor | encargado",
    "ficha": "2847251", // Obligatorio para aprendiz
    "email": "pedro@misena.edu.co",
    "password": "••••••••"
  }
  ```
- **Respuesta 201** (aprendiz): `{ "token", "user": { ...igual que login }, "message" }`
- **Respuesta 202** (instructor, encargado): `{ "message", "solicitud": { "id", "rol", "estado": "pendiente" } }`
- **Errores**: `400`, `409` (documento o correo ya registrado como usuario, o ya hay una solicitud pendiente con ese documento o correo).

### `GET /api/auth/me`
- **Rol requerido**: Cualquiera autenticado
- **Respuesta 200**: `{ "user": { ...igual que login }, "activeSession": true }`
- **Errores**: `401`.

### `GET /api/auth/users`
- **Rol requerido**: `encargado`
- **Respuesta 200**: Array de usuarios sin contraseñas ni hashes.

---

## 2. Menú del Día (`/api/menus`)

### `GET /api/menus/activo`
- **Público/Autenticado**: Menú activo, priorizando el de hoy. Si no hay ninguno publicado devuelve un menú por defecto con `id: "default_menu"` y `reservable: false`.
- **Respuesta 200**:
  ```json
  {
    "id": "uuid",
    "fecha": "2026-11-02",
    "nombre": "Bandeja Huilense",
    "descripcion": "Sopa, arroz, proteína, ensalada y jugo",
    "precio_aprendiz": 5000,
    "cantidad_disponible": 150,
    "cantidad_vendida": 45,
    "estado": "activo",
    "imagen_url": "/cafeteria-bg.jpg",
    "precio_aplicable": 0,
    "es_beneficiario": true,
    "mi_reserva": { "id": "uuid", "estado_pago": "gratis", "precio": 0 },
    "horario": { "abre": "07:00", "cierra": "09:00", "abierto": true },
    "reservable": false,
    "motivo_no_reservable": "Ya tienes tu almuerzo reservado para este menú."
  }
  ```
  `precio_aplicable` depende del usuario del token: $0 para aprendiz beneficiario y `precio_aprendiz` para aprendiz e instructor. `mi_reserva` es `null` si el usuario no ha reservado ese menú.

### `GET /api/menus`
- **Rol requerido**: `encargado`
- **Respuesta 200**: Historial de menús. Antes de responder cierra los menús de días pasados (ADR 033).

### `POST /api/menus`
- **Rol requerido**: `encargado`
- **Body**: `{ nombre, fecha, descripcion?, precio_aprendiz, precio_instructor?, cantidad_disponible, imagen_url?, estado?, receta_id? }`. Al publicar uno `activo`, los otros activos del mismo día pasan a `completado`. Sin `precio_instructor`, el instructor paga el del aprendiz (ADR 025).
- **Errores**: `400` si la fecha es anterior a hoy y el estado es `activo` o `agotado` ("No se puede publicar un menú para un día que ya pasó."); `404` si la receta no existe.

### `PATCH /api/menus/:id/estado`
- **Rol requerido**: `encargado`
- **Body**: `{ "estado": "activo | agotado | borrador | completado" }`
- **Errores**: `409` si el menú es de un día pasado y se pide `activo` o `agotado`: ese menú quedó cerrado (ADR 033).

### Cierre de los menús de días pasados (ADR 033)
Los menús `activo` o `agotado` con fecha anterior a hoy pasan solos a `completado`: al arrancar el servidor, cada hora y antes de `GET /api/menus/activo` y `GET /api/menus`. Cada cierre queda en la auditoría (acción `cerrar`). `GET /api/menus/activo` y la reserva sin `menu_id` solo toman menús de hoy o de días siguientes; reservar por id un menú de un día pasado responde `409`.

---

## 3. Reservas y Consumos (`/api/consumos`)

### `POST /api/consumos/reservar`
- **Rol requerido**: `aprendiz` o `instructor` (el `encargado` recibe `403`).
- **Horario**: de 7:00 a. m. a 9:00 a. m. (ADR 036). Fuera de ese horario responde `409` con `{ "fuera_de_horario": true }`.
- **Body**: `{ "menu_id": "uuid", "forma_pago": "qr | fiado" }`. Opcional: sin `menu_id` se usa el menú activo de hoy; sin `forma_pago`, QR. Solo el instructor puede enviar `fiado` (ADR 028); otro rol recibe `403` y un valor distinto, `400`.
- **Precio**: lo fija siempre el servidor; cualquier precio enviado por el cliente se ignora.

  | Usuario | Precio | `estado_pago` | `metodo_pago` |
  |---|---|---|---|
  | Aprendiz beneficiario | $0 | `gratis` | `cortesia` |
  | Aprendiz | `precio_aprendiz` ($5.000) | `pendiente` | `qr` |
  | Instructor | `precio_instructor` (o el del aprendiz si el menú no lo tiene) | `pendiente` | `qr` |
  | Instructor que fía (`forma_pago: "fiado"`) | `precio_instructor`, suma a su deuda del mes | `pendiente` | `credito` |

- **Pago con el código QR (ADR 027)**: la porción queda apartada 15 minutos (`vence_en`) mientras la persona paga y sube el comprobante. Sin comprobante válido a tiempo, la reserva se anula. Lo fiado no tiene plazo: queda reservado de una vez.
- **Respuesta 201**: `{ id, fecha, date, title, precio, price, paymentStatus, estado_pago, metodo_pago, vence_en, minutos_para_pagar, status: "RESERVED", message }`
- **Errores**: `400` (menú inválido o no activo, o no hay menú activo), `404` (menú inexistente), `409` (cupo agotado, reserva duplicada con `duplicate: true`, o fuera de horario).

### `GET /api/consumos`
- **Rol requerido**: Autenticado (historial propio).
- **Respuesta 200**:
  ```json
  [
    {
      "id": "uuid",
      "fecha": "2026-11-02T17:03:00.000Z",
      "menu_fecha": "2026-11-02",
      "date": "2 nov 2026",
      "title": "Bandeja Huilense",
      "precio": 5000,
      "price": "$5.000",
      "paymentStatus": "PAGADO | PENDIENTE | GRATIS",
      "estado_pago": "pagado | pendiente | gratis",
      "status": "RESERVED | CONSUMED"
    }
  ]
  ```
  `status` es `RESERVED` mientras el menú sea de hoy o de un día futuro, y `CONSUMED` cuando ya pasó.

### `POST /api/consumos/:id/comprobante`
- **Rol requerido**: `aprendiz` o `instructor`, dueño de la reserva.
- **Body**: la imagen del comprobante, con `Content-Type: image/png | image/jpeg | image/webp` (hasta 5 MB). No es JSON.
- La lee con OCR y responde `200` con el resultado:
  ```json
  {
    "id": "uuid",
    "estado": "aceptado | rechazado | en_revision",
    "motivo": "Pago de Nequi por $5.000 hoy a las 12:40 p. m., comprobante M8392017.",
    "lectura": { "banco": "Nequi", "valor": 5000, "fecha": "2026-11-25", "hora": "12:40", "numero": "M8392017" },
    "reserva": { "id": "uuid", "estado_pago": "pagado | pendiente", "vence_en": "ISO | null" }
  }
  ```
  `aceptado` deja la reserva pagada. `rechazado` (otro día, otro valor, pago de más de una hora antes de la reserva, comprobante ya usado o imagen que no es un comprobante) permite subir otro mientras no venza. `en_revision` lo decide el encargado; mientras tanto la porción no vence.
- **Errores**: `400` (no es una imagen PNG, JPG o WEBP), `404` (reserva ajena o inexistente), `409` (reserva vencida o cancelada, ya pagada, sin QR o con un comprobante en revisión), `413` (más de 5 MB), `429` (más de 20 comprobantes en 10 minutos).

### `GET /api/consumos/resumen`
- **Rol requerido**: Autenticado.
- **Respuesta 200**: `{ totalAlmuerzos, almuerzosMes, gastoMes, gastoTotal, pendientePago }`

---

## 4. Ventas (`/api/ventas`) y panel del Encargado (`/api/dashboard`)

### `GET /api/ventas?period=`
- **Rol requerido**: `encargado`
- **Query**: `period` = `Día | Semana | Mes | Trimestre | Semestre | Año` (sin importar tildes ni mayúsculas; por defecto `Semana`). Cualquier otro valor responde `400`.
- **Períodos en curso**: Día = hoy; Semana = desde el lunes; Mes = desde el día 1; Trimestre, Semestre y Año calendario.
- **Respuesta 200**:
  ```json
  {
    "period": "semana",
    "desde": "2026-11-02",
    "agrupacion": "dia | mes",
    "totales": {
      "almuerzosServidos": 126,
      "almuerzosGratis": 15,
      "ingresosCobrados": 512000,
      "porCobrar": 75000,
      "almuerzosInvitados": 6,
      "ingresosInvitados": 62000,
      "invitadosPorTipo": {
        "instructor": { "personas": 2, "ingresos": 20000 },
        "aprendiz": { "personas": 2, "ingresos": 10000 },
        "corriente": { "personas": 2, "ingresos": 22000 }
      }
    },
    "breakdown": [
      { "fecha": "2026-11-02", "label": "lun, 2", "count": 46, "ingresos": 212000, "invitados": 6, "percent": 100 }
    ],
    "transacciones": [
      {
        "id": "uuid", "fecha": "2026-11-02T17:03:00.000Z", "cliente": "Carlos Ruiz", "cedula": "1005678901",
        "rol": "aprendiz", "ficha": "2847251", "menu": "Bandeja Huilense", "precio": 5000,
        "estado_pago": "pendiente", "beneficiario": false, "origen": "reserva", "personas": 1
      },
      {
        "id": "uuid", "fecha": "2026-11-02T17:10:00.000Z", "cliente": "Proveedor", "cedula": "",
        "rol": "corriente", "ficha": "", "menu": "Almuerzo invitado", "precio": 22000,
        "estado_pago": "pagado", "beneficiario": false, "origen": "invitado", "personas": 2
      }
    ]
  }
  ```
  - **Regla de ingresos**: suma las reservas de la app (`precio_cobrado`: $5.000 o el precio del menú, o $0 del beneficiario) más los registros de **Almuerzos Invitados** (`total` = personas × precio unitario guardado; sección 13).
  - `almuerzosServidos` = reservas (incluidos los gratis de beneficiarios) + personas de Almuerzos Invitados.
  - `ingresosCobrados` = reservas con `estado_pago = 'pagado'` + `total` de los Almuerzos Invitados, que se pagan al registrarlos.
  - `porCobrar` suma las reservas con `estado_pago = 'pendiente'`.
  - `almuerzosInvitados`, `ingresosInvitados` e `invitadosPorTipo` desglosan la parte de Almuerzos Invitados; los tres tipos vienen siempre, aunque estén en cero.
  - El gráfico (`breakdown`) trae un punto por día hasta Trimestre y uno por mes en Semestre y Año, incluidos los días en cero. `count` incluye las personas invitadas y `invitados` dice cuántas son.
  - `transacciones` trae las 100 más recientes del período, reservas y Almuerzos Invitados mezcladas por fecha. En un Almuerzo Invitado `origen` es `"invitado"`, `rol` trae su tipo, `cliente` el nombre o nota (o vacío) y `personas` cuántas fueron.

### `GET /api/dashboard/encargado`
- **Rol requerido**: `encargado`
- **Respuesta 200**:
  ```json
  {
    "ventasHoy": 42,
    "ingresosHoy": 150000,
    "invitadosHoy": 6,
    "ingresosInvitadosHoy": 62000,
    "porCobrarHoy": 25000,
    "deudasPendientes": { "monto": 35000, "cantidad": 3 },
    "sugerenciasPendientes": 2,
    "beneficiariosActivos": 15,
    "solicitudesPendientes": 1
  }
  ```
  `ventasHoy` e `ingresosHoy` incluyen los Almuerzos Invitados de hoy; `invitadosHoy` e `ingresosInvitadosHoy` son esa parte.

---

## 5. Cartera de Deudas (`/api/deudas`)

### `GET /api/deudas`
- **Rol requerido**: `encargado`
- **Respuesta 200**: `[{ id, name, type, document, debt, lunchesCount, daysOverdue, status: "ACTIVA | VENCIDA" }]`. Una deuda está vencida con más de 5 días.

### `GET /api/deudas/mi-cuenta`
- **Rol requerido**: Autenticado (pensado para instructor).
- **Respuesta 200**: `{ totalConsumed, pendingBalance, monthlyLunches, paymentMethod, paymentFrequency, nextCutoffDate }`

### `POST /api/deudas/:id/pagar`
- **Rol requerido**: `encargado`
- **Body**: `{ "monto": 5000 }`. Opcional: sin `monto` se paga el total. Un monto mayor al saldo se recorta al saldo.
- **Efecto** (en una sola transacción):
  1. Registra el pago en `pagos_deuda`.
  2. Descuenta el pago de la deuda.
  3. Marca como `pagado` las ventas pendientes **más antiguas** del instructor que el pago alcanza a cubrir. Las ventas que siguen pendientes son las más recientes cuyo total cubre el saldo restante.
  4. Al saldar la deuda, todas quedan pagadas.
- **Respuesta 200**: `{ message, saldoRestante, estado, almuerzosPagados, almuerzosPendientes }`
- **Errores**: `400` (deuda ya saldada o monto inválido), `404`.

---

## 6. Grupos y Fichas (`/api/grupos`)

### `GET /api/grupos`
- **Rol requerido**: `encargado`
- **Respuesta 200**: `[{ id, ficha, program, shift, instructor, studentsCount, reservasHoy, pendientesHoy, pagadosHoy, gratisHoy, entregadosHoy }]`. `studentsCount` cuenta los aprendices activos registrados en la ficha.

### `GET /api/grupos/mis-fichas`
- **Rol requerido**: `instructor`
- **Respuesta 200**: Fichas asignadas al instructor autenticado.

### `GET /api/grupos/:id/aprendices`
- **Rol requerido**: `encargado`
- **Respuesta 200**: `{ ficha: { id, codigo_ficha, programa }, aprendices: [{ id, name, document, email, es_beneficiario, venta_id, precio, estado_pago, payment_status, fiado, entregado_en, fecha_hora }] }`. Incluye solo los aprendices de la ficha que reservaron **hoy**; los instructores no aparecen. `entregado_en` es `null` mientras falta entregar (ADR 029).

### `GET /api/grupos/instructores-hoy`
- **Rol requerido**: `encargado`
- **Respuesta 200**: `{ instructores: [...], caja_cerrada }`, con las mismas columnas que los aprendices: todos los instructores que reservaron hoy (QR, fiado o de contado), con su pago y su entrega (ADR 029).

### `PATCH /api/grupos/ventas/:ventaId/pago`
- **Rol requerido**: `encargado`
- **Body**: `{ "pagado": true | false }`
- **Errores**: `400` si la venta es gratis (beneficiario), si no es de un aprendiz (los instructores van en Cartera de Deudas) o si está anulada; `404` si no existe; `409` si se pide `pagado: false` de un almuerzo ya entregado.

---

## 7. Beneficiarios (`/api/beneficiarios`)

Todas las rutas requieren rol `encargado`. Cada alta es un registro en `beneficios` con fechas, prioridad y estado (ADR 019); `usuarios.es_beneficiario` lo mantiene un trigger. Antes de responder, se terminan los beneficios cuya fecha de fin ya pasó.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/estudiantes` | Aprendices activos con su beneficio vigente, si tienen. |
| `GET` | `/?estado=vigentes\|activo\|en_espera\|finalizado\|todos` | Beneficios con el cupo (`cupo`, `activos`, `disponibles`). Por defecto, los vigentes. |
| `GET` | `/historial/:usuarioId` | Todos los beneficios de un aprendiz. |
| `POST` | `/` | Alta: `{ usuario_id, fecha_inicio?, fecha_fin?, prioridad? (1 a 99, 1 es la más alta), sin_apoyo_incompatible: true }`. Sin cupo, queda en lista de espera. |
| `PATCH` | `/:id` | Cambia `prioridad` o `fecha_fin`. |
| `POST` | `/:id/activar` | Pasa de la lista de espera a activo, si hay cupo. |
| `POST` | `/:id/finalizar` | Termina el beneficio: `{ motivo: retiro\|inasistencias\|mal_uso\|informacion_falsa\|otro, detalle? }` (`otro` exige detalle). Si se liberó un cupo, avisa quién sigue en la lista. |

---

## 8. Inventario (`/api/inventario`)

Todas las rutas requieren rol `encargado`. Cada entrada, salida o merma registra su movimiento en el Kardex. Las cantidades, el stock y el stock mínimo admiten hasta 3 decimales (ADR 034); los costos, 2.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/materiales` | Insumos con stock, stock mínimo, costo, categoría, vencimiento y estado (`Bueno`, `Bajo`, `Crítico`, `Venciendo` si vence en 5 días o menos, `Vencido` si ya venció). |
| `GET` | `/avisos` | Lo que necesita atención: `[{ tipo: vencido\|por_vencer\|bajo_minimo, material_id, material, unidad, stock, stock_minimo, fecha_vencimiento, dias }]`. Vencidos y por vencer solo si tienen stock. Orden: vencidos, por vencer (el más próximo primero) y bajo el mínimo. |
| `POST` | `/materiales` | Crea un insumo: `{ name, code?, category, unit, expiry?, stock, stock_minimo, costo_unitario }`. |
| `PATCH` | `/materiales/:id` | Edita los datos del insumo (no el stock). |
| `DELETE` | `/materiales/:id` | Desactiva el insumo (`409` si lo usa una receta activa). |
| `POST` | `/materiales/:id/entradas` | Entrada de stock: `{ cantidad, costo_unitario?, concepto? }`. `costo_unitario` es lo que costó cada unidad de esta compra: el costo del material queda en el promedio ponderado (ADR 034). Responde `{ movimiento_id, material }`. |
| `POST` | `/materiales/:id/salidas` | Salida de stock: `{ cantidad, concepto }` (concepto obligatorio). |
| `GET` | `/recetas` | Recetas con ingredientes y costo calculado. |
| `POST` | `/recetas` | Crea una receta: `{ name, code?, price, ingredients: [{ material_id, cantidad }] }`. |
| `PUT` | `/recetas/:id` | Reemplaza una receta y sus ingredientes. |
| `GET` | `/kardex` | Movimientos. Query: `desde`, `hasta`, `material_id`, `tipo`, `limit`, `offset`. Cada movimiento trae `costo_unitario` (en las entradas, lo que costó la compra) y `costo_promedio` (el costo después del movimiento); `null` en los anteriores a la migración 023. |
| `GET` | `/mermas` | Historial de mermas. |
| `POST` | `/mermas` | Registra una merma y descuenta el stock: `{ material_id (o material por nombre), quantity, reason }`. |

Cuando una salida, una merma o el descuento de una receta deja el stock en el mínimo o por debajo, se crea la alerta `stock_bajo` (solo al cruzar el límite). Al arrancar y cada hora, cada material vencido o por vencer crea una alerta `material_vencido` o `material_por_vencer`, una sola vez por material y fecha.

---

## 9. Buzón de Sugerencias (`/api/sugerencias`)

### `GET /api/sugerencias`
- **Rol requerido**: Autenticado. El `encargado` ve todas; los demás roles ven solo las suyas.
- **Respuesta 200**: `[{ id, fecha, subject, message, author, role, fichaOrDoc, date, status: "PENDIENTE | ATENDIDA", respuesta }]`

### `POST /api/sugerencias`
- **Rol requerido**: Autenticado. El autor se toma del token JWT.
- **Body**: `{ "asunto": "3 a 150 caracteres", "mensaje": "10 a 2000 caracteres" }`

### `PATCH /api/sugerencias/:id/responder`
- **Rol requerido**: `encargado`
- **Body**: `{ "respuesta": "..." }` (opcional, 3 a 1000 caracteres). Marca la sugerencia como `atendida`.

---

## 10. Visitas Institucionales (`/api/visitas` e `/api/instituciones`)

### `GET /api/instituciones` y `POST /api/instituciones`
- **Rol requerido**: `encargado`

### `GET /api/visitas` y `GET /api/visitas/kpi`
- **Rol requerido**: `encargado`. Se usa en la sección "Visitas Institucionales" del panel del Encargado.
- **Respuesta de `GET /api/visitas`**: lista ordenada por fecha de visita (más reciente primero). Cada visita trae `id`, `institucion_nombre` y `responsable_nombre` (tal como los escribió el encargado), `cantidad_personas`, `fecha_visita` como `"YYYY-MM-DD"`, `precio_unitario` y `total_a_cobrar` como números, `estado`, `metodo_pago`, `estado_pago` y `created_at`.
  También trae `fecha_hora_realizada` y `confirmada_por_nombre` (realizadas) y `fecha_hora_cancelada`, `motivo_cancelacion` y `cancelada_por_nombre` (canceladas).
- **`GET /api/visitas/kpi`**: `{ totalVisitasMes, totalPersonasAtendidas, ingresosVisitas, programadasPendientes }`. Las tres primeras cuentan solo las realizadas del mes; las canceladas no cuentan en ninguna.

### `POST /api/visitas`
- **Rol requerido**: `encargado`
- **Body**: `{ "institucionNombre": "Colegio San José", "responsableNombre": "María Fernanda Gómez", "cantidad_personas": 25, "fecha_visita": "2026-11-20", "precio_unitario"?: 11000 }`.
  - `institucionNombre` y `responsableNombre` son texto libre (migración 008): obligatorios, se les quitan los espacios al inicio y al final, no pueden quedar vacíos y tienen máximo 150 caracteres. Si no cumplen responde `400`. Ya no se reciben `institucion_id`, `instructor_id` ni `nombre_instructor_ext`.
  - `precio_unitario` es opcional: si no se envía se usa la tarifa de almuerzo invitado `corriente` de `backend/src/config/almuerzosInvitados.ts`. El total es `cantidad_personas × precio_unitario`.
- **Respuesta 201**: la visita creada, con el mismo formato de la lista.

### `PATCH /api/visitas/:id/realizada`
- **Rol requerido**: `encargado`. Programada → realizada, solo el día de la visita o después. Guarda quién y cuándo.
- **Errores**: `409` si ya está realizada, si está cancelada o si la visita es futura; `404` si no existe.

### `PATCH /api/visitas/:id/cancelar` (ADR 032)
- **Rol requerido**: `encargado`
- **Body**: `{ "motivo": "El colegio cambió la fecha" }` (obligatorio, de 3 a 300 caracteres).
- **Efecto**: programada → cancelada, de cualquier fecha. Guarda quién, cuándo y el motivo, y queda en la auditoría (`cancelar`).
- **Respuesta 200**: la visita con el mismo formato de la lista.
- **Errores**: `400` sin motivo; `409` si ya se realizó o ya está cancelada; `404` si no existe.

---

## 11. Perfil (`/api/perfil`) y Salud (`/api/health`)

### `PATCH /api/perfil`
- **Rol requerido**: Autenticado.
- **Body**: `{ "name"?, "email"?, "ficha"? }`. El correo institucional se guarda en `usuarios.email` (único).
- **Respuesta 200**: `{ message, user: { ...igual que login } }`
- **Errores**: `400` (correo inválido), `409` (correo en uso por otro usuario).

### `GET /api/health`
- **Público**: Verifica el servicio y la conexión a PostgreSQL (`SELECT 1`).
- **Respuesta 200**: `{ "status": "OK", "database": "connected", "timestamp": "..." }`

---

## 12. Solicitudes de cuenta (`/api/solicitudes-cuenta`)
Instructores y encargados piden su cuenta con `POST /api/auth/register` y cualquier encargado la aprueba o rechaza (ADR 015). Todos los endpoints requieren rol **encargado** (`401` sin token, `403` con otro rol).

### `GET /api/solicitudes-cuenta?estado=`
- **Query**: `estado` = `pendiente` (por defecto, en orden de llegada), `aprobada`, `rechazada` o `todas` (lo más reciente primero). Otro valor responde `400`.
- **Respuesta 200**:
  ```json
  [
    {
      "id": "uuid",
      "nombre": "María Gómez",
      "documento": "1098765432",
      "email": "mgomez@sena.edu.co",
      "rol": "instructor",
      "estado": "pendiente",
      "motivo_rechazo": null,
      "fecha": "2026-11-04T15:00:00.000Z",
      "revisado_por": null,
      "revisado_en": null
    }
  ]
  ```

### `POST /api/solicitudes-cuenta/:id/aprobar`
- Crea el usuario con el rol y la contraseña (ya cifrada) de la solicitud, en la misma transacción que marca la solicitud como `aprobada`.
- **Respuesta 200**: `{ "message", "usuario": { "id", "name", "document", "email", "role" } }`
- **Errores**: `400` (id no válido), `404`, `409` (la solicitud ya fue revisada, o mientras tanto se registró un usuario con ese documento o correo).

### `POST /api/solicitudes-cuenta/:id/rechazar`
- **Body** (opcional): `{ "motivo": "texto de hasta 300 caracteres" }`. El motivo se muestra a la persona cuando intenta iniciar sesión.
- **Respuesta 200**: `{ "message" }`
- **Errores**: `400`, `404`, `409` (ya fue revisada).


---

## 13. Almuerzos Invitados (`/api/almuerzos-invitados`)

Almuerzos vendidos a personas externas, registrados por el encargado por **número de personas** en tres tipos con tarifa fija (ADR 016). Todo el módulo exige rol **`encargado`**: sin token responde `401` y con otro rol `403`.

Las tarifas y el máximo de personas se definen en un solo lugar, `backend/src/config/almuerzosInvitados.ts`. El servidor cobra siempre con la tarifa vigente (cualquier precio que envíe el cliente se ignora) y copia `precio_unitario` en el registro, así el historial no cambia si cambian las tarifas.

| Tipo | Etiqueta | Precio por persona |
|---|---|---|
| `instructor` | Almuerzos Invitados Instructores | $10.000 |
| `aprendiz` | Almuerzos Invitados Aprendices | $5.000 |
| `corriente` | Almuerzos Invitados Corrientes | $11.000 |

### `GET /api/almuerzos-invitados/tarifas`
- **Respuesta 200**: `{ "tarifas": [{ "tipo": "instructor", "precio": 10000 }, { "tipo": "aprendiz", "precio": 5000 }, { "tipo": "corriente", "precio": 11000 }], "maxPersonas": 500 }`

### `GET /api/almuerzos-invitados?desde=&hasta=&tipo=`
- **Query** (todo opcional): `desde` y `hasta` como `YYYY-MM-DD` en hora de Colombia, ambos días incluidos. Sin `hasta` se usa hoy; sin `desde`, el mismo día de `hasta`. `tipo` = `instructor | aprendiz | corriente`.
- **Respuesta 200**: historial, el más reciente primero.
  ```json
  [
    {
      "id": "uuid",
      "tipo": "instructor",
      "cantidad": 4,
      "precio_unitario": 10000,
      "total": 40000,
      "nombre_invitado": "Delegación SENA Neiva",
      "registrado_por": { "id": "uuid", "nombre": "Encargado General Comedor" },
      "fecha_hora": "2026-11-16T17:10:00.000Z",
      "fecha_local": "2026-11-16T12:10"
    }
  ]
  ```
- **Errores**: `400` (fecha inexistente o con otro formato, `desde` posterior a `hasta`, tipo no válido).

### `GET /api/almuerzos-invitados/resumen?desde=&hasta=`
- Personas, pesos y número de registros de **hoy** y del **período**, por tipo y en total. Los tres tipos vienen siempre.
- **Respuesta 200**:
  ```json
  {
    "hoy": "2026-11-16", "desde": "2026-11-01", "hasta": "2026-11-16",
    "dia": {
      "porTipo": {
        "instructor": { "personas": 2, "total": 20000, "registros": 1 },
        "aprendiz": { "personas": 3, "total": 15000, "registros": 1 },
        "corriente": { "personas": 0, "total": 0, "registros": 0 }
      },
      "personas": 5, "total": 35000, "registros": 2
    },
    "periodo": { "porTipo": { "...": "..." }, "personas": 12, "total": 98000, "registros": 6 }
  }
  ```

### `POST /api/almuerzos-invitados`
- **Body**: `{ "tipo": "instructor | aprendiz | corriente", "cantidad": 4, "nombre_invitado": "opcional, hasta 120 caracteres" }`
- `cantidad` (número de personas) debe ser un **entero** entre 1 y `maxPersonas` (500). Un texto como `"4"`, un decimal, 0 o un negativo responden `400`.
- Guarda el tipo, las personas, el precio unitario vigente, el total, la fecha y hora actuales y el encargado del token.
- **Respuesta 201**: el registro, con el mismo formato del historial.

### `PUT /api/almuerzos-invitados/:id`
- **Body**: `{ "cantidad": 5, "nombre_invitado": "opcional", "fecha_hora": "YYYY-MM-DDTHH:mm" }` (`fecha_hora` en hora de Colombia, no futura).
- El tipo y el precio unitario no cambian: el total se recalcula con el precio guardado.
- **Respuesta 200**: el registro actualizado. **Errores**: `400`, `404`.

### `DELETE /api/almuerzos-invitados/:id`
- **Respuesta 200**: `{ "message": "Registro de almuerzo invitado eliminado." }`. **Errores**: `400` (id no válido), `404`.

---

## 14. Pagos con QR (`/api/comprobantes`, ADR 027)
Solo `encargado`.

### `GET /api/comprobantes?estado=&fecha=`
- `estado` = `en_revision | aceptado | rechazado | todos` (por defecto `todos`); `fecha` = `YYYY-MM-DD` (hoy por defecto). Con `estado=en_revision` trae todos los que esperan revisión, de cualquier día, los más antiguos primero.
- **Respuesta 200**: `[{ id, estado, motivo, banco, numero, valor, fecha_pago, hora_pago, destinatario_ok, confianza, subido_en, revisado_en, revisado_por, tiene_imagen, persona: { nombre, cedula, rol, ficha }, reserva: { id, precio, estado, estado_pago, menu } }]`

### `GET /api/comprobantes/resumen`
- **Respuesta 200**: `{ aceptados_hoy, valor_aceptado_hoy, rechazados_hoy, en_revision }`

### `GET /api/comprobantes/:id/imagen`
- La captura de un comprobante en revisión (bytes de la imagen). `404` si ya no se guarda (se borra al revisarlo).

### `POST /api/comprobantes/:id/aprobar`
- El comprobante pasa a `aceptado` y la reserva queda pagada. `409` si ya fue revisado o la reserva ya no está activa.

### `POST /api/comprobantes/:id/rechazar`
- **Body**: `{ "motivo": "3 a 300 caracteres" }`. La persona ve el motivo y tiene otros 15 minutos para subir otro comprobante.

---

## 15. Entrega del almuerzo (`/api/entregas`, ADR 029)
Solo `encargado`.

### `POST /api/entregas`
- **Body**: `{ "venta_id": "uuid" }` o `{ "usuario_id": "uuid" }` (uno de los dos), y `"metodo": "manual" | "facial"` (por defecto `manual`). Con `usuario_id` se entrega la reserva de hoy de esa persona: así lo llamará el módulo de reconocimiento facial.
- **Respuesta 200**: `{ venta_id, usuario_id, nombre, entregado_en, metodo_verificacion, message }`
- **Errores**: `400` si el cuerpo no es válido; `403` si no es encargado; `404` si la reserva no existe o la persona no reservó hoy; `409` si la reserva fue anulada, es de otro día, falta pagarla con el QR o ya se entregó.
### `DELETE /api/entregas/:ventaId`
- Deshace una entrega marcada por error: la reserva vuelve a "falta entregar". Solo el mismo día del menú.
- **Errores**: `400` id inválido; `404` si no existe; `409` si no estaba entregada o es de otro día.

- `GET /api/consumos`, `GET /api/menus/activo` (`mi_reserva`) y `GET /api/ventas` (`transacciones`) traen `entregado_en`.

### `GET /api/entregas/sin-recoger?fecha=`
- Solo `encargado`. `fecha` = `YYYY-MM-DD` (hoy por defecto). Quienes pagaron, fiaron o tenían almuerzo gratis ese día y no lo recogieron (ADR 030).
- **Respuesta 200**: `{ fecha, cantidad, valor, personas: [{ venta_id, usuario_id, nombre, cedula, rol, ficha, precio, estado_pago, fiado }] }`
- El resumen del cierre de caja (`GET /api/cierres-caja/resumen`) trae lo mismo resumido en `sin_recoger: { almuerzos, valor }`.

---

## 16. Almuerzos especiales (`/api/almuerzos-especiales`, ADR 024)

Todas las rutas requieren rol `encargado`.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/` | Todos los pedidos, del más reciente al más antiguo. |
| `GET` | `/resumen` | Lo que falta cobrar (entregados sin pagar), los pedidos programados y lo cobrado en el mes. |
| `POST` | `/` | `{ solicitante, responsable, numero_contrato?, fecha, cantidad_personas, menu_descripcion, receta_id?, precio_unitario, observaciones? }`. |
| `PATCH` | `/:id/entregado` | Programado → entregado (el día del pedido o después). Descuenta la receta por cada persona y devuelve `avisos_inventario`. |
| `PATCH` | `/:id/pagado` | Registra el pago del contrato (solo después de la entrega). |
| `PATCH` | `/:id/cancelado` | Cancela un pedido programado. |

---

## 17. Coordinador (`/api/coordinador`, ADR 018)

Todas las rutas requieren rol `coordinador`.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/resumen` | Cuentas activas y pendientes, instructores y aprendices activos. |
| `GET` | `/solicitudes` | Cuentas pendientes de aprobar. |
| `POST` | `/solicitudes/aprobar` | `{ ids: [...] }`: aprueba de 1 a 200 a la vez. |
| `POST` | `/solicitudes/rechazar` | `{ ids: [...], motivo }` (3 a 300 caracteres). |
| `GET` | `/usuarios?rol=&estado=&q=` | Instructores y aprendices con filtros. |
| `PATCH` | `/usuarios/:id/estado` | `{ estado: activo\|inactivo }`. Desactivar termina el beneficio del aprendiz. |
| `POST` | `/usuarios/:id/restablecer-clave` | Deja una contraseña temporal; la persona debe cambiarla al entrar. |
| `GET` | `/fichas` | Fichas con su número de aprendices activos. |
| `PATCH` | `/fichas/:id/estado` | Activa o finaliza una ficha (finalizar termina los beneficios de sus aprendices). |
| `GET` | `/cargas` | Historial de cargas masivas. |
| `GET` | `/cargas/plantilla/:tipo` | Plantilla `.xlsx` para `instructores` o `aprendices`. |
| `POST` | `/cargas/:tipo/previsualizar` | Archivo `.xlsx` o `.csv` (máximo 5 MB y 2.000 filas): valida cada fila sin crear nada. |
| `POST` | `/cargas/:tipo/confirmar` | Crea solo las filas válidas. |
| `GET` | `/cargas/:id/resultado` | Descarga el resultado de una carga. |

---

## 18. Auditoría, configuración y alertas (ADR 017)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/api/auditoria` | encargado, coordinador | Query: `desde`, `hasta` (por defecto los últimos 30 días), `usuario`, `accion`, `entidad`, `pagina`, `tamano`. El coordinador solo ve sus propias acciones. |
| `GET` | `/api/auditoria/opciones` | encargado, coordinador | Valores para los filtros. |
| `GET` | `/api/configuracion` | encargado | `{ beneficiarios_cupo_maximo, sugerencia_margen_pct, sugerencia_semanas }`. |
| `PUT` | `/api/configuracion` | encargado | Cambia uno o varios valores dentro de sus límites; queda en la auditoría. |
| `GET` | `/api/alertas?todas=true` | encargado | Las 100 más recientes (por defecto, solo las no leídas) y `pendientes`. |
| `PATCH` | `/api/alertas/:id/leida` | encargado | Marca una alerta como leída. |
| `POST` | `/api/alertas/leer-todas` | encargado | Marca todas como leídas. |

Tipos de alerta: `stock_insuficiente`, `menu_sin_receta`, `beneficio_finalizado`, `beneficiario_inactivo`, `cupo_liberado`, `stock_bajo`, `material_por_vencer` y `material_vencido`.

---

## 19. Cierre de caja (`/api/cierres-caja`, ADR 021 y 031)

Todas las rutas requieren rol `encargado`.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/resumen?fecha=` | Lo que debe llegar a la cuenta del QR ese día, lo que no (QR sin confirmar, fiado, pagados sin recoger) y el cierre si existe. Hoy por defecto. |
| `GET` | `/` | Cierres de los últimos 30 días. |
| `POST` | `/` | `{ fecha?, ingresos_recibidos, observaciones? }`: cierra el día. Mientras esté cerrado no se crean, editan ni borran reservas, invitados ni pagos de esa fecha (`409`). |
| `POST` | `/:fecha/reabrir` | `{ motivo }` (5 a 300 caracteres). |

---

## 20. Calificaciones (`/api/calificaciones`, ADR 022)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/hoy` | aprendiz, instructor | El menú de hoy y su calificación. `puede_calificar` es `false` con `motivo` hasta que recibe el almuerzo (ADR 036). |
| `POST` | `/` | aprendiz, instructor | `{ menu_id, estrellas (1 a 5), comentario? }`. Una por menú, después de recibir el almuerzo (`403` antes). |
| `PUT` | `/:id` | aprendiz, instructor | Edita la calificación hasta el final de ese día. |
| `GET` | `/` | encargado | Promedio y comentarios por menú, sin el nombre de quien calificó. |

---

## 21. Recordatorios de deuda (`/api/deudas/recordatorios`, ADR 023)

Todas las rutas requieren rol `encargado`.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/deudas/recordatorios` | Historial: enviados, en modo prueba y omitidos con su motivo. |
| `POST` | `/api/deudas/recordatorios` | Envía a todos los instructores con deuda. |
| `POST` | `/api/deudas/recordatorios/:instructorId` | Envía a uno. Como máximo uno por instructor cada 24 horas. |

Sin `SMTP_HOST` el correo solo se imprime en el log del servidor ("modo prueba").

---

## 22. Reportes (`/api/reportes`)

### `GET /api/reportes/:tipo?formato=pdf|xlsx&...filtros`
- **Rol requerido**: `encargado` o `coordinador`, según el reporte.
- **Tipos**: `ventas`, `deudas`, `almuerzos-invitados`, `kardex`, `cierres`, `beneficiarios`, `calificaciones` y `usuarios`. Usan los mismos filtros de su pantalla.
- **Respuesta 200**: el archivo PDF (por defecto) o Excel para descargar.
