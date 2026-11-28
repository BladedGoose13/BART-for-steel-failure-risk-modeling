import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import opcua from 'node-opcua';
import WebSocket from 'ws';
import { ConectorOpcUa, calidadOpcUa } from '../src/conectores/opcua.js';
import { crearConector } from '../src/conectores/index.js';
import { Gateway } from '../src/gateway.js';
import { crearServidor } from '../src/servidor.js';
import { puertoLibre, esperar, configTagsPrueba, mapeoPrueba, colectar } from '../util/real.js';

const { OPCUAServer, Variant, DataType, StatusCodes, DataValue } = opcua;

// ---- servidor OPC UA de prueba (puerto efímero), con registro de las peticiones recibidas ---------------------
async function servidor(puerto) {
  const srv = new OPCUAServer({ port: puerto, resourcePath: '/UA/Prueba', buildInfo: { productName: 'prueba' } });
  const peticiones = [];
  srv.on('request', (req) => peticiones.push(req.constructor.name));
  await srv.initialize();
  const as = srv.engine.addressSpace;
  const nsx = as.registerNamespace('urn:ejemplo:recocido'), idx = nsx.index;
  const obj = nsx.addObject({ organizedBy: as.rootFolder.objects, browseName: 'Recocido' });
  const vars = {};
  const crear = (nombre, tipo, inicial) => {
    vars[nombre] = nsx.addVariable({ componentOf: obj, nodeId: `s=Recocido.${nombre}`, browseName: nombre, dataType: tipo, value: new Variant({ dataType: DataType.Double, value: inicial }) });
  };
  for (const [n, v] of Object.entries({ 'B07.PV': 650, 'B07.PV_F': 1202, 'B07.Vent': 1480, 'B07.H2': 99.5, 'B08.PV': 300 })) crear(n, 'Double', v);
  const poner = (n, valor, { estado = StatusCodes.Good, t = new Date() } = {}) =>
    vars[n].setValueFromSource(new Variant({ dataType: DataType.Double, value: valor }), estado, t);
  await srv.start();
  return { srv, idx, poner, peticiones, endpoint: srv.getEndpointUrl() };
}

const cfg = (endpoint, idx) => {
  const t = JSON.parse(JSON.stringify(configTagsPrueba()).replaceAll('ns=2;', `ns=${idx};`));
  return { configTags: t, opcua: { endpoint, intervaloMuestreoMs: 1000 }, esperaInicialMs: 100, esperaMaxMs: 400, jitter: 0 };
};

test('calidadOpcUa: Good/Uncertain/Bad', () => {
  assert.equal(calidadOpcUa(StatusCodes.Good), 'good');
  assert.equal(calidadOpcUa(StatusCodes.UncertainLastUsableValue), 'uncertain');
  assert.equal(calidadOpcUa(StatusCodes.BadSensorFailure), 'bad');
  assert.equal(calidadOpcUa(StatusCodes.BadNodeIdUnknown), 'bad');
});

test('crearConector("opcua") usa el mapeo por omisión de config/tags.ejemplo.json', () => {
  const c = crearConector({ fuente: 'opcua' });
  assert.ok(c instanceof ConectorOpcUa);
  assert.equal(c.ejemplo, true);
  assert.equal(c.muestreoMs, 2000);
  assert.ok(c.mapeo.tags('opcua').length >= 7);
  assert.deepEqual(c.bases().map((b) => b.base), ['B07']);
});

