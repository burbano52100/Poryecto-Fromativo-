# Documentación de Base de Datos — SARA

PostgreSQL 14+ es el motor relacional exclusivo de SARA. Este documento describe el esquema, tablas principales, relaciones, enums y el procedimiento para agregar migraciones incrementales.

---

## 1. Convenciones del Esquema

- **Llaves primarias**: `UUID` con `gen_random_uuid()` para evitar identificadores secuenciales predecibles.
- **Trazabilidad**: Columnas `created_at` y `updated_at` (con triggers automáticos) en tablas mutables.
- **Moneda**: Columnas numéricas monetarias definidas como `NUMERIC(12,2)`.
- **Cantidades de inventario**: stock, stock mínimo, kardex, mermas e ingredientes en `NUMERIC(12,3)` (migración 023, ADR 034).
- **Estados**: Definidos como tipos `ENUM` de Postgres para asegurar integridad a nivel de base de datos.
- **Idempotencia**: Creación de tipos envuelta en bloques `DO $$ BEGIN CREATE TYPE ... EXCEPTION WHEN duplicate_object THEN null; END $$;`.

---

## 2. Diccionario de Datos

### 2.1 Usuarios y Fichas
- **`usuarios`**:
  - `id` (UUID, PK)
  - `nombre` (TEXT, NOT NULL)
  - `cedula` (TEXT, NOT NULL, UNIQUE)
  - `email` (TEXT, UNIQUE)
  - `password_hash` (TEXT, NULL) — hash generado con bcrypt (10 rondas)
  - `rol` (`rol_usuario`: `'aprendiz'`, `'instructor'`, `'encargado'`, `'coordinador'`). El valor `'invitado'` se eliminó en la migración 006 (ADR 016); `'coordinador'` llegó en la 010 (ADR 018).
  - `ficha_id` (UUID, FK -> `fichas(id)`)
  - `saldo` (NUMERIC(12,2), DEFAULT 0)
  - `precio_almuerzo_fijo` (NUMERIC(12,2), NULL)
  - `codigo_qr` (TEXT, UNIQUE)
  - `foto_url` (TEXT)
  - `estado` (`estado_cuenta`: `'pendiente'`, `'activo'`, `'inactivo'`, `'rechazado'`, migración 011) — fuente de verdad de la cuenta
  - `activo` (BOOLEAN) — desde la 011 es una columna generada (`estado = 'activo'`), se conserva para las consultas viejas
  - `es_beneficiario` (BOOLEAN) — la mantiene un trigger: true si tiene un beneficio activo (ADR 019)
  - `debe_cambiar_clave`, `origen` (`'registro'` o `'carga_masiva'`), `aprobado_por`, `fecha_aprobacion`, `motivo_rechazo`, `telefono` (migración 011)
- **`fichas`**:
  - `id` (UUID, PK)
  - `codigo_ficha` (TEXT, NOT NULL, UNIQUE, ej. `'2847251'`)
  - `programa` (TEXT, NOT NULL, ej. `'Análisis y Desarrollo de Software'`)
  - `instructor_id` (UUID, FK -> `usuarios(id)`)
  - `vocero` (TEXT)
  - `jornada` (TEXT, CHECK in `'mañana'`, `'tarde'`, `'noche'`)
  - `cantidad_estudiantes` (INTEGER, DEFAULT 0)
  - `estado` (TEXT, `'activa'` o `'finalizada'`, migración 011)

### 2.2 Menús, Ventas y Movimientos de Saldo
- **`menus_dia`**:
  - `id` (UUID, PK)
  - `fecha` (DATE, NOT NULL)
  - `nombre` (TEXT, NOT NULL)
  - `descripcion` (TEXT)
  - `precio_aprendiz` (NUMERIC(12,2), NOT NULL) — único precio del menú (la columna `precio_invitado` se eliminó en la migración 006)
  - `cantidad_disponible` (INTEGER, DEFAULT 0)
  - `cantidad_vendida` (INTEGER, DEFAULT 0)
  - `imagen_url` (TEXT)
  - `estado` (`estado_menu`: `'borrador'`, `'activo'`, `'agotado'`, `'completado'`)
  - `creado_por` (UUID, FK -> `usuarios(id)`)
  - Restricción: `UNIQUE(fecha, nombre)`
