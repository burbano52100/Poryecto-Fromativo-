import { describe, it, beforeAll, beforeEach } from 'vitest';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/index.js';
import { cleanDatabase } from './helpers/db.js';
import { crearUsuario, type UsuarioTest } from './helpers/auth.js';
import { fechaRelativa } from './helpers/fechas.js';
import { costoPromedioPonderado } from '../services/inventario.service.js';
import { revisarVencimientos } from '../services/avisosInventario.service.js';

/** Inventario con 3 decimales, costo promedio ponderado y avisos (ADR 034). */
const app = createApp();

let encargado: UsuarioTest;
let aprendiz: UsuarioTest;
let contador = 0;

const api = (method: 'get' | 'post' | 'patch', path: string, body?: object, token = encargado.token) => {
  const req = request(app)[method](`/api/inventario${path}`).set('Authorization', `Bearer ${token}`);
  return body ? req.send(body) : req;
};

const crearMaterial = async (extra: Record<string, unknown> = {}) => {
  contador += 1;
  const res = await api('post', '/materiales', {
    name: `Insumo ${contador}`,
    code: `MEJ-${contador}`,
    unit: 'Kg',
    stock: 10,
    stock_minimo: 5,
    costo_unitario: 1000,
    ...extra,
  });
  assert.strictEqual(res.status, 201, JSON.stringify(res.body));
  return res.body as { id: string; name: string; stock: number; stock_minimo: number; costo: number; estado: string };
};

const alertasDe = async (materialId: string, tipo: string) =>
  (await pool.query("SELECT mensaje FROM alertas WHERE tipo = $1 AND datos->>'materialId' = $2;", [tipo, materialId])).rows;

beforeAll(async () => {
  await cleanDatabase();
  encargado = await crearUsuario('Encargado Bodega', '7500000001', 'encargado');
  aprendiz = await crearUsuario('Aprendiz Bodega', '7500000002', 'aprendiz');
});

beforeEach(async () => {
  await pool.query('DELETE FROM alertas;');
});

describe('Stock con 3 decimales', () => {
  it('el stock, el mínimo y los movimientos guardan 3 decimales sin redondear', async () => {
    const mat = await crearMaterial({ stock: 2.125, stock_minimo: 0.875 });
    assert.strictEqual(mat.stock, 2.125);
    assert.strictEqual(mat.stock_minimo, 0.875);

    const salida = await api('post', `/materiales/${mat.id}/salidas`, { cantidad: 0.005, concepto: 'Prueba de gramos' });
    assert.strictEqual(salida.status, 201, JSON.stringify(salida.body));
    assert.strictEqual(salida.body.material.stock, 2.12);

    const fila = await pool.query('SELECT stock_actual::text AS s FROM materiales WHERE id = $1;', [mat.id]);
    assert.strictEqual(fila.rows[0].s, '2.120');
  });

  it('rechaza más de 3 decimales en cantidades y en el stock mínimo', async () => {
    const mat = await crearMaterial();
    const entrada = await api('post', `/materiales/${mat.id}/entradas`, { cantidad: 0.0005 });
    assert.strictEqual(entrada.status, 400);
    assert.match(entrada.body.message, /máximo 3 decimales/);
    const minimo = await api('patch', `/materiales/${mat.id}`, { stock_minimo: 1.2345 });
    assert.strictEqual(minimo.status, 400);
    assert.match(minimo.body.message, /máximo 3 decimales/);
  });
});

describe('Costo promedio ponderado en las entradas', () => {
  it('calcula el promedio entre lo que había y lo que entra', () => {
    assert.strictEqual(costoPromedioPonderado(10, 1000, 10, 2000), 1500);
    assert.strictEqual(costoPromedioPonderado(3, 1000, 1, 1100), 1025);
    assert.strictEqual(costoPromedioPonderado(0, 1000, 5, 1200), 1200); // sin stock: el de la compra
    assert.strictEqual(costoPromedioPonderado(-1, 1000, 5, 1200), 1200);
  });

  it('una entrada con costo cambia el costo del material al promedio y lo deja en el kardex', async () => {
    const mat = await crearMaterial({ stock: 10, costo_unitario: 1000 });
    const res = await api('post', `/materiales/${mat.id}/entradas`, { cantidad: 30, costo_unitario: 1400 });
    assert.strictEqual(res.status, 201, JSON.stringify(res.body));
    // (10 × 1.000 + 30 × 1.400) ÷ 40 = 1.300
    assert.strictEqual(res.body.material.costo, 1300);

    const kardex = await api('get', `/kardex?material_id=${mat.id}&tipo=entrada`);
    const ultima = kardex.body.items[0];
    assert.strictEqual(ultima.costo_unitario, 1400);
    assert.strictEqual(ultima.costo_promedio, 1300);

    const auditoria = await pool.query(
      "SELECT datos_despues FROM auditoria WHERE entidad = 'movimiento_inventario' AND entidad_id = $1;",
      [res.body.movimiento_id]
    );
    assert.strictEqual(auditoria.rows[0].datos_despues.costo_promedio, 1300);
  });

  it('una entrada sin costo se valora al costo actual y no lo cambia', async () => {
    const mat = await crearMaterial({ stock: 4, costo_unitario: 2500 });
    const res = await api('post', `/materiales/${mat.id}/entradas`, { cantidad: 6 });
    assert.strictEqual(res.body.material.costo, 2500);
    const kardex = await api('get', `/kardex?material_id=${mat.id}&tipo=entrada`);
    assert.strictEqual(kardex.body.items[0].costo_unitario, 2500);
  });

  it('el ingreso inicial guarda su costo en el kardex', async () => {
    const mat = await crearMaterial({ stock: 3, costo_unitario: 4200 });
    const kardex = await api('get', `/kardex?material_id=${mat.id}`);
    assert.strictEqual(kardex.body.items[0].costo_unitario, 4200);
    assert.strictEqual(kardex.body.items[0].costo_promedio, 4200);
  });
});

