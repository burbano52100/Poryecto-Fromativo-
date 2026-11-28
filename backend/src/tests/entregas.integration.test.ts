import { describe, it, beforeAll, beforeEach, afterEach } from 'vitest';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/index.js';
import { cleanDatabase } from './helpers/db.js';
import { crearUsuario, crearFicha, crearMenu, type UsuarioTest } from './helpers/auth.js';
import { fijarHoraBogota, restaurarReloj } from './helpers/tiempo.js';

/** Entrega del almuerzo, aparte del pago (ADR 029). */
const app = createApp();

let encargado: UsuarioTest;
let pagado: UsuarioTest;
let beneficiario: UsuarioTest;
let sinPagar: UsuarioTest;
let instructor: UsuarioTest;
let fichaId: string;
let menuHoy: string;

const insertarVenta = async (
  usuario: UsuarioTest,
  menuId: string,
  estadoPago: string,
  metodoPago = 'qr',
  estado = 'completada'
) => {
  const res = await pool.query(
    `INSERT INTO ventas (usuario_id, menu_id, fecha_hora, precio_cobrado, metodo_pago, estado_pago, estado)
     VALUES ($1, $2, NOW(), $3, $4, $5, $6) RETURNING id;`,
    [usuario.id, menuId, estadoPago === 'gratis' ? 0 : 5000, metodoPago, estadoPago, estado]
  );
  return res.rows[0].id as string;
};

const entregar = (cuerpo: object, token = encargado.token) =>
  request(app).post('/api/entregas').set('Authorization', `Bearer ${token}`).send(cuerpo);

beforeAll(async () => {
  await cleanDatabase();
  fichaId = await crearFicha('2900001', 'Cocina');
  encargado = await crearUsuario('Encargada Comedor', '8500000001', 'encargado');
  pagado = await crearUsuario('Laura Pagó', '8500000002', 'aprendiz', { fichaId });
  beneficiario = await crearUsuario('Mario Beneficiario', '8500000003', 'aprendiz', { fichaId, esBeneficiario: true });
  sinPagar = await crearUsuario('Sofía Sin Pagar', '8500000004', 'aprendiz', { fichaId });
  instructor = await crearUsuario('Instructor Fía', '8500000005', 'instructor', { fichaId });
});

let ventaPagada: string;
let ventaGratis: string;
let ventaSinPagar: string;
let ventaFiada: string;

beforeEach(async () => {
  await pool.query('TRUNCATE TABLE auditoria, comprobantes_pago, ventas, menus_dia RESTART IDENTITY CASCADE;');
  menuHoy = await crearMenu('Menú de hoy');
  ventaPagada = await insertarVenta(pagado, menuHoy, 'pagado');
  ventaGratis = await insertarVenta(beneficiario, menuHoy, 'gratis', 'cortesia');
  ventaSinPagar = await insertarVenta(sinPagar, menuHoy, 'pendiente');
  ventaFiada = await insertarVenta(instructor, menuHoy, 'pendiente', 'credito');
});

