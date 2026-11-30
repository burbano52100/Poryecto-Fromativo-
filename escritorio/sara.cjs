/**
 * SARA.exe — versión de escritorio (ADR 035).
 *
 * Este archivo es el programa que va dentro de SARA.exe (Node SEA). Solo usa módulos de Node.
 * Al abrirlo:
 *   1. Lee SARA.config.json (lo crea con valores por defecto la primera vez).
 *   2. Enciende el PostgreSQL portátil de la carpeta pgsql/ con los datos en datos/postgres
 *      (la primera vez crea la base). Solo escucha en 127.0.0.1.
 *   3. Aplica las migraciones, crea el primer encargado y coordinador y, si se pidió, los datos demo.
 *   4. Inicia el servidor de SARA, que también entrega el sitio web, y abre el navegador.
 * Al cerrar la ventana (o con Ctrl+C) apaga PostgreSQL.
 *
 * Estructura de la carpeta:
 *   SARA.exe, SARA.config.json, LEEME.txt
 *   app/backend   (dist + node_modules de producción)   app/public (sitio web)   app/tessdata
 *   pgsql/        (bin, lib y share de PostgreSQL)       datos/     (se crea solo)
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync, spawn } = require('node:child_process');
const { createRequire } = require('node:module');

let esSea = false;
try {
  esSea = require('node:sea').isSea();
} catch {
  esSea = false;
}

// Dentro de SARA.exe la carpeta base es la del ejecutable; al probar con `node sara.cjs`, SARA_BASE.
const BASE = esSea ? path.dirname(process.execPath) : process.env.SARA_BASE || path.resolve(__dirname, '..', 'dist-escritorio', 'SARA');
const RUTAS = {
  config: path.join(BASE, 'SARA.config.json'),
  backend: path.join(BASE, 'app', 'backend'),
  sitio: path.join(BASE, 'app', 'public'),
  tessdata: path.join(BASE, 'app', 'tessdata'),
  pgBin: path.join(BASE, 'pgsql', 'bin'),
  datos: path.join(BASE, 'datos'),
  pgDatos: path.join(BASE, 'datos', 'postgres'),
  pgLog: path.join(BASE, 'datos', 'postgres.log'),
  secreto: path.join(BASE, 'datos', 'secreto.txt'),
  estado: path.join(BASE, 'datos', 'estado.json'),
};

const CONFIG_POR_DEFECTO = {
  _ayuda:
    'Cambia estos valores antes de abrir SARA.exe por primera vez. Las claves del encargado y del coordinador solo se usan para crear esas cuentas la primera vez; después se cambian desde el sitio web.',
  puerto: 3000,
  puerto_base_de_datos: 5433,
  abrir_navegador: true,
  datos_demo: false,
  encargado: { documento: '1000000001', clave: 'Encargado2026', nombre: 'Encargado del comedor', correo: 'encargado@sara.local' },
  coordinador: { documento: '1000000002', clave: 'Coordinador2026', nombre: 'Coordinación académica', correo: 'coordinador@sara.local' },
};

const log = (...partes) => console.log('[SARA]', ...partes);
const salirConError = (mensaje) => {
  console.error(`\n[SARA] ERROR: ${mensaje}\n`);
  console.error('Pulsa Enter para cerrar.');
  apagarPostgres();
  process.stdin.resume();
  process.stdin.once('data', () => process.exit(1));
};

function leerConfig() {
  if (!fs.existsSync(RUTAS.config)) {
    fs.writeFileSync(RUTAS.config, JSON.stringify(CONFIG_POR_DEFECTO, null, 2), 'utf8');
    log(`Se creó ${path.basename(RUTAS.config)} con los valores por defecto.`);
  }
  const leida = JSON.parse(fs.readFileSync(RUTAS.config, 'utf8').replace(/^﻿/, ''));
  return {
    ...CONFIG_POR_DEFECTO,
    ...leida,
    encargado: { ...CONFIG_POR_DEFECTO.encargado, ...(leida.encargado || {}) },
    coordinador: { ...CONFIG_POR_DEFECTO.coordinador, ...(leida.coordinador || {}) },
  };
}

/** Secreto para firmar las sesiones: se genera una vez y se guarda en datos/. */
function secretoJwt() {
  if (!fs.existsSync(RUTAS.secreto)) fs.writeFileSync(RUTAS.secreto, crypto.randomBytes(48).toString('hex'), 'utf8');
  return fs.readFileSync(RUTAS.secreto, 'utf8').trim();
}

const leerEstado = () => {
  try {
    return JSON.parse(fs.readFileSync(RUTAS.estado, 'utf8'));
  } catch {
    return {};
  }
};
const guardarEstado = (estado) => fs.writeFileSync(RUTAS.estado, JSON.stringify(estado, null, 2), 'utf8');

const pg = (programa) => path.join(RUTAS.pgBin, `${programa}.exe`);
const ejecutar = (programa, args, { sinSalida = false } = {}) =>
  spawnSync(pg(programa), args, {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, PGUSER: 'postgres' },
    // pg_ctl start deja a postgres con la salida heredada: si se leyera, spawnSync esperaría para siempre
    stdio: sinSalida ? 'ignore' : 'pipe',
  });

let puertoBd = 5433;
let postgresEncendido = false;