- **`ventas`** (Consumos de almuerzos):
  - `id` (UUID, PK)
  - `usuario_id` (UUID, NOT NULL, FK -> `usuarios(id)`)
  - `menu_id` (UUID, NOT NULL, FK -> `menus_dia(id)`)
  - `fecha_hora` (TIMESTAMPTZ, DEFAULT NOW())
  - `precio_cobrado` (NUMERIC(12,2), NOT NULL)
  - `metodo_pago` (`metodo_pago`: `'saldo'`, `'efectivo'`, `'credito'`, `'cortesia'`)
  - `metodo_verificacion` (`metodo_verificacion`: `'facial'`, `'qr'`, `'manual'`)
  - `registrado_por` (UUID, FK -> `usuarios(id)`)
  - `estado` (`estado_venta`: `'completada'`, `'anulada'`)
  - `entregado_en` (TIMESTAMPTZ): cuándo se entregó el almuerzo; NULL = falta entregar (migración 021, ADR 029)
  - `entregado_por` (UUID, FK -> `usuarios(id)`): quién marcó la entrega
- **`movimientos_saldo`**: Bitácora de transacciones de billetera (`tipo`: `'recarga'`, `'consumo'`, `'ajuste'`).

### 2.3 Cartera de Deudas
- **`deudas`**:
  - `id` (UUID, PK)
  - `usuario_id` (UUID, NOT NULL, FK -> `usuarios(id)`)
  - `monto` (NUMERIC(12,2), NOT NULL)
  - `almuerzos_pendientes` (INTEGER, DEFAULT 0)
  - `fecha_origen` (DATE, DEFAULT CURRENT_DATE)
  - `estado` (`estado_deuda`: `'pendiente'`, `'vencida'`, `'pagada'`)
- **`pagos_deuda`**:
  - `id` (UUID, PK)
  - `deuda_id` (UUID, FK -> `deudas(id)`)
  - `monto_pagado` (NUMERIC(12,2), NOT NULL)
  - `fecha_pago` (TIMESTAMPTZ, DEFAULT NOW())
  - `registrado_por` (UUID, FK -> `usuarios(id)`)

### 2.4 Buzón de Sugerencias
- **`sugerencias`**:
  - `id` (UUID, PK)
  - `usuario_id` (UUID, FK -> `usuarios(id)`)
  - `ficha_id` (UUID, FK -> `fichas(id)`)
  - `asunto` (TEXT, NOT NULL)
  - `mensaje` (TEXT, NOT NULL)
  - `fecha` (TIMESTAMPTZ, DEFAULT NOW())
  - `estado` (`estado_sugerencia`: `'pendiente'`, `'atendida'`)
  - `respuesta` (TEXT)
  - `atendida_por` (UUID, FK -> `usuarios(id)`)
  - `atendida_en` (TIMESTAMPTZ)

### 2.5 Inventario, Recetas, Kardex y Mermas
- **`categorias_material`**: `id` (UUID, PK), `nombre` (TEXT, UNIQUE).
- **`materiales`**: `id`, `codigo_barras` (UNIQUE), `nombre`, `categoria_id`, `unidad_medida`, `costo_unitario` (NUMERIC(12,2); desde el ADR 034 es el costo promedio ponderado), `fecha_vencimiento`, `stock_actual` y `stock_minimo` (NUMERIC(12,3) desde la migración 023), `activo` (borrado lógico). El estado (Bueno, Bajo, Crítico, Venciendo, Vencido) se calcula al leer, no se guarda.
- **`recetas`**: `id`, `codigo` (UNIQUE), `nombre`, `costo_produccion`, `precio_venta`, `imagen_url`, `activa`.
- **`receta_ingredientes`**: `id`, `receta_id`, `material_id`, `cantidad`, `unidad`, `costo`.
- **`movimientos_kardex`**: `id`, `material_id`, `fecha_hora`, `usuario_id`, `tipo` (`'entrada'`, `'salida'`, `'ajuste'`, `'merma'`), `concepto`, `cantidad_entrada`, `cantidad_salida`, `saldo_resultante` (NUMERIC(12,3)), `referencia_tipo` y `referencia_id` (qué lo generó: `venta`, `almuerzo_invitado`, `almuerzo_especial`, `merma` y sus reversas; índice `idx_kardex_referencia`, migración 014), `costo_unitario` (en las entradas, lo que costó la compra) y `costo_promedio` (costo del material después del movimiento), ambos de la migración 023 y `NULL` en los movimientos anteriores.
- **`mermas`**: `id`, `material_id`, `cantidad_perdida`, `unidad`, `razon`, `registrado_por`, `movimiento_kardex_id`, `fecha_hora`.

