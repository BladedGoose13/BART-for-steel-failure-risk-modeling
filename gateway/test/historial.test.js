import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { montar } from '../util/ayuda.js';
import { crearServidor } from '../src/servidor.js';
import { crearRutaHistorial, leerFecha, LIMITE_MAXIMO } from '../src/historial.js';

const T0 = Date.parse('2026-11-28T06:00:00Z');

// Petición HTTP sin dependencias (permite fijar Origin y método arbitrario).
function pedir(puerto, { metodo = 'GET', ruta = '/', headers = {} } = {}) {
  return new Promise((ok, mal) => {
    const req = request({ host: '127.0.0.1', port: puerto, method: metodo, path: ruta, headers }, (res) => {
      let cuerpo = '';
      res.on('data', (d) => { cuerpo += d; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(cuerpo); } catch { /* no es JSON */ }
        ok({ status: res.statusCode, headers: res.headers, cuerpo, json });
      });
    });
    req.on('error', mal);
    req.end();
  });
}

// Gateway con historial de prueba: B07 con T_gas_pv (10 puntos, cada 1 s) y T_gas_sp (2 puntos).
async function montarConHistorial({ cors } = {}) {
  const m = montar({ nBases: 1 });
  for (let i = 0; i < 10; i++) m.gateway.almacen.guardar({ base: 'B07', variable: 'T_gas_pv', t: T0 + i * 1000, valor: 600 + i, calidad: 'good' });
  m.gateway.almacen.guardar({ base: 'B07', variable: 'T_gas_sp', t: T0, valor: 680, calidad: 'good' });
  m.gateway.almacen.guardar({ base: 'B07', variable: 'T_gas_sp', t: T0 + 5000, valor: 681, calidad: 'uncertain' });
  const srv = crearServidor({ gateway: m.gateway, rutas: [crearRutaHistorial({ cors })], port: 0, host: '127.0.0.1' });
  const puerto = await srv.escuchar();
  return { m, srv, puerto };
}

test('historial: fechas ISO y ms, filtro por variable, forma de la respuesta y orden cronológico', async () => {
  const { m, srv, puerto } = await montarConHistorial();
  try {
    const iso = new Date(T0 + 2000).toISOString(), hasta = new Date(T0 + 4000).toISOString();
    const r = await pedir(puerto, { ruta: `/historial?base=B07&desde=${iso}&hasta=${hasta}&variable=T_gas_pv` });
    assert.equal(r.status, 200);
    assert.equal(r.json.base, 'B07');
    assert.equal(r.json.variable, 'T_gas_pv');
    assert.deepEqual(r.json.puntos, [
      { t: new Date(T0 + 2000).toISOString(), variable: 'T_gas_pv', v: 602, q: 'good' },
      { t: new Date(T0 + 3000).toISOString(), variable: 'T_gas_pv', v: 603, q: 'good' },
      { t: new Date(T0 + 4000).toISOString(), variable: 'T_gas_pv', v: 604, q: 'good' },
    ]);

    // ms epoch, y sin variable: aparecen ambas series y no se incluye la clave "variable" en la raíz
    const todo = await pedir(puerto, { ruta: `/historial?base=B07&desde=${T0}&hasta=${T0 + 1000}` });
    assert.equal(todo.status, 200);
    assert.equal('variable' in todo.json, false);
    assert.equal(todo.json.puntos.length, 3);
    const ts = todo.json.puntos.map((p) => p.t);
    assert.deepEqual(ts, [...ts].sort(), 'orden cronológico');
    assert.ok(todo.json.puntos.some((p) => p.variable === 'T_gas_sp' && p.q === 'good'));
  } finally { await srv.cerrar(); }
});

