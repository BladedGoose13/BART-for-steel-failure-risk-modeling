import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { ConectorPi, calidadPi } from '../src/conectores/piwebapi.js';
import { crearConector } from '../src/conectores/index.js';
import { Gateway } from '../src/gateway.js';
import { crearServidor } from '../src/servidor.js';
import { puertoLibre, esperar, configTagsPrueba, colectar } from '../util/real.js';

// ---- servidor PI Web API falso: HTTP (GET de resolución) + WebSocket de channels -------------------------------
async function piFalso(puerto = 0, { rutas = {} } = {}) {
  const peticiones = [], mensajesDeClientes = [], sockets = new Set(), conexiones = [];
  const http = createServer((req, res) => {
    peticiones.push({ metodo: req.method, url: req.url, auth: req.headers.authorization });
    const u = new URL(req.url, 'http://x');
    const clave = `${u.pathname.split('/').pop()}|${u.searchParams.get('path')}`;
    if (req.method === 'GET' && rutas[clave]) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ WebId: rutas[clave] })); }
    else { res.writeHead(404); res.end('{}'); }
  });
  const wss = new WebSocketServer({ server: http });
  wss.on('connection', (ws, req) => {
    sockets.add(ws); ws.on('close', () => sockets.delete(ws));
    conexiones.push({ url: req.url, auth: req.headers.authorization });
    ws.on('message', (d) => mensajesDeClientes.push(d.toString()));
  });
  await new Promise((ok) => http.listen(puerto, '127.0.0.1', ok));
  const p = http.address().port;
  return {
    puerto: p, url: `http://127.0.0.1:${p}/piwebapi`, peticiones, mensajesDeClientes, conexiones, sockets,
    enviar: (obj) => { for (const s of sockets) s.send(JSON.stringify(obj)); },
    tirarSockets: () => { for (const s of sockets) s.terminate(); },
    cerrar: async () => { for (const s of sockets) s.terminate(); await new Promise((ok) => wss.close(ok)); await new Promise((ok) => { http.closeAllConnections(); http.close(ok); }); },
  };
}

const ev = (webId, valor, ts, extra = {}) => ({ WebId: webId, Name: webId, Items: [{ Timestamp: ts, Value: valor, UnitsAbbreviation: '', Good: true, Questionable: false, Substituted: false, ...extra }] });
const cfg = (url, extra = {}) => ({ configTags: configTagsPrueba(), piwebapi: { url }, esperaInicialMs: 100, esperaMaxMs: 400, jitter: 0, ...extra });

async function conAuth(vars, fn) {
  const previo = {};
  for (const k of Object.keys(vars)) { previo[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (previo[k] === undefined) delete process.env[k]; else process.env[k] = previo[k]; } }
}

test('calidadPi', () => {
  assert.equal(calidadPi({ Good: true }), 'good');
  assert.equal(calidadPi({ Good: false }), 'bad');
  assert.equal(calidadPi({ Good: true, Questionable: true }), 'uncertain');
  assert.equal(calidadPi({ Good: true, Substituted: true }), 'uncertain');
});

test('crearConector("piwebapi") con el archivo de tags de ejemplo', () => {
  const c = crearConector({ fuente: 'piwebapi' });
  assert.ok(c instanceof ConectorPi);
  assert.equal(c.modo, 'streamsets');
  assert.ok(c.mapeo.tags('piwebapi').length >= 7);
});