describe('POST /api/entregas', () => {
  it('entrega una reserva pagada a mano y la persona la ve como entregada', async () => {
    const antes = await request(app).get('/api/consumos').set('Authorization', `Bearer ${pagado.token}`);
    assert.strictEqual(antes.body[0].entregado_en, null);

    const res = await entregar({ venta_id: ventaPagada });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.strictEqual(res.body.metodo_verificacion, 'manual');
    assert.ok(res.body.entregado_en);

    const venta = await pool.query(
      'SELECT entregado_en, entregado_por, metodo_verificacion FROM ventas WHERE id = $1;',
      [ventaPagada]
    );
    assert.ok(venta.rows[0].entregado_en);
    assert.strictEqual(venta.rows[0].entregado_por, encargado.id);
    assert.strictEqual(venta.rows[0].metodo_verificacion, 'manual');

    const despues = await request(app).get('/api/consumos').set('Authorization', `Bearer ${pagado.token}`);
    assert.ok(despues.body[0].entregado_en);
    assert.strictEqual(despues.body[0].cancelable, false);

    // La tarjeta del menú pasa a "Entregado"
    const menu = await request(app).get('/api/menus/activo').set('Authorization', `Bearer ${pagado.token}`);
    assert.ok(menu.body.mi_reserva.entregado_en);

    const auditoria = await pool.query("SELECT accion FROM auditoria WHERE entidad = 'venta' AND entidad_id = $1;", [ventaPagada]);
    assert.deepStrictEqual(auditoria.rows.map((r) => r.accion), ['marcar_entregado']);
  });

  it('entrega el almuerzo gratis del beneficiario y el fiado del instructor', async () => {
    assert.strictEqual((await entregar({ venta_id: ventaGratis })).status, 200);
    assert.strictEqual((await entregar({ venta_id: ventaFiada })).status, 200);
  });

  it('no entrega dos veces', async () => {
    assert.strictEqual((await entregar({ venta_id: ventaPagada })).status, 200);
    const otraVez = await entregar({ venta_id: ventaPagada });
    assert.strictEqual(otraVez.status, 409);
    assert.match(otraVez.body.message, /ya se entregó/);
  });

  it('no entrega lo que falta pagar con el QR ni una reserva anulada', async () => {
    const sinPago = await entregar({ venta_id: ventaSinPagar });
    assert.strictEqual(sinPago.status, 409);
    assert.match(sinPago.body.message, /no ha pagado/);

    await pool.query("UPDATE ventas SET estado = 'anulada' WHERE id = $1;", [ventaPagada]);
    const anulada = await entregar({ venta_id: ventaPagada });
    assert.strictEqual(anulada.status, 409);
    assert.match(anulada.body.message, /anulada/);

    const filas = await pool.query('SELECT COUNT(*)::int AS n FROM ventas WHERE entregado_en IS NOT NULL;');
    assert.strictEqual(filas.rows[0].n, 0);
  });

  it('no entrega el almuerzo de otro día', async () => {
    const menuAyer = await crearMenu('Menú de ayer', { diasAtras: 1, estado: 'completado' });
    const otro = await crearUsuario('Pedro Ayer', '8500000006', 'aprendiz', { fichaId });
    const ventaAyer = await insertarVenta(otro, menuAyer, 'pagado');
    const res = await entregar({ venta_id: ventaAyer });
    assert.strictEqual(res.status, 409);
    assert.match(res.body.message, /menú de hoy/);
  });

  it('el módulo facial entrega con el usuario reconocido, sin saber la venta', async () => {
    const res = await entregar({ usuario_id: pagado.id, metodo: 'facial' });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.strictEqual(res.body.venta_id, ventaPagada);
    const venta = await pool.query('SELECT metodo_verificacion FROM ventas WHERE id = $1;', [ventaPagada]);
    assert.strictEqual(venta.rows[0].metodo_verificacion, 'facial');

    const sinReserva = await entregar({ usuario_id: encargado.id, metodo: 'facial' });
    assert.strictEqual(sinReserva.status, 404);
  });

  it('deshace una entrega marcada por error y se puede volver a entregar', async () => {
    assert.strictEqual((await entregar({ venta_id: ventaPagada })).status, 200);
    const deshacer = (id: string, token = encargado.token) =>
      request(app).delete(`/api/entregas/${id}`).set('Authorization', `Bearer ${token}`);

    assert.strictEqual((await deshacer(ventaPagada, pagado.token)).status, 403);
    const res = await deshacer(ventaPagada);
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    const venta = await pool.query('SELECT entregado_en, entregado_por FROM ventas WHERE id = $1;', [ventaPagada]);
    assert.strictEqual(venta.rows[0].entregado_en, null);
    assert.strictEqual(venta.rows[0].entregado_por, null);

    const otraVez = await deshacer(ventaPagada);
    assert.strictEqual(otraVez.status, 409);
    assert.match(otraVez.body.message, /no estaba entregado/);
    assert.strictEqual((await deshacer('abc')).status, 400);
    assert.strictEqual((await deshacer('00000000-0000-0000-0000-000000000000')).status, 404);

    assert.strictEqual((await entregar({ venta_id: ventaPagada })).status, 200);
    const auditoria = await pool.query(
      "SELECT accion FROM auditoria WHERE entidad = 'venta' AND entidad_id = $1;",
      [ventaPagada]
    );
    assert.deepStrictEqual(auditoria.rows.map((r) => r.accion).sort(), ['marcar_entregado', 'marcar_entregado', 'revertir']);
  });

  it('no deshace la entrega de otro día', async () => {
    const menuAyer = await crearMenu('Menú de ayer', { diasAtras: 1, estado: 'completado' });
    const otro = await crearUsuario('Rosa Ayer', '8500000007', 'aprendiz', { fichaId });
    const ventaAyer = await insertarVenta(otro, menuAyer, 'pagado');
    await pool.query('UPDATE ventas SET entregado_en = NOW() - interval \'1 day\' WHERE id = $1;', [ventaAyer]);
    const res = await request(app).delete(`/api/entregas/${ventaAyer}`).set('Authorization', `Bearer ${encargado.token}`);
    assert.strictEqual(res.status, 409);
    assert.match(res.body.message, /menú de hoy/);
  });

  it('valida el cuerpo y el rol', async () => {
    assert.strictEqual((await entregar({})).status, 400);
    assert.strictEqual((await entregar({ venta_id: ventaPagada, usuario_id: pagado.id })).status, 400);
    assert.strictEqual((await entregar({ venta_id: 'abc' })).status, 400);
    const metodo = await entregar({ venta_id: ventaPagada, metodo: 'qr' });
    assert.strictEqual(metodo.status, 400);
    assert.match(metodo.body.message, /manual/);
    assert.strictEqual((await entregar({ venta_id: '00000000-0000-0000-0000-000000000000' })).status, 404);
    assert.strictEqual((await entregar({ venta_id: ventaPagada }, pagado.token)).status, 403);
    assert.strictEqual((await entregar({ venta_id: ventaPagada }, instructor.token)).status, 403);
  });
});

