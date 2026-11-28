import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { montar, avanzar } from '../util/ayuda.js';
import { esperar } from '../util/real.js';
import { crearServidor, crearServidorHttp } from '../src/servidor.js';
import { crearRutaIngesta, LIMITE_CUERPO, validarLectura } from '../src/ingesta.js';
import { crearRutaHistorial } from '../src/historial.js';

async function arrancar({ token, nBases = 2, cors } = {}) {
  const m = montar({ nBases });
  await m.gateway.iniciar();
  const http = crearServidorHttp({ gateway: m.gateway, host: '127.0.0.1', port: 0, rutas: [crearRutaIngesta({ token }), crearRutaHistorial({ cors })] });
  const puerto = await http.escuchar();
  const url = `http://127.0.0.1:${puerto}`;
  const post = (cuerpo, { headers = {}, ruta = '/ingesta', metodo = 'POST', crudo = false } = {}) => fetch(url + ruta, {
    method: metodo, headers: { 'content-type': 'application/json', ...headers }, body: metodo === 'GET' ? undefined : (crudo ? cuerpo : JSON.stringify(cuerpo)),
  });
  return { m, http, puerto, url, post, cerrar: () => http.cerrar() };
}
const hora = (m) => new Date(m.reloj.ahora()).toISOString();