test('PI Web API: webIds del mapeo, auth, °F->°C, calidad, sello de origen, reconexión, sin escritura', { timeout: 30000 }, async () => {
  const pi = await piFalso();
  let c;
  try {
    await conAuth({ GATEWAY_PI_USUARIO: 'svc-prueba', GATEWAY_PI_CLAVE: 'secreto-de-prueba' }, async () => { c = new ConectorPi(cfg(pi.url)); });
    const lecturas = colectar(c);
    await c.conectar();
    await esperar(() => c.conectado && pi.sockets.size === 1, 5000, 'channel abierto');

    // un solo socket de streamsets con los 5 webIds del mapeo y autenticación Basic
    const con = pi.conexiones[0];
    assert.match(con.url, /^\/piwebapi\/streamsets\/channel\?/);
    const ids = new URL(con.url, 'http://x').searchParams.getAll('webId').sort();
    assert.deepEqual(ids, ['WEBID-B08-PV', 'WEBID-H2', 'WEBID-PV', 'WEBID-PV-F', 'WEBID-VENT']);
    assert.equal(con.auth, `Basic ${Buffer.from('svc-prueba:secreto-de-prueba').toString('base64')}`);

    const t1 = '2026-11-28T09:00:02.500Z';
    pi.enviar({ Links: {}, Items: [
      ev('WEBID-PV', 651.25, t1), ev('WEBID-PV-F', 1229, t1), ev('WEBID-VENT', 1480, t1, { Questionable: true }),
      ev('WEBID-H2', '99.2', t1), ev('WEBID-B08-PV', 300, t1),
    ] });
    await esperar(() => lecturas.length >= 5, 3000, 'lecturas');
    const pv = lecturas.find((l) => l.base === 'B07' && l.variable === 'T_gas_pv');
    assert.deepEqual([pv.valor, pv.calidad, pv.t], [651.25, 'good', Date.parse(t1)]);
    assert.ok(Math.abs(lecturas.find((l) => l.variable === 'T_gas_sp').valor - 665) < 1e-9);
    assert.equal(lecturas.find((l) => l.variable === 'vent_rpm').calidad, 'uncertain');
    assert.equal(lecturas.find((l) => l.variable === 'H2_pct').valor, 99.2);
    assert.equal(lecturas.find((l) => l.base === 'B08').variable, 'T_gas_pv');

    // Good = false y valor de error (objeto de estado del sistema) -> bad
    pi.enviar({ Items: [{ WebId: 'WEBID-VENT', Items: [{ Timestamp: t1, Value: { Name: 'I/O Timeout', Value: 246, IsSystem: true }, Good: false }] }] });
    await esperar(() => lecturas.find((l) => l.variable === 'vent_rpm' && l.calidad === 'bad'), 3000, 'bad');
    // webId desconocido se ignora
    pi.enviar({ Items: [ev('WEBID-NO-EXISTE', 1, t1)] });

    // Reconexión: el servidor corta el channel y el conector lo reabre
    const n0 = lecturas.length;
    pi.tirarSockets();
    await esperar(() => !c.conectado, 3000, 'detectar caída');
    assert.ok(lecturas.slice(n0).every((l) => l.calidad === 'bad') && lecturas.length > n0);
    await esperar(() => c.conectado && pi.sockets.size === 1, 10000, 'reconexión');
    pi.enviar({ Items: [ev('WEBID-PV', 700, '2026-11-28T09:05:00.000Z')] });
    await esperar(() => lecturas.find((l) => l.valor === 700 && l.calidad === 'good'), 3000, 'dato tras reconectar');

    // SOLO LECTURA: ni un mensaje del cliente por el socket, y solo GET por HTTP (aquí ninguno: webIds directos)
    assert.deepEqual(pi.mensajesDeClientes, []);
    assert.ok(pi.peticiones.every((p) => p.metodo === 'GET'));
  } finally {
    await c?.desconectar();
    await pi.cerrar();
  }
});