test('historial: limite devuelve los puntos más recientes en orden cronológico y tiene tope', async () => {
  const { srv, puerto } = await montarConHistorial();
  try {
    const r = await pedir(puerto, { ruta: '/historial?base=B07&variable=T_gas_pv&limite=3' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.puntos.map((p) => p.v), [607, 608, 609]);
    const grande = await pedir(puerto, { ruta: `/historial?base=B07&limite=${LIMITE_MAXIMO * 10}` });
    assert.equal(grande.status, 200, 'un limite excesivo se acota, no es error');
    const sinDatos = await pedir(puerto, { ruta: '/historial?base=B99' });
    assert.deepEqual(sinDatos.json, { base: 'B99', puntos: [] });
  } finally { await srv.cerrar(); }
});

test('historial: 400 con falta de base, base o fechas inválidas, rango invertido y limite malo', async () => {
  const { srv, puerto } = await montarConHistorial();
  const casos = [
    '/historial',
    '/historial?base=',
    '/historial?base=B07%20X',
    '/historial?base=B07&desde=ayer',
    '/historial?base=B07&hasta=2026-13-45',
    '/historial?base=B07&desde=2026-11-28T09:00:00Z&hasta=2026-11-28T08:00:00Z',
    '/historial?base=B07&limite=0',
    '/historial?base=B07&limite=abc',
    '/historial?base=B07&variable=T%3Bdrop',
  ];
  try {
    for (const ruta of casos) {
      const r = await pedir(puerto, { ruta });
      assert.equal(r.status, 400, ruta);
      assert.equal(typeof r.json.error, 'string', ruta);
    }
  } finally { await srv.cerrar(); }
});

test('historial: solo GET (405 en otros métodos) y no escribe nada', async () => {
  const { m, srv, puerto } = await montarConHistorial();
  try {
    const antes = m.gateway.almacen.consultar({ base: 'B07' }).length;
    for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
      const r = await pedir(puerto, { metodo, ruta: '/historial?base=B07' });
      assert.equal(r.status, 405, metodo);
      assert.equal(r.headers.allow, 'GET');
    }
    assert.equal(m.gateway.almacen.consultar({ base: 'B07' }).length, antes);
  } finally { await srv.cerrar(); }
});

test('historial: sin GATEWAY_CORS_ORIGEN no hay cabeceras CORS ni preflight', async () => {
  const { srv, puerto } = await montarConHistorial();
  try {
    const r = await pedir(puerto, { ruta: '/historial?base=B07&limite=1', headers: { origin: 'http://localhost:8765' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers['access-control-allow-origin'], undefined);
    assert.equal(r.headers.vary, undefined);
    const pre = await pedir(puerto, { metodo: 'OPTIONS', ruta: '/historial?base=B07', headers: { origin: 'http://localhost:8765' } });
    assert.equal(pre.status, 405);
  } finally { await srv.cerrar(); }
});

test('historial: con CORS configurado solo se refleja un origen de la lista', async () => {
  const { srv, puerto } = await montarConHistorial({ cors: 'http://localhost:8765, https://planta.ejemplo.org' });
  try {
    const ok = await pedir(puerto, { ruta: '/historial?base=B07&limite=1', headers: { origin: 'https://planta.ejemplo.org' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['access-control-allow-origin'], 'https://planta.ejemplo.org');
    assert.match(ok.headers.vary, /Origin/);

    const ajeno = await pedir(puerto, { ruta: '/historial?base=B07&limite=1', headers: { origin: 'https://otro.ejemplo' } });
    assert.equal(ajeno.status, 200, 'la respuesta sigue, el navegador la bloquea');
    assert.equal(ajeno.headers['access-control-allow-origin'], undefined);

    const pre = await pedir(puerto, { metodo: 'OPTIONS', ruta: '/historial?base=B07', headers: { origin: 'http://localhost:8765' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers['access-control-allow-origin'], 'http://localhost:8765');
    assert.equal(pre.headers['access-control-allow-methods'], 'GET');
  } finally { await srv.cerrar(); }
});

test('historial: las demás rutas del servidor siguen funcionando', async () => {
  const { srv, puerto } = await montarConHistorial();
  try {
    assert.equal((await pedir(puerto, { ruta: '/salud' })).json.ok, true);
    assert.equal((await pedir(puerto, { ruta: '/no-existe' })).status, 404);
  } finally { await srv.cerrar(); }
});

test('leerFecha: acepta ms, ISO con y sin zona, y rechaza lo demás', () => {
  assert.equal(leerFecha(null), undefined);
  assert.equal(leerFecha('1700000000000'), 1700000000000);
  assert.equal(leerFecha('2026-11-28T06:00:00Z'), T0);
  assert.equal(leerFecha('2026-11-28T00:00'), Date.parse('2026-11-28T00:00'));
  assert.equal(leerFecha('2026-11-28'), Date.parse('2026-11-28'));
  assert.equal(leerFecha('28/11/2026'), null);
});
