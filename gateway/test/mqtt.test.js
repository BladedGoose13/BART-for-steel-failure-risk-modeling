import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { Aedes } from 'aedes';
import sparkplug from 'sparkplug-payload';
import WebSocket from 'ws';
import { ConectorMqtt } from '../src/conectores/mqtt.js';
import { crearConector } from '../src/conectores/index.js';
import { Gateway } from '../src/gateway.js';
import { crearServidor } from '../src/servidor.js';
import { puertoLibre, esperar, configTagsPrueba, colectar } from '../util/real.js';

const spB = sparkplug.get('spBv1.0');

// ---- broker MQTT en proceso (aedes) ---------------------------------------------------------------------------
async function broker(puerto) {
  const aedes = await Aedes.createBroker();
  const server = net.createServer(aedes.handle);
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((ok) => server.listen(puerto, '127.0.0.1', ok));
  const suscripciones = [], publicacionesDeClientes = [];
  aedes.on('subscribe', (subs) => suscripciones.push(...subs.map((s) => s.topic)));
  aedes.on('publish', (p, cliente) => { if (cliente) publicacionesDeClientes.push(p.topic); });
  const publicar = (topic, payload) => new Promise((ok) => aedes.publish({ cmd: 'publish', topic, payload: Buffer.from(payload), qos: 0, retain: false, dup: false }, ok));
  return {
    aedes, suscripciones, publicacionesDeClientes, url: `mqtt://127.0.0.1:${puerto}`, publicar,
    cerrar: async () => { for (const s of sockets) s.destroy(); await new Promise((ok) => server.close(ok)); await new Promise((ok) => aedes.close(ok)); },
  };
}

const T = 'spBv1.0/Recocido';
const payload = (metrics, timestamp = Date.now()) => spB.encodePayload({ timestamp, metrics, seq: 0 });
const m = (name, value, timestamp, extra = {}) => ({ name, value, type: 'Double', timestamp, ...extra });

const cfg = (url, extra = {}) => ({
  configTags: configTagsPrueba(), mqtt: { url, grupo: 'Recocido', nodo: 'Nave1' },
  esperaInicialMs: 100, esperaMaxMs: 400, jitter: 0, ...extra,
});

test('crearConector("mqtt") lee grupo/nodo del archivo de tags de ejemplo', () => {
  const c = crearConector({ fuente: 'mqtt' });
  assert.ok(c instanceof ConectorMqtt);
  assert.deepEqual(c.topicos.sort(), [
    'spBv1.0/Recocido/DBIRTH/Nave1/+', 'spBv1.0/Recocido/DDATA/Nave1/+', 'spBv1.0/Recocido/DDEATH/Nave1/+',
    'spBv1.0/Recocido/NBIRTH/Nave1', 'spBv1.0/Recocido/NDEATH/Nave1',
  ]);
});