test('PI Web API: resuelve rutas de PI a webId con GET, token Bearer, modo stream (un socket por tag)', { timeout: 30000 }, async () => {
  const pi = await piFalso(0, { rutas: { 'points|\\\\SRV\\PV': 'ID-A', 'attributes|\\\\SRV\\PV': 'ID-A' } });
  const tags = configTagsPrueba();
  tags.bases = { B07: { horno: 'h2', variables: { T_gas_pv: { piwebapi: '\\\\SRV\\PV', unidad: '°C' }, vent_rpm: { piwebapi: 'ID-B', unidad: 'rpm' } } } };
  let c;
  try {
    await conAuth({ GATEWAY_PI_TOKEN: 'token-de-prueba', GATEWAY_PI_ESQUEMA: 'Bearer' }, async () => {
      c = new ConectorPi({ configTags: tags, piwebapi: { url: pi.url, modo: 'stream' }, esperaInicialMs: 100, jitter: 0 });
    });
    const lecturas = colectar(c);
    await c.conectar();
    await esperar(() => c.conectado && pi.sockets.size === 2, 5000, 'dos channels');
    assert.deepEqual(pi.conexiones.map((x) => x.url).sort(), ['/piwebapi/streams/ID-A/channel', '/piwebapi/streams/ID-B/channel']);
    assert.ok(pi.conexiones.every((x) => x.auth === 'Bearer token-de-prueba'));
    assert.ok(pi.peticiones.length >= 1 && pi.peticiones.every((p) => p.metodo === 'GET' && p.auth === 'Bearer token-de-prueba'));
    // formato de un channel por stream: { Items|Events: [eventos] }
    for (const s of pi.sockets) s.send(JSON.stringify({ Links: {}, Items: [{ Timestamp: '2026-11-28T09:00:00Z', Value: 640, Good: true }] }));
    await esperar(() => lecturas.length === 2, 3000);
    assert.deepEqual(lecturas.map((l) => l.variable).sort(), ['T_gas_pv', 'vent_rpm']);
    assert.deepEqual(pi.mensajesDeClientes, []);
  } finally {
    await c?.desconectar();
    await pi.cerrar();
  }
});

test('PI Web API arranca con el servidor caído y conecta cuando aparece', { timeout: 30000 }, async () => {
  const puerto = await puertoLibre();
  const c = new ConectorPi(cfg(`http://127.0.0.1:${puerto}/piwebapi`));
  let pi;
  try {
    await c.conectar();
    await esperar(() => c.ultimoError, 10000, 'error de conexión');
    pi = await piFalso(puerto);
    await esperar(() => c.conectado, 10000, 'conexión tardía');
  } finally {
    await c.desconectar();
    await pi?.cerrar();
  }
});

test('integración: PI Web API -> gateway -> WebSocket -> mensaje "muestras" del contrato', { timeout: 30000 }, async () => {
  const pi = await piFalso();
  const c = new ConectorPi(cfg(pi.url));
  const gw = new Gateway({ conector: c, reloj: { ahora: () => Date.now() }, muestrasMs: 200 });
  const web = crearServidor({ gateway: gw, port: 0, host: '127.0.0.1' });
  let ws;
  try {
    await gw.iniciar({ intervaloMs: 100 });
    const p = await web.escuchar();
    await esperar(() => c.conectado && pi.sockets.size === 1, 5000, 'conexión');
    ws = new WebSocket(`ws://127.0.0.1:${p}`);
    const recibidos = [];
    ws.on('message', (d) => recibidos.push(JSON.parse(d.toString())));
    await new Promise((ok) => ws.once('open', ok));
    pi.enviar({ Items: [ev('WEBID-PV', 688.5, new Date().toISOString()), ev('WEBID-PV-F', 1250, new Date().toISOString())] });
    const msg = await esperar(() => recibidos.find((x) => x.tipo === 'muestras' && x.base === 'B07' && x.valores.T_gas_pv?.v === 688.5), 8000, 'muestras');
    assert.deepEqual(msg.valores.T_gas_pv, { v: 688.5, q: 'good' });
    assert.ok(Math.abs(msg.valores.T_gas_sp.v - 676.6666666666666) < 1e-6);
    assert.equal(recibidos[0].tipo, 'estado_inicial');
    assert.deepEqual(pi.mensajesDeClientes, []);
  } finally {
    ws?.terminate();
    await web.cerrar(); await gw.detener(); await pi.cerrar();
  }
});