describe('Entrega en Grupos y Ventas', () => {
  afterEach(() => restaurarReloj());

  it('Grupos cuenta los entregados y muestra quién ya recibió el almuerzo', async () => {
    await entregar({ venta_id: ventaPagada });

    const grupos = await request(app).get('/api/grupos').set('Authorization', `Bearer ${encargado.token}`);
    const cocina = grupos.body.find((g: { ficha: string }) => g.ficha === '2900001');
    assert.strictEqual(cocina.entregadosHoy, 1);

    const aprendices = await request(app)
      .get(`/api/grupos/${fichaId}/aprendices`)
      .set('Authorization', `Bearer ${encargado.token}`);
    const laura = aprendices.body.aprendices.find((a: { venta_id: string }) => a.venta_id === ventaPagada);
    const sofia = aprendices.body.aprendices.find((a: { venta_id: string }) => a.venta_id === ventaSinPagar);
    assert.ok(laura.entregado_en);
    assert.strictEqual(sofia.entregado_en, null);
  });

  it('lista a todos los instructores de hoy, fiados incluidos', async () => {
    const res = await request(app).get('/api/grupos/instructores-hoy').set('Authorization', `Bearer ${encargado.token}`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(
      res.body.instructores.map((i: { venta_id: string; fiado: boolean }) => [i.venta_id, i.fiado]),
      [[ventaFiada, true]]
    );
  });

  it('Ventas trae la hora de entrega de cada reserva', async () => {
    await entregar({ venta_id: ventaGratis });
    const res = await request(app).get('/api/ventas?period=dia').set('Authorization', `Bearer ${encargado.token}`);
    const gratis = res.body.transacciones.find((t: { id: string }) => t.id === ventaGratis);
    const pendiente = res.body.transacciones.find((t: { id: string }) => t.id === ventaSinPagar);
    assert.ok(gratis.entregado_en);
    assert.strictEqual(pendiente.entregado_en, null);
  });

  it('un almuerzo entregado no vuelve a pendiente ni se cancela', async () => {
    await entregar({ venta_id: ventaPagada });
    const pago = await request(app)
      .patch(`/api/grupos/ventas/${ventaPagada}/pago`)
      .set('Authorization', `Bearer ${encargado.token}`)
      .send({ pagado: false });
    assert.strictEqual(pago.status, 409);

    // El beneficiario podría cancelar su reserva en horario, pero no la que ya recibió
    await entregar({ venta_id: ventaGratis });
    fijarHoraBogota(8);
    const cancelar = await request(app)
      .post(`/api/consumos/${ventaGratis}/cancelar`)
      .set('Authorization', `Bearer ${beneficiario.token}`);
    assert.strictEqual(cancelar.status, 409);
    assert.match(cancelar.body.message, /Ya recibiste/);
    const venta = await pool.query('SELECT estado FROM ventas WHERE id = $1;', [ventaGratis]);
    assert.strictEqual(venta.rows[0].estado, 'completada');
  });
});

describe('Almuerzos pagados sin recoger (ADR 030)', () => {
  const sinRecoger = (consulta = '', token = encargado.token) =>
    request(app).get(`/api/entregas/sin-recoger${consulta}`).set('Authorization', `Bearer ${token}`);

  it('lista lo pagado, gratis o fiado que no se ha recogido, sin lo pendiente con QR', async () => {
    await entregar({ venta_id: ventaPagada });
    const res = await sinRecoger();
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.deepStrictEqual(
      res.body.personas.map((p: { venta_id: string }) => p.venta_id).sort(),
      [ventaGratis, ventaFiada].sort(),
      'Laura ya recibió y Sofía no ha pagado'
    );
    assert.strictEqual(res.body.cantidad, 2);
    assert.strictEqual(res.body.valor, 5000, 'el gratis vale $0 y el fiado $5.000');
    const fiado = res.body.personas.find((p: { venta_id: string }) => p.venta_id === ventaFiada);
    assert.strictEqual(fiado.fiado, true);
    assert.strictEqual(fiado.ficha, '2900001');
  });

  it('consulta otro día y valida la fecha y el rol', async () => {
    const menuAyer = await crearMenu('Menú de ayer', { diasAtras: 1, estado: 'completado' });
    const otro = await crearUsuario('Tomás No Vino', '8500000008', 'aprendiz', { fichaId });
    const ventaAyer = await insertarVenta(otro, menuAyer, 'pagado');
    const ayer = (await pool.query("SELECT TO_CHAR(fecha, 'YYYY-MM-DD') AS f FROM menus_dia WHERE id = $1;", [menuAyer])).rows[0].f;

    const res = await sinRecoger(`?fecha=${ayer}`);
    assert.deepStrictEqual(res.body.personas.map((p: { venta_id: string }) => p.venta_id), [ventaAyer]);
    assert.strictEqual((await sinRecoger('?fecha=ayer')).status, 400);
    assert.strictEqual((await sinRecoger('', pagado.token)).status, 403);
  });

  it('el resumen del cierre de caja dice cuántos almuerzos sobraron', async () => {
    await entregar({ venta_id: ventaGratis });
    const res = await request(app).get('/api/cierres-caja/resumen').set('Authorization', `Bearer ${encargado.token}`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body.sin_recoger, { almuerzos: 2, valor: 10000 });
  });
});
