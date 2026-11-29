import { describe, it, beforeAll, beforeEach } from 'vitest';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/index.js';
import { cleanDatabase } from './helpers/db.js';
import { crearMenu, crearUsuario, firmarToken, type UsuarioTest } from './helpers/auth.js';
import { fechaRelativa } from './helpers/fechas.js';
import { fijarHoraBogota, restaurarReloj } from './helpers/tiempo.js';
import { cerrarMenusPasados, MENSAJE_MENU_PASADO, reiniciarRevisionMenus } from '../services/menus.service.js';

/** Cierre de los menús de días pasados (ADR 033). */
const app = createApp();

let encargado: UsuarioTest;
let aprendiz: UsuarioTest;

const auth = (u: UsuarioTest) => ({ Authorization: `Bearer ${u.token}` });
const estadoDe = async (id: string) =>
  (await pool.query('SELECT estado FROM menus_dia WHERE id = $1;', [id])).rows[0].estado as string;

beforeAll(async () => {
  await cleanDatabase();
  encargado = await crearUsuario('Encargado Menús', '7400000001', 'encargado');
  aprendiz = await crearUsuario('Aprendiz Menús', '7400000002', 'aprendiz');
});

beforeEach(async () => {
  await pool.query('DELETE FROM ventas;');
  await pool.query('DELETE FROM menus_dia;');
  reiniciarRevisionMenus();
});

describe('Cierre automático de los menús de días pasados', () => {
  it('pasa a completado los activos y agotados de días pasados; deja los de hoy, los futuros y los borradores', async () => {
    const ayerActivo = await crearMenu('Ayer activo', { diasAtras: 1 });
    const antierAgotado = await crearMenu('Antier agotado', { diasAtras: 2, estado: 'agotado' });
    const ayerBorrador = await crearMenu('Ayer borrador', { diasAtras: 1, estado: 'borrador' });
    const hoy = await crearMenu('Hoy');
    const manana = await crearMenu('Mañana', { diasAtras: -1 });

    assert.strictEqual(await cerrarMenusPasados({ forzar: true }), 2);
    assert.strictEqual(await estadoDe(ayerActivo), 'completado');
    assert.strictEqual(await estadoDe(antierAgotado), 'completado');
    assert.strictEqual(await estadoDe(ayerBorrador), 'borrador');
    assert.strictEqual(await estadoDe(hoy), 'activo');
    assert.strictEqual(await estadoDe(manana), 'activo');

    // Cada cierre queda en la auditoría, hecho por el sistema
    const auditoria = await pool.query(
      "SELECT usuario_id, datos_antes, datos_despues FROM auditoria WHERE accion = 'cerrar' AND entidad = 'menu_dia' AND entidad_id = $1;",
      [antierAgotado]
    );
    assert.strictEqual(auditoria.rowCount, 1);
    assert.strictEqual(auditoria.rows[0].usuario_id, null);
    assert.strictEqual(auditoria.rows[0].datos_antes.estado, 'agotado');
    assert.strictEqual(auditoria.rows[0].datos_despues.estado, 'completado');

    // Una segunda corrida no encuentra nada
    assert.strictEqual(await cerrarMenusPasados({ forzar: true }), 0);
  });

  it('el menú para reservar nunca es uno de un día pasado, aunque siga activo', async () => {
    const ayer = await crearMenu('Menú de ayer', { diasAtras: 1 });
    const res = await request(app).get('/api/menus/activo').set(auth(aprendiz));
    assert.strictEqual(res.status, 200);
    assert.notStrictEqual(res.body.id, ayer);
    assert.strictEqual(res.body.reservable, false);
    assert.strictEqual(await estadoDe(ayer), 'completado');
  });

  it('GET /api/menus del encargado ya trae cerrado el menú de ayer', async () => {
    const ayer = await crearMenu('Menú de ayer', { diasAtras: 1 });
    const res = await request(app).get('/api/menus').set(auth(encargado));
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.find((m: { id: string }) => m.id === ayer).estado, 'completado');
  });

  it('reservar un menú de un día pasado responde 409, aunque el cierre todavía no haya corrido', async () => {
    const ayer = await crearMenu('Menú de ayer', { diasAtras: 1 });
    fijarHoraBogota(8);
    try {
      const token = firmarToken(aprendiz, 'aprendiz');
      const porId = await request(app)
        .post('/api/consumos/reservar')
        .set('Authorization', `Bearer ${token}`)
        .send({ menu_id: ayer });
      assert.strictEqual(porId.status, 409, JSON.stringify(porId.body));
      assert.strictEqual(porId.body.message, MENSAJE_MENU_PASADO);

      // Sin id: no toma el de ayer como menú del día
      const sinId = await request(app).post('/api/consumos/reservar').set('Authorization', `Bearer ${token}`).send({});
      assert.strictEqual(sinId.status, 400, JSON.stringify(sinId.body));
    } finally {
      restaurarReloj();
    }
    const ventas = await pool.query('SELECT 1 FROM ventas WHERE menu_id = $1;', [ayer]);
    assert.strictEqual(ventas.rowCount, 0);
  });

  it('el encargado no puede volver a abrir ni publicar un menú de un día pasado', async () => {
    const ayer = await crearMenu('Menú de ayer', { diasAtras: 1, estado: 'completado' });
    const reabrir = await request(app).patch(`/api/menus/${ayer}/estado`).set(auth(encargado)).send({ estado: 'activo' });
    assert.strictEqual(reabrir.status, 409);
    assert.strictEqual(reabrir.body.message, MENSAJE_MENU_PASADO);

    const publicar = await request(app).post('/api/menus').set(auth(encargado)).send({
      nombre: 'Menú atrasado',
      fecha: fechaRelativa(-1),
      precio_aprendiz: 5000,
      cantidad_disponible: 50,
    });
    assert.strictEqual(publicar.status, 400);
    assert.match(publicar.body.message, /día que ya pasó/);

    // El menú de hoy sí cambia de estado
    const hoy = await crearMenu('Hoy');
    const agotar = await request(app).patch(`/api/menus/${hoy}/estado`).set(auth(encargado)).send({ estado: 'agotado' });
    assert.strictEqual(agotar.status, 200);
  });
});
