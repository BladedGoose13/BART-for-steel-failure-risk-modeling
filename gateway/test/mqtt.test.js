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

test('MQTT: metadatos del ciclo (Ciclo/*) -> eventos ciclo, ciclo del estado_inicial, DBIRTH reconstruido sin evento', { timeout: 30000 }, async () => {
  const puerto = await puertoLibre();
  const b = await broker(puerto);
  const c = new ConectorMqtt(cfg(b.url));
  const eventos = [], estados = [];
  c.alEvento((e) => eventos.push(e)); c.alEstadoBase((e) => estados.push(e));
  const str = (name, value) => ({ name, value, type: 'String', timestamp: Date.now() });
  const carga = [{ posicion: 1, rollo: 'M123456', familia: 'CS', espesor: 0.8, ancho: 1270, peso: 22, reduccion: 65, destino: 'general' }];
  const ev = (evento, fase, extra = {}) => JSON.stringify({ evento, ciclo: 'C-2026-11-28-B07', base: 'B07', horno: 'h2', fase, t: '2026-11-28T09:30:00.000Z', ...extra });
  try {
    await c.conectar();
    await esperar(() => c.conectado, 10000, 'conexión');
    assert.equal(c.bases().find((x) => x.base === 'B07').ciclo, null, 'sin metadatos todavía');

    // DBIRTH de un ciclo en curso: fija estado y fase, NO emite evento
    await b.publicar(`${T}/DBIRTH/Nave1/B07`, payload([
      m('TC/PV', 650, Date.now(), { alias: 1 }), str('Ciclo/Id', 'C-2026-11-28-B07'), str('Ciclo/Receta', JSON.stringify({ Tsat: 680, tSat: 14 })),
      str('Ciclo/Carga', JSON.stringify(carga)), str('Ciclo/Evento', ev('inicio_saturacion', 'saturacion', { reconstruido: true })),
    ]));
    const ciclo = await esperar(() => c.bases().find((x) => x.base === 'B07').ciclo, 3000, 'ciclo del DBIRTH');
    assert.deepEqual(ciclo, { id: 'C-2026-11-28-B07', fase: 'saturacion', inicio: null, receta: { Tsat: 680, tSat: 14 }, carga, t_horas: null });
    assert.equal(c.bases().find((x) => x.base === 'B07').horno, 'h2');
    assert.equal(eventos.length, 0);
    assert.deepEqual(estados.map((e) => [e.base, e.fase, e.horno]), [['B07', 'saturacion', 'h2']]);
    assert.ok(!c.sinMapear.has('Ciclo/Id'), 'Ciclo/* ya no queda en sinMapear');

    // evento real por DDATA (solo alias): sale un evento con receta y carga del ciclo
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([str('Ciclo/Evento', ev('fin_saturacion', 'enfriamiento'))]));
    const e1 = await esperar(() => eventos[0], 3000, 'evento fin_saturacion');
    assert.deepEqual(e1, { base: 'B07', horno: 'h2', t: Date.parse('2026-11-28T09:30:00.000Z'), evento: 'fin_saturacion', ciclo: 'C-2026-11-28-B07', receta: { Tsat: 680, tSat: 14 }, carga, fase: 'enfriamiento' });
    assert.equal(c.bases().find((x) => x.base === 'B07').ciclo.fase, 'enfriamiento');

    // reenvío del mismo evento y JSON inválido: se ignoran sin romper nada
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([str('Ciclo/Evento', ev('fin_saturacion', 'enfriamiento')), str('Ciclo/Receta', '{no es json'), m('TC/PV', 651, Date.now())]));
    await new Promise((ok) => setTimeout(ok, 150));
    assert.equal(eventos.length, 1);
    assert.deepEqual(c.bases().find((x) => x.base === 'B07').ciclo.receta, { Tsat: 680, tSat: 14 });

    // ciclo nuevo: Id + Receta + Carga + carga_lista en el mismo DDATA -> el evento lleva la receta y carga NUEVAS
    const carga2 = [{ ...carga[0], rollo: 'M222222' }, { ...carga[0], posicion: 2, rollo: 'M333333' }];
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([
      str('Ciclo/Id', 'C-2026-11-29-B07'), str('Ciclo/Receta', JSON.stringify({ Tsat: 670, tSat: 12 })), str('Ciclo/Carga', JSON.stringify(carga2)),
      str('Ciclo/Evento', JSON.stringify({ evento: 'carga_lista', ciclo: 'C-2026-11-29-B07', base: 'B07', horno: 'h2', fase: 'carga', t: '2026-11-29T01:00:00.000Z' })),
    ]));
    const e2 = await esperar(() => eventos[1], 3000, 'evento del ciclo nuevo');
    assert.equal(e2.ciclo, 'C-2026-11-29-B07'); assert.deepEqual(e2.receta, { Tsat: 670, tSat: 12 }); assert.deepEqual(e2.carga, carga2);
    const nuevo = c.bases().find((x) => x.base === 'B07').ciclo;
    assert.equal(nuevo.inicio, '2026-11-29T01:00:00.000Z'); assert.equal(typeof nuevo.t_horas, 'number');
    assert.deepEqual(b.publicacionesDeClientes, [], 'solo lectura');
  } finally { await c.desconectar(); await b.cerrar(); }
});