### 2.6 Instituciones y Visitas Institucionales
- **`instituciones`**: `id`, `nombre` (UNIQUE), `tipo` (`'colegio'`, `'universidad'`, `'empresa'`, `'otro'`), `ciudad`, `activo`.
- **`visitas_institucionales`**:
  - `id` (UUID, PK)
  - `institucion_nombre` (TEXT, NOT NULL, CHECK no vacío y máximo 150) — escrito a mano por el encargado (migración 008)
  - `responsable_nombre` (TEXT, NOT NULL, CHECK no vacío y máximo 150) — escrito a mano por el encargado (migración 008)
  - `institucion_id` (UUID, FK -> `instituciones(id)` ON DELETE SET NULL), `instructor_id` (UUID, FK -> `usuarios(id)`) y `nombre_instructor_ext` (TEXT) — historial de las visitas anteriores a la 008; opcionales y sin uso en la aplicación
  - `cantidad_personas` (INTEGER, CHECK > 0)
  - `fecha_visita` (DATE, NOT NULL)
  - `precio_unitario` (NUMERIC(12,2), NOT NULL)
  - `total_a_cobrar` (GENERATED ALWAYS AS (cantidad_personas * precio_unitario) STORED)
  - `estado` (`estado_visita`: `'programada'`, `'realizada'`, `'cancelada'`)
  - `metodo_pago` (`metodo_pago_visita`: `'efectivo'`, `'transferencia'`, `'credito_deuda'`)
  - `estado_pago` (`estado_pago_visita`: `'pendiente'`, `'pagado'`)
  - `fecha_hora_realizada` y `confirmada_por` (migración 012): cuándo y quién la marcó realizada
  - `fecha_hora_cancelada`, `cancelada_por` y `motivo_cancelacion` (migración 022, ADR 032): cuándo, quién y por qué se canceló; el CHECK `chk_visita_motivo_cancelacion` no deja el motivo vacío ni de más de 300 caracteres
  - La restricción XOR `chk_instructor_presente` se eliminó en la migración 008.
  - Si el encargado no envía `precio_unitario`, el backend usa la tarifa de almuerzo invitado `corriente`.

### 2.7 Almuerzos Invitados (migración 007, ADR 016)
- **`almuerzos_invitados`**: almuerzos vendidos a invitados, registrados por el encargado por número de personas.
  - `id` (UUID, PK)
  - `tipo` (`tipo_almuerzo_invitado`: `'instructor'`, `'aprendiz'`, `'corriente'`)
  - `cantidad` (INTEGER, NOT NULL, CHECK > 0) — número de personas
  - `precio_unitario` (NUMERIC(12,2), NOT NULL, CHECK >= 0) — tarifa vigente al registrar; no cambia si después cambian las tarifas
  - `total` (GENERATED ALWAYS AS (cantidad * precio_unitario) STORED)
  - `nombre_invitado` (TEXT, NULL) — nombre o nota del grupo
  - `registrado_por` (UUID, NOT NULL, FK -> `usuarios(id)`) — encargado que lo registró
  - `fecha_hora` (TIMESTAMPTZ, DEFAULT NOW()), `created_at`, `updated_at` (trigger `trg_almuerzos_invitados_updated_at`)
  - Índices: `idx_almuerzos_invitados_fecha (fecha_hora)`, `idx_almuerzos_invitados_tipo_fecha (tipo, fecha_hora)`, `idx_almuerzos_invitados_registrado_por (registrado_por)`.
  - Las tarifas vigentes (instructor $10.000, aprendiz $5.000, corriente $11.000) y el máximo de 500 personas por registro están en un solo lugar: `backend/src/config/almuerzosInvitados.ts`.
  - Al leer con `pg`, `precio_unitario` y `total` se convierten con `::float8` para que lleguen como número.

