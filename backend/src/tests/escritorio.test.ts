import { describe, it, beforeAll, afterAll } from 'vitest';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../app.js';

/** Versión de escritorio (ADR 035): el mismo servidor entrega el sitio web. */
let carpeta: string;

beforeAll(() => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'sara-sitio-'));
  fs.writeFileSync(path.join(carpeta, 'index.html'), '<!doctype html><title>SARA</title>');
});

afterAll(() => {
  delete process.env.SARA_FRONTEND_DIR;
  fs.rmSync(carpeta, { recursive: true, force: true });
});

describe('Servidor con el sitio web (SARA.exe)', () => {
  it('entrega index.html en / y la CSP no pide https', async () => {
    process.env.SARA_FRONTEND_DIR = carpeta;
    const res = await request(createApp()).get('/');
    assert.strictEqual(res.status, 200);
    assert.match(res.text, /<title>SARA<\/title>/);
    assert.doesNotMatch(res.headers['content-security-policy'] ?? '', /upgrade-insecure-requests/);
    assert.strictEqual(res.headers['strict-transport-security'], undefined);
  });

  it('acepta el origen del propio servidor (localhost o la IP de la red) y rechaza otros', async () => {
    process.env.SARA_FRONTEND_DIR = carpeta;
    const app = createApp();
    const propio = await request(app).get('/api/health').set('Host', '192.168.1.20:3000').set('Origin', 'http://192.168.1.20:3000');
    assert.strictEqual(propio.headers['access-control-allow-origin'], 'http://192.168.1.20:3000');

    const ajeno = await request(app).get('/api/health').set('Host', '192.168.1.20:3000').set('Origin', 'http://malicioso.test');
    assert.strictEqual(ajeno.headers['access-control-allow-origin'], undefined);
  });

  it('sin SARA_FRONTEND_DIR no entrega el sitio ni acepta orígenes que no estén en la lista', async () => {
    delete process.env.SARA_FRONTEND_DIR;
    const app = createApp();
    assert.strictEqual((await request(app).get('/')).status, 404);
    const ajeno = await request(app).get('/api/health').set('Host', 'localhost:3000').set('Origin', 'http://localhost:3000');
    assert.strictEqual(ajeno.headers['access-control-allow-origin'], undefined);
    const permitido = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    assert.strictEqual(permitido.headers['access-control-allow-origin'], 'http://localhost:5173');
  });
});