test('OPC UA: mapeo, °F->°C, calidad, sello de origen, sin escrituras, reconexión', { timeout: 60000 }, async () => {
  const puerto = await puertoLibre();
  let s = await servidor(puerto);
  const c = new ConectorOpcUa(cfg(s.endpoint, s.idx));
  const lecturas = colectar(c);
  try {
    await c.conectar();
    await esperar(() => c.conectado, 15000, 'conexión OPC UA');
    await esperar(() => lecturas.length >= 5, 10000, 'lecturas iniciales');

    // mapeo + °F -> °C (1202 °F = 650 °C), y destino canónico
    const sp = lecturas.find((l) => l.variable === 'T_gas_sp');
    assert.equal(sp.base, 'B07'); assert.ok(Math.abs(sp.valor - 650) < 1e-9); assert.equal(sp.calidad, 'good');
    assert.equal(lecturas.find((l) => l.variable === 'T_gas_pv' && l.base === 'B07').valor, 650);
    assert.equal(lecturas.find((l) => l.base === 'B08').variable, 'T_gas_pv');
    assert.equal(lecturas.find((l) => l.variable === 'vent_rpm').valor, 1480);

    // sello de origen + calidad Uncertain
    const tOrigen = new Date('2026-11-28T08:59:58.250Z');
    s.poner('B07.PV', 661.5, { estado: StatusCodes.UncertainLastUsableValue, t: tOrigen });
    const u = await esperar(() => lecturas.find((l) => l.valor === 661.5), 8000, 'cambio de valor');
    assert.equal(u.t, tOrigen.getTime()); assert.equal(u.calidad, 'uncertain');

    // Bad
    s.poner('B07.Vent', 0, { estado: StatusCodes.BadSensorFailure });
    const m = await esperar(() => lecturas.find((l) => l.variable === 'vent_rpm' && l.calidad === 'bad' && l.valor === 0), 8000, 'calidad bad');
    assert.ok(m);

    // Reconexión tras caída del servidor (mismo puerto)
    const n0 = lecturas.length;
    await s.srv.shutdown(0);
    await esperar(() => !c.conectado, 15000, 'detectar caída');
    assert.ok(lecturas.slice(n0).some((l) => l.calidad === 'bad'), 'al caer, las variables quedan en bad');
    s = await servidor(puerto);
    s.poner('B07.PV', 700);
    await esperar(() => c.conectado, 30000, 'reconexión');
    await esperar(() => lecturas.some((l) => l.valor === 700 && l.calidad === 'good'), 10000, 'dato tras reconectar');

    // SOLO LECTURA: ninguna petición de escritura / llamada / modificación llegó al servidor
    const prohibidas = s.peticiones.filter((n) => /^(Write|Call|AddNodes|DeleteNodes|AddReferences|DeleteReferences|HistoryUpdate)Request$/.test(n));
    assert.deepEqual(prohibidas, []);
    assert.ok(s.peticiones.includes('CreateMonitoredItemsRequest'));
    // una sola suscripción por conexión, con un grupo de ítems por base
    assert.equal(s.peticiones.filter((n) => n === 'CreateSubscriptionRequest').length, 1);
    assert.equal(c.grupos.length, 2);
  } finally {
    await c.desconectar();
    await s.srv.shutdown(0);
  }
});

test('OPC UA arranca con el servidor caído y conecta cuando aparece (espera exponencial)', { timeout: 60000 }, async () => {
  const puerto = await puertoLibre();
  const c = new ConectorOpcUa(cfg(`opc.tcp://127.0.0.1:${puerto}/UA/Prueba`, 2));
  const lecturas = colectar(c);
  let s;
  try {
    await c.conectar();                       // no lanza aunque el servidor no exista
    await esperar(() => c.ultimoError, 10000, 'error de conexión');
    s = await servidor(puerto);
    await esperar(() => c.conectado, 30000, 'conexión tardía');
    await esperar(() => lecturas.length > 0, 10000, 'lecturas');
  } finally {
    await c.desconectar();
    if (s) await s.srv.shutdown(0);
  }
});

test('integración: OPC UA -> gateway -> WebSocket -> mensaje "muestras" del contrato', { timeout: 60000 }, async () => {
  const puerto = await puertoLibre();
  const s = await servidor(puerto);
  const c = new ConectorOpcUa(cfg(s.endpoint, s.idx));
  const reloj = { ahora: () => Date.now() };
  const gw = new Gateway({ conector: c, reloj, muestrasMs: 200 });
  const web = crearServidor({ gateway: gw, port: 0, host: '127.0.0.1' });
  let ws;
  try {
    await gw.iniciar({ intervaloMs: 100 });
    const p = await web.escuchar();
    await esperar(() => c.conectado, 15000, 'conexión');
    ws = new WebSocket(`ws://127.0.0.1:${p}`);
    const recibidos = [];
    ws.on('message', (d) => recibidos.push(JSON.parse(d.toString())));
    await new Promise((ok) => ws.once('open', ok));
    s.poner('B07.PV', 655.5);
    const m = await esperar(() => recibidos.find((x) => x.tipo === 'muestras' && x.base === 'B07' && x.valores.T_gas_pv?.v === 655.5), 10000, 'muestras');
    assert.match(m.t, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    assert.deepEqual(Object.keys(m.valores.T_gas_pv).sort(), ['q', 'v']);
    assert.equal(m.valores.T_gas_pv.q, 'good');
    const sp = gw.estadoInicial().bases.find((b) => b.base === 'B07').valores.T_gas_sp;
    assert.ok(Math.abs(sp.v - 650) < 1e-9);                           // °F -> °C
    assert.equal(recibidos[0].tipo, 'estado_inicial');
    assert.deepEqual(recibidos[0].bases.map((b) => b.base).sort(), ['B07', 'B08']);
  } finally {
    ws?.terminate();
    await web.cerrar(); await gw.detener();
    await s.srv.shutdown(0);
  }
});