function encenderPostgres(puerto) {
  puertoBd = puerto;
  if (!fs.existsSync(pg('postgres'))) {
    throw new Error(`No se encontró PostgreSQL en ${RUTAS.pgBin}. La carpeta de SARA está incompleta.`);
  }
  fs.mkdirSync(RUTAS.datos, { recursive: true });

  if (!fs.existsSync(path.join(RUTAS.pgDatos, 'PG_VERSION'))) {
    log('Primera vez: creando la base de datos (tarda unos segundos)...');
    // Solo escucha en 127.0.0.1, así que la autenticación "trust" no expone la base a la red
    const r = ejecutar('initdb', ['-D', RUTAS.pgDatos, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
    if (r.status !== 0) throw new Error(`initdb falló:\n${r.stderr || r.stdout}`);
  }

  const estado = ejecutar('pg_ctl', ['status', '-D', RUTAS.pgDatos]);
  if (estado.status === 0) {
    log('PostgreSQL ya estaba encendido.');
  } else {
    log('Encendiendo la base de datos...');
    const r = ejecutar('pg_ctl', [
      'start',
      '-D',
      RUTAS.pgDatos,
      '-l',
      RUTAS.pgLog,
      '-w',
      '-t',
      '60',
      '-o',
      `-p ${puerto} -c listen_addresses=127.0.0.1`,
    ], { sinSalida: true });
    if (r.status !== 0) {
      let detalle = '';
      try {
        detalle = fs.readFileSync(RUTAS.pgLog, 'utf8').split('\n').slice(-15).join('\n');
      } catch {}
      throw new Error(`No se pudo encender PostgreSQL. ¿Está ocupado el puerto ${puerto}?\n${r.stderr || r.stdout}\n${detalle}`);
    }
  }
  postgresEncendido = true;

  const existe = ejecutar('psql', ['-h', '127.0.0.1', '-p', String(puerto), '-d', 'postgres', '-tAc', "SELECT 1 FROM pg_database WHERE datname = 'sara';"]);
  if (existe.status !== 0) throw new Error(`No se pudo consultar PostgreSQL:\n${existe.stderr}`);
  if (existe.stdout.trim() !== '1') {
    const r = ejecutar('createdb', ['-h', '127.0.0.1', '-p', String(puerto), '-E', 'UTF8', '-T', 'template0', 'sara']);
    if (r.status !== 0) throw new Error(`No se pudo crear la base "sara":\n${r.stderr}`);
    log('Base de datos "sara" creada.');
  }
}

function apagarPostgres() {
  if (!postgresEncendido) return;
  postgresEncendido = false;
  log('Apagando la base de datos...');
  ejecutar('pg_ctl', ['stop', '-D', RUTAS.pgDatos, '-m', 'fast', '-w', '-t', '20'], { sinSalida: true });
}

function direccionesRed(puerto) {
  const ips = [];
  for (const interfaces of Object.values(os.networkInterfaces())) {
    for (const i of interfaces || []) {
      if (i.family === 'IPv4' && !i.internal) ips.push(`http://${i.address}:${puerto}`);
    }
  }
  return ips;
}

function abrirNavegador(url) {
  spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

async function principal() {
  console.log('==============================================');
  console.log('  SARA - Sistema Automatizado de Solicitud de Almuerzos');
  console.log('  No cierres esta ventana mientras usas SARA.');
  console.log('==============================================\n');

  const config = leerConfig();
  encenderPostgres(Number(config.puerto_base_de_datos) || 5433);

  const puerto = Number(config.puerto) || 3000;
  Object.assign(process.env, {
    DOTENV_CONFIG_QUIET: 'true',
    NODE_ENV: 'production',
    PORT: String(puerto),
    DATABASE_URL: `postgresql://postgres@127.0.0.1:${puertoBd}/sara`,
    JWT_SECRET: secretoJwt(),
    FRONTEND_URL: `http://localhost:${puerto}`,
    SARA_FRONTEND_DIR: RUTAS.sitio,
    SARA_TESSDATA: RUTAS.tessdata,
    ADMIN_DOCUMENT: String(config.encargado.documento),
    ADMIN_PASSWORD: String(config.encargado.clave),
    ADMIN_NAME: String(config.encargado.nombre),
    ADMIN_EMAIL: String(config.encargado.correo),
    COORDINADOR_DOCUMENT: String(config.coordinador.documento),
    COORDINADOR_PASSWORD: String(config.coordinador.clave),
    COORDINADOR_NAME: String(config.coordinador.nombre),
    COORDINADOR_EMAIL: String(config.coordinador.correo),
  });
  // El backend vive en app/backend: se carga desde el disco con su propio node_modules
  process.chdir(RUTAS.backend);
  const requerir = createRequire(path.join(RUTAS.backend, 'package.json'));

  const { runMigrations } = requerir('./dist/db/migrate.js');
  await runMigrations();

  const estado = leerEstado();
  if (config.datos_demo && !estado.datosDemoCargados) {
    log('Cargando los datos de demostración (usuarios con clave demo123)...');
    process.env.SEED_DEMO = 'true';
    const { runSeed } = requerir('./dist/db/seed.js');
    await runSeed();
    guardarEstado({ ...estado, datosDemoCargados: new Date().toISOString() });
  }

  // Inicia Express (app.listen) y las tareas automáticas
  requerir('./dist/index.js');

  const local = `http://localhost:${puerto}`;
  console.log('\n----------------------------------------------');
  console.log(`  SARA está listo en: ${local}`);
  const red = direccionesRed(puerto);
  if (red.length > 0) {
    console.log('  Desde celulares en la misma red Wi-Fi:');
    for (const url of red) console.log(`    ${url}`);
  }
  console.log('  Para salir, cierra esta ventana o pulsa Ctrl+C.');
  console.log('----------------------------------------------\n');
  if (config.abrir_navegador !== false) setTimeout(() => abrirNavegador(local), 1500);
}

for (const senal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(senal, () => {
    apagarPostgres();
    process.exit(0);
  });
}
process.on('exit', apagarPostgres);

principal().catch((error) => salirConError(error && error.stack ? error.stack : String(error)));
