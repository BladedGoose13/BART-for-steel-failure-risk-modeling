import { test } from 'node:test';
import assert from 'node:assert/strict';
import mqtt from 'mqtt';
import { arrancar, arrancarConCliente, clienteSparkplug, esperar, dormir } from '../util-pruebas.js';

test('Sparkplug B: NBIRTH, DBIRTH con alias, DDATA con calidad y metadatos del ciclo', { timeout: 30000 }, async () => {
  // el cliente se suscribe ANTES de que la planta publique los nacimientos
  const { pv, sp } = await arrancarConCliente({ perfilador: 'B07' });
  try {
    const nb = await esperar(() => sp.de('NBIRTH', 'Nave1')[0], 5000, 'NBIRTH');
    assert.equal(nb.grupo, 'Recocido');
    assert.ok(sp.metrica(nb, 'bdSeq'));
    assert.equal(sp.num(nb.payload.seq), 0);

    const db = await esperar(() => sp.de('DBIRTH', 'Nave1', 'B07')[0], 5000, 'DBIRTH B07');
    const nombres = db.payload.metrics.map((m) => m.name);
    for (const n of ['Atmosfera/H2', 'Atmosfera/FlujoH2', 'Atmosfera/FlujoN2', 'Atmosfera/PuntoRocio', 'Atmosfera/O2',
      'Estados/CampanaCalentamiento', 'Estados/CampanaEnfriamiento', 'Estados/EnfriamientoAgua', 'Ciclo/Id', 'Ciclo/Evento', 'Ciclo/Receta', 'Ciclo/Carga']) {
      assert.ok(nombres.includes(n), `DBIRTH sin ${n}`);
    }
    const aliases = db.payload.metrics.map((m) => sp.num(m.alias));
    assert.equal(new Set(aliases).size, aliases.length, 'alias únicos');

    // metadatos del ciclo: JSON
    const receta = JSON.parse(sp.metrica(db, 'Ciclo/Receta').value);
    assert.ok(receta.Tsat >= 650 && receta.Tsat <= 700 && receta.tSat >= 10 && receta.tSat <= 16, JSON.stringify(receta));
    const carga = JSON.parse(sp.metrica(db, 'Ciclo/Carga').value);
    assert.ok(Array.isArray(carga) && carga.length >= 2);
    assert.deepEqual(Object.keys(carga[0]).sort(), ['ancho', 'destino', 'espesor', 'familia', 'peso', 'posicion', 'reduccion', 'rollo']);
    const id = sp.metrica(db, 'Ciclo/Id').value;
    assert.match(id, /^C-\d{4}-\d{2}-\d{2}-B07$/);
    const ev = JSON.parse(sp.metrica(db, 'Ciclo/Evento').value);
    assert.equal(ev.ciclo, id);
    assert.equal(ev.base, 'B07');

    // DDATA periódico, con nombre, alias y calidad
    const dd = await esperar(() => sp.de('DDATA', 'Nave1', 'B07')[2], 5000, 'DDATA');
    const h2 = sp.metrica(dd, 'Atmosfera/H2');
    assert.equal(typeof h2.value, 'number');
    assert.equal(h2.properties.Quality.value === 192 || h2.properties.Quality.value === 64, true);
    assert.equal(sp.num(h2.alias), sp.num(sp.metrica(db, 'Atmosfera/H2').alias));
    assert.equal(typeof sp.metrica(dd, 'Estados/CampanaCalentamiento').value, 'boolean');
    assert.ok(Math.abs(sp.num(dd.payload.timestamp) - Date.now()) < 3000, 'sello de reloj real');
    const seqs = sp.mensajes.filter((m) => m.nodo === 'Nave1' && m.payload?.seq !== undefined).map((m) => sp.num(m.payload.seq));
    assert.ok(seqs.every((s) => s >= 0 && s < 256));
  } finally { await sp.cerrar(); await pv.detener(); }
});

test('Sparkplug B: cada base es un dispositivo (B01…B24) y al cerrar llegan DDEATH/NDEATH de los dos nodos', { timeout: 30000 }, async () => {
  const { pv, sp } = await arrancarConCliente();
  try {
    await esperar(() => new Set(sp.de('DBIRTH', 'Nave1').map((m) => m.dispositivo)).size === 24, 8000, '24 DBIRTH');
    // detener una base: DDEATH
    await pv.detenerBase('B03');
    await esperar(() => sp.de('DDEATH', 'Nave1', 'B03')[0], 5000, 'DDEATH B03');
    const n = sp.de('DDATA', 'Nave1', 'B03').length;
    await dormir(700);
    assert.equal(sp.de('DDATA', 'Nave1', 'B03').length, n, 'sin DDATA mientras la base está detenida');
    await pv.iniciarBase('B03');
    await esperar(() => sp.de('DBIRTH', 'Nave1', 'B03').length >= 2, 5000, 'DBIRTH al reiniciar');
  } finally {
    await pv.detener();
    const nd = new Set(sp.de('NDEATH').map((m) => m.nodo));
    assert.deepEqual([...nd].sort(), ['Nave1', 'Perfilador1'], 'NDEATH de ambos nodos al cerrar limpio');
    assert.ok(sp.de('NDEATH', 'Nave1')[0].payload.metrics.some((m) => m.name === 'bdSeq'));
    await sp.cerrar();
  }
});

