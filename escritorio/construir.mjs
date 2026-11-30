/**
 * Arma la versión de escritorio de SARA en dist-escritorio/SARA (ADR 035).
 *
 *   node escritorio/construir.mjs
 *
 * Requisitos en el equipo que construye (no en el que usa SARA.exe):
 *   - Windows con Node.js 22 o superior (se copia su node.exe para hacer SARA.exe).
 *   - `npm ci` hecho en backend/ y frontend/.
 *   - PostgreSQL 14 o superior instalado (se copian sus carpetas bin, lib y share).
 *     Ruta por defecto: C:\Program Files\PostgreSQL\17; se cambia con SARA_PG_DIR.
 *   - Internet la primera vez: npx descarga postject y tesseract.js descarga el idioma español.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SALIDA = path.join(RAIZ, 'dist-escritorio', 'SARA');
const TEMPORAL = path.join(RAIZ, 'dist-escritorio', 'construccion');
const PG_DIR = process.env.SARA_PG_DIR || 'C:\\Program Files\\PostgreSQL\\17';

const paso = (texto) => console.log(`\n=== ${texto}`);
const correr = (comando, cwd, env = {}) => execSync(comando, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
const copiar = (desde, hacia) => fs.cpSync(desde, hacia, { recursive: true, dereference: true });

if (process.platform !== 'win32') throw new Error('SARA.exe se construye en Windows.');
for (const carpeta of ['backend', 'frontend']) {
  if (!fs.existsSync(path.join(RAIZ, carpeta, 'node_modules'))) throw new Error(`Falta "npm ci" en ${carpeta}/.`);
}
if (!fs.existsSync(path.join(PG_DIR, 'bin', 'postgres.exe'))) {
  throw new Error(`No se encontró PostgreSQL en ${PG_DIR}. Indica la ruta con SARA_PG_DIR.`);
}

paso('Limpiando dist-escritorio');
// Se conserva datos/ si ya existe una carpeta armada, para no perder lo que se haya registrado
const datosPrevios = path.join(SALIDA, 'datos');
const respaldoDatos = path.join(RAIZ, 'dist-escritorio', 'datos-respaldo');
if (fs.existsSync(datosPrevios)) fs.renameSync(datosPrevios, respaldoDatos);
// Se vacía el contenido (no la carpeta): en Windows una ventana abierta en SARA impide borrarla
fs.mkdirSync(SALIDA, { recursive: true });
for (const hijo of fs.readdirSync(SALIDA)) {
  if (hijo === 'SARA.config.json') continue; // se conserva la configuración que haya editado el usuario
  fs.rmSync(path.join(SALIDA, hijo), { recursive: true, force: true });
}
fs.rmSync(TEMPORAL, { recursive: true, force: true });
fs.mkdirSync(path.join(SALIDA, 'app'), { recursive: true });
fs.mkdirSync(TEMPORAL, { recursive: true });
if (fs.existsSync(respaldoDatos)) fs.renameSync(respaldoDatos, datosPrevios);

paso('Backend: compilando');
correr('npm run build', path.join(RAIZ, 'backend'));
const backendSalida = path.join(SALIDA, 'app', 'backend');
fs.mkdirSync(backendSalida, { recursive: true });
copiar(path.join(RAIZ, 'backend', 'dist'), path.join(backendSalida, 'dist'));
for (const archivo of ['package.json', 'package-lock.json']) {
  fs.copyFileSync(path.join(RAIZ, 'backend', archivo), path.join(backendSalida, archivo));
}
paso('Backend: dependencias de producción');
copiar(path.join(RAIZ, 'backend', 'node_modules'), path.join(backendSalida, 'node_modules'));
correr('npm prune --omit=dev --no-audit --no-fund', backendSalida);

paso('Sitio web: compilando con la API en el mismo servidor');
correr(`npx vite build --base=/ --outDir "${path.join(SALIDA, 'app', 'public')}" --emptyOutDir`, path.join(RAIZ, 'frontend'), {
  VITE_API_URL: '/api',
});

paso(`PostgreSQL portátil desde ${PG_DIR}`);
for (const carpeta of ['bin', 'lib', 'share']) copiar(path.join(PG_DIR, carpeta), path.join(SALIDA, 'pgsql', carpeta));
// Librerías de Visual C++ que usa PostgreSQL, por si el otro computador no las tiene
for (const dll of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']) {
  const origen = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', dll);
  const destino = path.join(SALIDA, 'pgsql', 'bin', dll);
  if (fs.existsSync(origen) && !fs.existsSync(destino)) fs.copyFileSync(origen, destino);
}

paso('Idioma español para leer los comprobantes (sin internet al usar SARA)');
const tessdata = path.join(SALIDA, 'app', 'tessdata');
fs.mkdirSync(tessdata, { recursive: true });
// Se guarda una copia en dist-escritorio/tessdata-cache para no descargarlo en cada construcción
const cacheConstruccion = path.join(RAIZ, 'dist-escritorio', 'tessdata-cache', 'spa.traineddata');
const cacheLocal = [cacheConstruccion, path.join(process.env.TEMP || '', 'sara-tessdata', 'spa.traineddata')].find((f) =>
  fs.existsSync(f)
);
if (cacheLocal) {
  fs.copyFileSync(cacheLocal, path.join(tessdata, 'spa.traineddata'));
} else {
  const script = path.join(TEMPORAL, 'idioma.mjs');
  fs.writeFileSync(
    script,
    `import { createWorker } from 'tesseract.js';\nconst w = await createWorker('spa', 1, { cachePath: ${JSON.stringify(tessdata)} });\nawait w.terminate();\n`
  );
  // Se ejecuta desde app/backend para que encuentre tesseract.js en su node_modules
  const copia = path.join(backendSalida, '_idioma.mjs');
  fs.copyFileSync(script, copia);
  try {
    correr('node _idioma.mjs', backendSalida);
  } catch {
    // Plan B: el mismo archivo que usa tesseract.js (modelo LSTM), bajado con curl y descomprimido
    console.log('tesseract.js no pudo descargar el idioma; se intenta con curl.');
    const gz = path.join(TEMPORAL, 'spa.traineddata.gz');
    execFileSync(
      'curl',
      ['-sSfL', '--retry', '3', '-o', gz, 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz'],
      { stdio: 'inherit' }
    );
    fs.writeFileSync(path.join(tessdata, 'spa.traineddata'), zlib.gunzipSync(fs.readFileSync(gz)));
  } finally {
    fs.rmSync(copia, { force: true });
  }
}
if (!fs.existsSync(path.join(tessdata, 'spa.traineddata'))) throw new Error('No se pudo preparar spa.traineddata.');
fs.mkdirSync(path.dirname(cacheConstruccion), { recursive: true });
fs.copyFileSync(path.join(tessdata, 'spa.traineddata'), cacheConstruccion);

paso('SARA.exe (Node SEA)');
const blob = path.join(TEMPORAL, 'sara.blob');
const configSea = path.join(TEMPORAL, 'sea-config.json');
fs.writeFileSync(
  configSea,
  JSON.stringify({ main: path.join(RAIZ, 'escritorio', 'sara.cjs'), output: blob, disableExperimentalSEAWarning: true }, null, 2)
);
execFileSync(process.execPath, ['--experimental-sea-config', configSea], { stdio: 'inherit' });
const exe = path.join(SALIDA, 'SARA.exe');
fs.copyFileSync(process.execPath, exe);
correr(
  `npx --yes postject@1.0.0-alpha.6 "${exe}" NODE_SEA_BLOB "${blob}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`,
  TEMPORAL
);

paso('Configuración y LEEME');
if (!fs.existsSync(path.join(SALIDA, 'SARA.config.json'))) {
  fs.copyFileSync(path.join(RAIZ, 'escritorio', 'SARA.config.json'), path.join(SALIDA, 'SARA.config.json'));
}
fs.copyFileSync(path.join(RAIZ, 'escritorio', 'LEEME.txt'), path.join(SALIDA, 'LEEME.txt'));
fs.rmSync(TEMPORAL, { recursive: true, force: true });

const tamano = (carpeta) =>
  fs.readdirSync(carpeta, { recursive: true, withFileTypes: true }).reduce((total, e) => {
    if (!e.isFile()) return total;
    return total + fs.statSync(path.join(e.parentPath ?? e.path, e.name)).size;
  }, 0);
console.log(`\nListo: ${SALIDA} (${Math.round(tamano(SALIDA) / 1024 / 1024)} MB). Abre SARA.exe.`);