test('MQTT Sparkplug B: mapeo, °F->°C, calidad, sello de origen, NBIRTH/NDEATH, reconexión, sin publish', { timeout: 30000 }, async () => {
  const puerto = await puertoLibre();
  let b = await broker(puerto);
  const c = new ConectorMqtt(cfg(b.url));
  const lecturas = colectar(c);
  try {
    await c.conectar();
    await esperar(() => c.conectado, 10000, 'conexión MQTT');

    // solo se suscribe a los tópicos permitidos
    assert.deepEqual([...b.suscripciones].sort(), [...c.topicos].sort());
    assert.ok(b.suscripciones.every((t) => /^spBv1\.0\/Recocido\/(DDATA|DBIRTH|DDEATH)\/Nave1\/\+$|^spBv1\.0\/Recocido\/(NBIRTH|NDEATH)\/Nave1$/.test(t)));

    // NBIRTH + DBIRTH con alias
    await b.publicar(`${T}/NBIRTH/Nave1`, payload([{ name: 'bdSeq', value: 1, type: 'Int64' }]));
    await esperar(() => c.vivo('Nave1'), 3000, 'NBIRTH');
    const t0 = Date.parse('2026-11-28T09:00:00.000Z');
    await b.publicar(`${T}/DBIRTH/Nave1/B07`, payload([
      m('TC/PV', 650, t0, { alias: 1 }), m('TC/PV_F', 1202, t0, { alias: 2 }), m('Vent/rpm', 1480, t0, { alias: 3 }),
    ], t0));
    await esperar(() => c.vivo('Nave1', 'B07'), 3000, 'DBIRTH');

    // DDATA solo con alias, con sello de origen propio
    const t1 = Date.parse('2026-11-28T09:00:02.500Z');
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([{ alias: 1, value: 661.5, type: 'Double', timestamp: t1 }, { alias: 2, value: 1229, type: 'Double', timestamp: t1 }]));
    const pv = await esperar(() => lecturas.find((l) => l.variable === 'T_gas_pv' && l.valor === 661.5), 3000, 'DDATA');
    assert.equal(pv.base, 'B07'); assert.equal(pv.t, t1); assert.equal(pv.calidad, 'good');
    const sp = lecturas.find((l) => l.variable === 'T_gas_sp' && l.t === t1);
    assert.ok(Math.abs(sp.valor - 665) < 1e-9, '1229 °F = 665 °C');
    assert.equal(lecturas.find((l) => l.variable === 'vent_rpm').valor, 1480);   // valor inicial del DBIRTH

    // métrica por nombre sin dispositivo en el mapeo ("B07/Atm/H2" se acepta tal cual) y métrica nula -> bad
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([m('Atm/H2', 99.4, t1), { name: 'Vent/rpm', type: 'Double', isNull: true, timestamp: t1 }]));
    await esperar(() => lecturas.find((l) => l.variable === 'H2_pct' && l.valor === 99.4), 3000, 'H2');
    await esperar(() => lecturas.find((l) => l.variable === 'vent_rpm' && l.calidad === 'bad'), 3000, 'nula -> bad');
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([m('Vent/rpm', 1481, t1)]));
    await esperar(() => lecturas.find((l) => l.valor === 1481), 3000);

    // métricas no mapeadas se ignoran (y se registran)
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([m('Otra/Cosa', 1, t1)]));
    await esperar(() => c.sinMapear.has('Otra/Cosa'), 3000);

    // DDEATH -> bad de las variables del dispositivo; NBIRTH/DBIRTH las recupera
    const n1 = lecturas.length;
    await b.publicar(`${T}/DDEATH/Nave1/B07`, payload([]));
    await esperar(() => !c.vivo('Nave1', 'B07'), 3000, 'DDEATH');
    const malas = lecturas.slice(n1);
    assert.ok(malas.length >= 4 && malas.every((l) => l.calidad === 'bad'));
    assert.ok(['T_gas_pv', 'T_gas_sp', 'vent_rpm', 'H2_pct'].every((v) => malas.some((l) => l.variable === v)));
    await b.publicar(`${T}/DBIRTH/Nave1/B07`, payload([m('TC/PV', 640, t1, { alias: 1 })]));
    await esperar(() => lecturas.find((l) => l.valor === 640 && l.calidad === 'good'), 3000);

    // NDEATH -> todo el nodo en bad
    const n2 = lecturas.length;
    await b.publicar(`${T}/NDEATH/Nave1`, payload([{ name: 'bdSeq', value: 1, type: 'Int64' }]));
    await esperar(() => !c.vivo('Nave1'), 3000, 'NDEATH');
    assert.ok(lecturas.slice(n2).length >= 4 && lecturas.slice(n2).every((l) => l.calidad === 'bad'));

    // Reconexión tras caída del broker (mismo puerto) y re-suscripción
    await b.cerrar();
    await esperar(() => !c.conectado, 5000, 'detectar caída');
    b = await broker(puerto);
    await esperar(() => c.conectado, 15000, 'reconexión');
    await esperar(() => b.suscripciones.length === c.topicos.length, 3000, 'resuscripción');
    await b.publicar(`${T}/DBIRTH/Nave1/B07`, payload([m('TC/PV', 700, t1, { alias: 1 })]));
    await esperar(() => lecturas.find((l) => l.valor === 700 && l.calidad === 'good'), 3000, 'dato tras reconectar');

    // SOLO LECTURA: el cliente nunca publicó nada
    assert.deepEqual(b.publicacionesDeClientes, []);
  } finally {
    await c.desconectar();
    await b.cerrar();
  }
});

test('integración: MQTT Sparkplug B -> gateway -> WebSocket -> mensaje "muestras" del contrato', { timeout: 30000 }, async () => {
  const puerto = await puertoLibre();
  const b = await broker(puerto);
  const c = new ConectorMqtt(cfg(b.url));
  const gw = new Gateway({ conector: c, reloj: { ahora: () => Date.now() }, muestrasMs: 200 });
  const web = crearServidor({ gateway: gw, port: 0, host: '127.0.0.1' });
  let ws;
  try {
    await gw.iniciar({ intervaloMs: 100 });
    const p = await web.escuchar();
    await esperar(() => c.conectado, 10000, 'conexión');
    ws = new WebSocket(`ws://127.0.0.1:${p}`);
    const recibidos = [];
    ws.on('message', (d) => recibidos.push(JSON.parse(d.toString())));
    await new Promise((ok) => ws.once('open', ok));
    await b.publicar(`${T}/DBIRTH/Nave1/B07`, payload([m('TC/PV', 677.25, Date.now(), { alias: 1 })]));
    const msg = await esperar(() => recibidos.find((x) => x.tipo === 'muestras' && x.base === 'B07' && x.valores.T_gas_pv?.v === 677.25), 8000, 'muestras');
    assert.deepEqual(msg.valores.T_gas_pv, { v: 677.25, q: 'good' });
    assert.match(msg.t, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    assert.equal(recibidos[0].tipo, 'estado_inicial');
    assert.deepEqual(b.publicacionesDeClientes, []);
  } finally {
    ws?.terminate();
    await web.cerrar(); await gw.detener(); await b.cerrar();
  }
});