test('MQTT: un evento que llega antes que los metadatos de su ciclo espera al DBIRTH (o sale vacío al vencer la espera)', { timeout: 30000 }, async () => {
  const puerto = await puertoLibre();
  const b = await broker(puerto);
  const c = new ConectorMqtt(cfg(b.url, { esperaMetadatosMs: 600 }));
  const eventos = [];
  c.alEvento((e) => eventos.push(e));
  const str = (name, value) => ({ name, value, type: 'String', timestamp: Date.now() });
  const carga = [{ posicion: 1, rollo: 'M123456', familia: 'CS', espesor: 0.8, ancho: 1270, peso: 22, reduccion: 65, destino: 'general' }];
  const ev = (evento, ciclo, fase) => str('Ciclo/Evento', JSON.stringify({ evento, ciclo, base: 'B07', horno: 'h2', fase, t: new Date().toISOString() }));
  try {
    await c.conectar();
    await esperar(() => c.conectado, 10000, 'conexión');
    // DDATA con evento y sin metadatos (se conectó tarde): espera
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([ev('purga', 'C-A-B07', 'carga')]));
    await new Promise((ok) => setTimeout(ok, 200));
    assert.equal(eventos.length, 0, 'retenido');
    // llega el DBIRTH con los metadatos: sale el evento retenido, con receta y carga
    await b.publicar(`${T}/DBIRTH/Nave1/B07`, payload([
      str('Ciclo/Id', 'C-A-B07'), str('Ciclo/Receta', JSON.stringify({ Tsat: 680, tSat: 14 })), str('Ciclo/Carga', JSON.stringify(carga)),
      str('Ciclo/Evento', JSON.stringify({ evento: 'purga', ciclo: 'C-A-B07', base: 'B07', horno: 'h2', fase: 'carga', t: new Date().toISOString(), reconstruido: true })),
    ]));
    const e1 = await esperar(() => eventos[0], 3000, 'evento retenido');
    assert.equal(e1.evento, 'purga'); assert.deepEqual(e1.receta, { Tsat: 680, tSat: 14 }); assert.deepEqual(e1.carga, carga);
    // evento de otro ciclo sin metadatos: vence la espera y sale con receta nula y carga vacía
    await b.publicar(`${T}/DDATA/Nave1/B07`, payload([ev('carga_lista', 'C-B-B07', 'carga')]));
    await new Promise((ok) => setTimeout(ok, 800));
    c.sondear();
    assert.equal(eventos.length, 2);
    assert.equal(eventos[1].ciclo, 'C-B-B07'); assert.equal(eventos[1].receta, null); assert.deepEqual(eventos[1].carga, []);
  } finally { await c.desconectar(); await b.cerrar(); }
});