### 2.8 Menús y ventas: columnas nuevas
- **`menus_dia`**: `receta_id` (migración 014, ADR 020) y `precio_instructor` (migración 019, ADR 025; `NULL` = el del aprendiz). Los menús `activo` o `agotado` de días pasados pasan solos a `completado` (ADR 033); no hay columna nueva.
- **`ventas`**: `metodo_pago` admite `'qr'` y `vence_en` guarda hasta cuándo se espera el comprobante (migración 020, ADR 027); `entregado_en` y `entregado_por` (migración 021, ADR 029).

### 2.9 Auditoría, configuración y alertas (migración 009, ADR 017)
- **`auditoria`**: `id`, `usuario_id`, `usuario_nombre`, `rol`, `accion`, `entidad`, `entidad_id`, `datos_antes` y `datos_despues` (JSONB), `fecha_hora`. Sin llave foránea a usuarios. Dos triggers impiden `UPDATE` y `DELETE`.
- **`configuracion`**: `clave` (PK), `valor` (JSONB), `descripcion`, `actualizado_por`, `updated_at`. Claves: `beneficiarios_cupo_maximo`, `sugerencia_margen_pct`, `sugerencia_semanas`.
- **`alertas`**: `id`, `tipo`, `mensaje`, `datos` (JSONB; `datos.clave` evita repetir una alerta), `leida`, `leida_por`, `leida_en`, `created_at`.

### 2.10 Coordinador y cargas masivas (migraciones 010 y 011, ADR 018)
- **`cargas_masivas`**: `id`, `tipo` (`'instructores'` o `'aprendices'`), `archivo`, `total_filas`, `creados`, `omitidos`, `con_error`, `coordinador_id`, `fecha_hora`, `detalle` (JSONB con el resultado de cada fila).

### 2.11 Beneficios (migración 013, ADR 019)
- **`beneficios`**: `id`, `usuario_id`, `estado` (`'activo'`, `'en_espera'`, `'finalizado'`), `fecha_inicio`, `fecha_fin`, `prioridad` (1 = la más alta), `sin_apoyo_incompatible`, `motivo_fin`, `detalle_fin`, `fecha_finalizacion`, `creado_por`, `finalizado_por`. Índice único: un solo beneficio vigente por aprendiz.

### 2.12 Cierre de caja (migración 015, ADR 021 y 031)
- **`cierres_caja`**: una fila por `fecha` con los almuerzos del día por tipo, `ingresos_esperados`, `ingresos_recibidos`, `diferencia`, `detalle` (JSONB), `observaciones`, `estado` (`'cerrado'` o `'reabierto'`) y quién y cuándo cerró o reabrió, con `motivo_reapertura`.

### 2.13 Calificaciones y recordatorios (migraciones 016 y 017, ADR 022 y 023)
- **`calificaciones_almuerzo`**: `id`, `menu_id`, `usuario_id`, `estrellas` (1 a 5), `comentario`, `fecha_hora`, `updated_at`. Una por menú y usuario.
- **`recordatorios_deuda`**: `id`, `instructor_id`, `deuda_id`, `canal`, `estado` (`'enviado'`, `'fallido'`, `'omitido'`), `modo_prueba`, `destinatario`, `monto`, `error`, `enviado_por`, `fecha_hora`.

### 2.14 Almuerzos especiales (migración 018, ADR 024)
- **`almuerzos_especiales`**: `id`, `solicitante`, `responsable`, `numero_contrato`, `fecha`, `cantidad_personas`, `menu_descripcion`, `receta_id`, `precio_unitario`, `total` (generada), `estado` (`'programado'`, `'entregado'`, `'cancelado'`), `pagado`, `fecha_hora_entrega`, `entregado_por`, `fecha_hora_pago`, `pago_registrado_por`, `observaciones`, `creado_por`.