test('Sparkplug B: NDEATH como Last Will cuando el nodo se corta de golpe', { timeout: 30000 }, async () => {
  const pv = await arrancar();
  const sp = await clienteSparkplug(pv.urlMqtt);
  try {
    pv.nave.cliente.stream.destroy();          // corte sin DISCONNECT
    const nd = await esperar(() => sp.de('NDEATH', 'Nave1')[0], 8000, 'NDEATH por Last Will');
    assert.equal(sp.num(sp.metrica(nd, 'bdSeq').value), pv.nave.bdSeq);
  } finally { await sp.cerrar(); pv.nave.cliente = null; await pv.detener(); }
});

test('MQTT: solo lectura, un cliente externo no puede publicar datos', { timeout: 20000 }, async () => {
  const pv = await arrancar();
  const sp = await clienteSparkplug(pv.urlMqtt);
  const intruso = mqtt.connect(pv.urlMqtt, { reconnectPeriod: 0 });
  intruso.on('error', () => {});
  try {
    await new Promise((ok) => intruso.once('connect', ok));
    const cerrado = new Promise((ok) => intruso.once('close', ok));
    intruso.publish('spBv1.0/Recocido/DDATA/Nave1/B07', Buffer.from('falso'));
    await cerrado;                                  // el broker cierra la conexión del que publica sin permiso
    await dormir(300);
    assert.ok(!sp.mensajes.some((m) => m.topico === 'spBv1.0/Recocido/DDATA/Nave1/B07' && m.payload === null), 'el dato falso no se reenvió');
  } finally { intruso.end(true); await sp.cerrar(); await pv.detener(); }
});

test('Sparkplug B: un NCMD de Rebirth hace que el nodo vuelva a publicar sus nacimientos', { timeout: 20000 }, async () => {
  const pv = await arrancar();
  const sp = await clienteSparkplug(pv.urlMqtt);
  const orden = mqtt.connect(pv.urlMqtt, { reconnectPeriod: 0 });
  orden.on('error', () => {});
  try {
    await new Promise((ok) => orden.once('connect', ok));
    const { spB } = await import('../src/sparkplug.js');
    const n0 = sp.de('NBIRTH', 'Nave1').length;
    orden.publish('spBv1.0/Recocido/NCMD/Nave1', Buffer.from(spB.encodePayload({ timestamp: Date.now(), metrics: [{ name: 'Node Control/Rebirth', type: 'Boolean', value: true }] })));
    await esperar(() => sp.de('NBIRTH', 'Nave1').length > n0, 5000, 'NBIRTH tras el rebirth');
    await esperar(() => sp.de('DBIRTH', 'Nave1', 'B07')[0], 5000, 'DBIRTH tras el rebirth');
  } finally { orden.end(true); await sp.cerrar(); await pv.detener(); }
});

test('Sparkplug B: los eventos del ciclo llegan como Ciclo/Evento (JSON) con sello de reloj real', { timeout: 30000 }, async () => {
  const { pv, sp } = await arrancarConCliente({ velocidad: 7200 });
  try {
    const EVENTOS = ['carga_lista', 'campana_interior_puesta', 'purga', 'campana_calentamiento_puesta', 'inicio_saturacion',
      'fin_saturacion', 'campana_enfriamiento_puesta', 'fin_ciclo', 'descarga'];
    const conEvento = () => sp.de('DDATA', 'Nave1').filter((m) => sp.metrica(m, 'Ciclo/Evento'));
    const msg = await esperar(() => conEvento()[0], 20000, 'un evento del ciclo');
    const ev = JSON.parse(sp.metrica(msg, 'Ciclo/Evento').value);
    assert.ok(EVENTOS.includes(ev.evento), ev.evento);
    assert.match(ev.ciclo, /^C-\d{4}-\d{2}-\d{2}-B\d\d$/);
    assert.equal(ev.base, msg.dispositivo);
    assert.ok(Math.abs(Date.parse(ev.t) - Date.now()) < 5000, 'evento con hora de reloj real');
    // un ciclo nuevo trae Id, Receta y Carga junto al evento
    const nuevo = await esperar(() => sp.de('DDATA', 'Nave1').find((m) => sp.metrica(m, 'Ciclo/Id') && sp.metrica(m, 'Ciclo/Carga')), 20000, 'ciclo nuevo');
    assert.ok(JSON.parse(sp.metrica(nuevo, 'Ciclo/Carga').value).length >= 2);
  } finally { await sp.cerrar(); await pv.detener(); }
});