test('ingesta: 202, la lectura pasa por el normalizador y llega al valor actual, al historial (origen ingesta) y al WebSocket', async () => {
  const a = await arrancar();
  const ws = crearServidor({ gateway: a.m.gateway, host: '127.0.0.1', port: 0 });
  const pws = await ws.escuchar();
  const cli = new WebSocket(`ws://127.0.0.1:${pws}`);
  const recibidos = [];
  cli.on('message', (d) => recibidos.push(JSON.parse(d.toString())));
  try {
    await new Promise((ok) => cli.once('open', ok));
    const t = hora(a.m);
    const r = await a.post({ base: 'B01', variable: 'T_carga', valor: 412.5, t });
    assert.equal(r.status, 202);
    assert.deepEqual(await r.json(), { aceptadas: 1 });
    assert.deepEqual(a.m.gateway.valores.get('B01').T_carga, { v: 412.5, q: 'good' });

    avanzar(a.m, 2000, 1000);   // vacía las muestras pendientes
    const msg = await esperar(() => recibidos.find((x) => x.tipo === 'muestras' && x.base === 'B01' && x.valores.T_carga), 3000, 'muestras por WebSocket');
    assert.deepEqual(msg.valores.T_carga, { v: 412.5, q: 'good' });

    const h = await (await fetch(`${a.url}/historial?base=B01&variable=T_carga`)).json();
    assert.deepEqual(h.puntos, [{ t, variable: 'T_carga', v: 412.5, q: 'good', o: 'ingesta' }]);
    // el historial NO se sirve por el puerto del WebSocket
    assert.equal((await fetch(`http://127.0.0.1:${pws}/historial?base=B01`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${pws}/salud`)).status, 200);
  } finally { cli.terminate(); await ws.cerrar(); await a.cerrar(); }
});

test('ingesta: arreglo, booleanos, ms epoch, hora del servidor por defecto y calidad explícita', async () => {
  const a = await arrancar();
  try {
    const ahora = a.m.reloj.ahora();
    const r = await a.post([
      { base: 'B01', variable: 'T_carga', valor: 300, t: ahora - 1000 },
      { base: 'B02', variable: 'campana_calentamiento', valor: true },
      { base: 'B02', variable: 'T_calentamiento', valor: 55.5, calidad: 'uncertain' },
    ]);
    assert.equal(r.status, 202); assert.deepEqual(await r.json(), { aceptadas: 3 });
    const v = a.m.gateway.valores;
    assert.deepEqual(v.get('B02').campana_calentamiento, { v: true, q: 'good' });
    assert.deepEqual(v.get('B02').T_calentamiento, { v: 55.5, q: 'uncertain' });
    const h = await (await fetch(`${a.url}/historial?base=B01&variable=T_carga`)).json();
    assert.equal(h.puntos[0].t, new Date(ahora - 1000).toISOString());
    const h2 = await (await fetch(`${a.url}/historial?base=B02&variable=campana_calentamiento`)).json();
    assert.equal(h2.puntos[0].t, new Date(ahora).toISOString());
  } finally { await a.cerrar(); }
});

test('ingesta: validación estricta (400 con el índice del dato inválido y nada se acepta)', async () => {
  const a = await arrancar();
  const ok = { base: 'B01', variable: 'T_carga', valor: 400 };
  const malos = [
    [{ ...ok, base: 'B99' }, /base desconocida/], [{ ...ok, base: 'b01' }, /base inválida/], [{ ...ok, base: 7 }, /base inválida/],
    [{ ...ok, variable: 'T_inventada' }, /esquema canónico/], [{ ...ok, variable: undefined }, /esquema canónico/],
    [{ ...ok, valor: '412' }, /número finito/], [{ ...ok, valor: null }, /número finito/], [{ ...ok, valor: true }, /número finito/],
    [{ base: 'B01', variable: 'campana_calentamiento', valor: 1 }, /true o false/],
    [{ ...ok, t: 'ayer' }, /t inválida/], [{ ...ok, t: -5 }, /t inválida/], [{ ...ok, t: 1.5 }, /t inválida/],
    [{ ...ok, t: Date.parse('2020-01-01T00:00:00Z') }, /ventana/], [{ ...ok, t: a.m.reloj.ahora() + 3600e3 }, /ventana/],
    [{ ...ok, calidad: 'excelente' }, /calidad inválida/], [{ ...ok, extra: 1 }, /campo desconocido: extra/],
    ['texto', /objeto JSON/], [[[ok]], /objeto JSON/],
  ];
  try {
    for (const [cuerpo, patron] of malos) {
      const crudo = JSON.stringify(cuerpo) ?? 'null';
      const r = await a.post(crudo, { crudo: true });
      const j = await r.json();
      assert.equal(r.status, 400, crudo);
      assert.match(j.error, patron, crudo);
    }
    // todo o nada: el segundo dato es inválido, el primero no se ingiere y se informa el índice
    const r = await a.post([ok, { ...ok, valor: 'x' }]);
    assert.equal(r.status, 400); assert.equal((await r.json()).indice, 1);
    assert.equal(a.m.gateway.valores.get('B01')?.T_carga, undefined);
    // 1e999 se lee como Infinity
    const inf = await a.post('{"base":"B01","variable":"T_carga","valor":1e999}', { crudo: true });
    assert.equal(inf.status, 400); assert.match((await inf.json()).error, /número finito/);
    // JSON inválido, vacío y demasiado largo
    assert.equal((await a.post('{no', { crudo: true })).status, 400);
    assert.equal((await a.post([])).status, 400);
    assert.equal((await a.post(Array.from({ length: 101 }, () => ok))).status, 400);
    assert.equal((await a.post(Array.from({ length: 100 }, () => ok))).status, 202);
  } finally { await a.cerrar(); }
});

test('ingesta: valores fuera de rango se marcan bad con alarma; el normalizador es el mismo de los conectores', async () => {
  const a = await arrancar();
  const alarmas = [];
  a.m.gateway.suscribir((x) => { if (x.tipo === 'alarma') alarmas.push(x); });
  try {
    assert.equal((await a.post({ base: 'B01', variable: 'T_carga', valor: 5000 })).status, 202);
    assert.equal(a.m.gateway.valores.get('B01').T_carga.q, 'bad');
    assert.deepEqual(alarmas.map((x) => [x.base, x.codigo, x.variable, x.activa]), [['B01', 'SENSOR_FUERA_RANGO', 'T_carga', true]]);
  } finally { await a.cerrar(); }
});

test('ingesta: si el nodo deja de enviar, la variable cae por la regla de datos viejos', async () => {
  const a = await arrancar();
  const alarmas = [];
  a.m.gateway.suscribir((x) => { if (x.tipo === 'alarma') alarmas.push(x); });
  try {
    for (let i = 0; i < 4; i++) { await a.post({ base: 'B01', variable: 'T_carga', valor: 400 + i }); avanzar(a.m, 5000, 1000); }
    assert.equal(a.m.gateway.valores.get('B01').T_carga.q, 'good');
    avanzar(a.m, 9000, 1000);           // el último cambio fue hace 14 s (< 3 x 5 s): todavía no
    assert.equal(a.m.gateway.valores.get('B01').T_carga.q, 'good');
    avanzar(a.m, 3000, 1000);           // 17 s sin cambio
    assert.equal(a.m.gateway.valores.get('B01').T_carga.q, 'uncertain');
    assert.deepEqual(alarmas.filter((x) => x.activa).map((x) => [x.codigo, x.variable]), [['SENSOR_CONGELADO', 'T_carga']]);
  } finally { await a.cerrar(); }
});

test('ingesta: solo POST (405 con Allow: POST), Content-Type JSON (415) y límite de tamaño (413)', async () => {
  const a = await arrancar();
  try {
    for (const metodo of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const r = await a.post({}, { metodo });
      assert.equal(r.status, 405, metodo); assert.equal(r.headers.get('allow'), 'POST');
      assert.match((await r.json()).error, /POST/);
    }
    const t = await fetch(`${a.url}/ingesta`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"base":"B01"}' });
    assert.equal(t.status, 415); assert.match((await t.json()).error, /application\/json/);
    const sin = await fetch(`${a.url}/ingesta`, { method: 'POST', body: '{}' });   // fetch pone text/plain
    assert.equal(sin.status, 415);
    const ct = await a.post({ base: 'B01', variable: 'T_carga', valor: 1 }, { headers: { 'content-type': 'application/json; charset=utf-8' } });
    assert.equal(ct.status, 202);

    const grande = JSON.stringify([{ base: 'B01', variable: 'T_carga', valor: 1, relleno: 'x'.repeat(LIMITE_CUERPO) }]);
    const g = await a.post(grande, { crudo: true });
    assert.equal(g.status, 413); assert.match((await g.json()).error, /demasiado grande/);
    const enorme = await a.post('x'.repeat(LIMITE_CUERPO * 20), { crudo: true });
    assert.equal(enorme.status, 413);
    // sigue vivo
    assert.equal((await a.post({ base: 'B01', variable: 'T_carga', valor: 2 })).status, 202);
  } finally { await a.cerrar(); }
});

test('ingesta: token opcional por GATEWAY_INGESTA_TOKEN (Bearer): 401 sin él o con uno incorrecto, 202 con el correcto', async () => {
  const token = 'token-de-prueba-no-real';
  const a = await arrancar({ token });
  const dato = { base: 'B01', variable: 'T_carga', valor: 400 };
  try {
    const sin = await a.post(dato);
    assert.equal(sin.status, 401); assert.equal(sin.headers.get('www-authenticate'), 'Bearer');
    assert.match((await sin.json()).error, /no autorizado/);
    assert.equal((await a.post(dato, { headers: { authorization: 'Bearer otro-token' } })).status, 401);
    assert.equal((await a.post(dato, { headers: { authorization: token } })).status, 401, 'sin esquema Bearer');
    assert.equal((await a.post(dato, { headers: { authorization: `Basic ${token}` } })).status, 401);
    assert.equal(a.m.gateway.valores.get('B01')?.T_carga, undefined);
    assert.equal((await a.post(dato, { headers: { authorization: `Bearer ${token}` } })).status, 202);
    // el historial sigue siendo de lectura abierta
    assert.equal((await fetch(`${a.url}/historial?base=B01`)).status, 200);
  } finally { await a.cerrar(); }
});

test('ingesta: el token por omisión sale de la variable de entorno y sin ella queda abierta', async () => {
  const antes = process.env.GATEWAY_INGESTA_TOKEN;
  process.env.GATEWAY_INGESTA_TOKEN = 'otro-token-de-prueba';
  const a = await arrancar({ token: undefined });   // `undefined` -> toma el valor por omisión (entorno)
  try {
    assert.equal((await a.post({ base: 'B01', variable: 'T_carga', valor: 1 })).status, 401);
  } finally { await a.cerrar(); if (antes === undefined) delete process.env.GATEWAY_INGESTA_TOKEN; else process.env.GATEWAY_INGESTA_TOKEN = antes; }
  const b = await arrancar({ token: undefined });
  try { assert.equal((await b.post({ base: 'B01', variable: 'T_carga', valor: 1 })).status, 202); } finally { await b.cerrar(); }
});

test('validarLectura: sello por defecto, calidad por defecto good y sin tocar nada fuera del contrato', () => {
  const r = validarLectura({ base: 'B07', variable: 'vent_rpm', valor: 1480 }, { conoceBase: () => true, ahora: 1000 });
  assert.deepEqual(r.lectura, { base: 'B07', variable: 'vent_rpm', valor: 1480, calidad: 'good', t: 1000 });
});