describe('Avisos del inventario', () => {
  it('avisa una sola vez cuando una salida deja el stock en el mínimo o por debajo', async () => {
    const mat = await crearMaterial({ stock: 8, stock_minimo: 5 });
    await api('post', `/materiales/${mat.id}/salidas`, { cantidad: 2, concepto: 'Almuerzos' }); // 6: aún sobre el mínimo
    assert.strictEqual((await alertasDe(mat.id, 'stock_bajo')).length, 0);

    await api('post', `/materiales/${mat.id}/salidas`, { cantidad: 2, concepto: 'Almuerzos' }); // 4: cruza el mínimo
    const alertas = await alertasDe(mat.id, 'stock_bajo');
    assert.strictEqual(alertas.length, 1);
    assert.match(alertas[0].mensaje, /quedó en 4 Kg, por debajo del mínimo de 5 Kg/);

    await api('post', '/mermas', { material_id: mat.id, quantity: 1, reason: 'Se dañó' }); // 3: ya estaba bajo
    assert.strictEqual((await alertasDe(mat.id, 'stock_bajo')).length, 1);
  });

  it('GET /avisos lista vencidos, por vencer y bajo el mínimo, en ese orden', async () => {
    await pool.query('UPDATE materiales SET activo = false;');
    const vencido = await crearMaterial({ name: 'Leche vencida', expiry: fechaRelativa(-2), stock: 6 });
    const porVencer = await crearMaterial({ name: 'Queso por vencer', expiry: fechaRelativa(3), stock: 6 });
    const bajo = await crearMaterial({ name: 'Arroz bajo', stock: 2, stock_minimo: 5 });
    await crearMaterial({ name: 'Sin stock vencido', expiry: fechaRelativa(-1), stock: 0, stock_minimo: 0 });
    await crearMaterial({ name: 'Bien', expiry: fechaRelativa(30), stock: 20 });

    const res = await api('get', '/avisos');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(
      res.body.map((a: { tipo: string; material_id: string; dias: number | null }) => [a.tipo, a.material_id, a.dias]),
      [
        ['vencido', vencido.id, -2],
        ['por_vencer', porVencer.id, 3],
        ['bajo_minimo', bajo.id, null],
      ]
    );
    assert.strictEqual(vencido.estado, 'Vencido');
    assert.strictEqual((await api('get', '/avisos', undefined, aprendiz.token)).status, 403);
  });

  it('la revisión de vencimientos crea una alerta por material y fecha, sin repetirla', async () => {
    await pool.query('UPDATE materiales SET activo = false;');
    const vencido = await crearMaterial({ name: 'Yogur', expiry: fechaRelativa(-1), stock: 4 });
    const porVencer = await crearMaterial({ name: 'Crema', expiry: fechaRelativa(0), stock: 2 });

    assert.strictEqual(await revisarVencimientos(), 2);
    assert.strictEqual(await revisarVencimientos(), 0);
    assert.match((await alertasDe(vencido.id, 'material_vencido'))[0].mensaje, /Yogur venció el .* quedan 4 Kg/);
    assert.match((await alertasDe(porVencer.id, 'material_por_vencer'))[0].mensaje, /Crema vence hoy/);

    // Si cambia la fecha de vencimiento (llegó un lote nuevo), vuelve a avisar
    await api('patch', `/materiales/${porVencer.id}`, { expiry: fechaRelativa(2) });
    assert.strictEqual(await revisarVencimientos(), 1);
  });
});