### 2.15 Pagos con QR (migración 020, ADR 027)
- **`comprobantes_pago`**: `id`, `venta_id`, `usuario_id`, `huella` (SHA-256 de la imagen), `banco`, `numero_comprobante`, `valor`, `fecha_pago`, `hora_pago`, `destinatario_ok`, `confianza`, `texto_leido`, `estado` (`'aceptado'`, `'rechazado'`, `'en_revision'`), `motivo`, `imagen` e `imagen_tipo` (solo mientras está en revisión), `revisado_por`, `revisado_en`. Índices únicos parciales: la huella y el par banco + número no se repiten entre los aceptados y en revisión.

---

## 3. Control de Migraciones (`schema_migrations`)

La base de datos cuenta con una tabla de auditoría de esquema:
```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(255) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Cómo agregar una migración nueva
1. Crear un archivo en `backend/src/db/migrations/` siguiendo la convención de prefijo incremental:
   - Ejemplo: `002_agregar_columna_telefono.sql`
2. Escribir sentencias SQL DDL compatibles y seguras.
3. Al compilar el backend (`npm run build`), el script `bundle-migrations` registrará el archivo en `migrationsMap.ts`.
4. Al arrancar el servicio (`npm run migrate`), el runner detectará que la versión `002_agregar_columna_telefono.sql` aún no existe en `schema_migrations`, la ejecutará dentro de una transacción y la registrará.

### Migraciones 006 y 007 (ADR 016)
- `006_eliminar_perfil_invitado.sql`: borra los usuarios con rol `invitado` y sus datos (ventas, deudas, movimientos y sugerencias; antes devuelve al menú las porciones que habían reservado), recrea el enum `rol_usuario` sin `'invitado'` (cambia `usuarios.rol` y `solicitudes_cuenta.rol` y recrea su CHECK) y elimina `menus_dia.precio_invitado`. No toca las demás tablas.
- `007_almuerzos_invitados.sql`: crea el enum `tipo_almuerzo_invitado`, la tabla `almuerzos_invitados`, sus índices y su trigger.
- Las dos son idempotentes. Se aplican con `cd backend && npm run migrate:dev` o, a mano con psql, con `database/migracion_almuerzos_invitados.sql` (incluye los mismos archivos y los registra en `schema_migrations`).

### Migración 008: visitas con institución y responsable en texto
- `008_visitas_nombres_texto.sql` agrega `institucion_nombre` y `responsable_nombre`, copia los nombres de las visitas que ya existían (la institución desde `instituciones` y el responsable desde el instructor o `nombre_instructor_ext`, sin el sufijo "(Instructor SENA)" del instructor demo) y los deja obligatorios con máximo 150 caracteres.
- `institucion_id` deja de ser obligatoria, se elimina `chk_instructor_presente` y la FK a `instituciones` pasa de `ON DELETE CASCADE` a `ON DELETE SET NULL`: borrar una institución ya no borra visitas.
- Es idempotente y no borra datos. Se aplica con `cd backend && npm run migrate:dev`.

### Migración 021: entrega del almuerzo (ADR 029)
- `021_entrega_almuerzo.sql` agrega a `ventas` `entregado_en` y `entregado_por` y un índice parcial sobre las entregadas. `metodo_verificacion` guarda desde ahora cómo se confirmó la entrega (`manual` o `facial`).
- Es idempotente y no borra datos. Se aplica con `cd backend && npm run migrate:dev`.

### Migración 022: visitas canceladas (ADR 032)
- `022_visitas_canceladas.sql` asegura el valor `'cancelada'` en `estado_visita` y agrega `fecha_hora_cancelada`, `cancelada_por` y `motivo_cancelacion` con su CHECK.
- Es idempotente y no borra datos.

### Migración 023: inventario con 3 decimales y costo promedio (ADR 034)
- `023_inventario_decimales_costo_promedio.sql` lleva `materiales.stock_actual` y `stock_minimo` a `NUMERIC(12,3)` y agrega a `movimientos_kardex` `costo_unitario` y `costo_promedio`.
- Ampliar la escala no cambia ningún valor. Es idempotente y no borra datos.

### Aplicar las migraciones pendientes en la base local
En Render se aplican solas al arrancar (`npm run migrate`). En local:
```bash
cd backend
npm run migrate:dev
```
Solo aplica las que faltan en `schema_migrations`; ninguna de la 018 a la 023 borra datos.
