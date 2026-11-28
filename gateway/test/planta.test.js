// Fuente `planta`: conector compuesto OPC UA + MQTT contra la planta virtual REAL (tools/planta-virtual, EJEMPLO)
// con puertos efímeros y tiempo acelerado. Verifica la mezcla de las dos fuentes, los metadatos del ciclo por MQTT
// (eventos `ciclo` y `ciclo` del estado_inicial) y que la caída de una fuente no detiene a la otra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearConector } from '../src/conectores/index.js';
import { ConectorPlanta } from '../src/conectores/planta.js';
import { Gateway } from '../src/gateway.js';
import { crearRelojReal } from '../src/reloj.js';
import { arrancar } from '../../tools/planta-virtual/util-pruebas.js';
import { puertoLibre, esperar } from '../util/real.js';

const VARIABLES = ['T_gas_sp', 'T_gas_pv', 'T_campana_int', 'T_calentamiento', 'quemadores_pct', 'vent_rpm', 'vent_A',
  'presion_campana', 'H2_pct', 'flujo_H2', 'flujo_N2', 'punto_rocio', 'O2_ppm', 'campana_calentamiento', 'campana_enfriamiento',
  'enfriamiento_agua', 'T_carga'];

const espera = { esperaInicialMs: 100, esperaMaxMs: 400, jitter: 0 };

async function montar({ pv, opcua = pv.endpointOpcUa, mqtt = pv.urlMqtt } = {}) {
  const reloj = crearRelojReal();
  const conector = crearConector({ fuente: 'planta', reloj, opcua: { endpoint: opcua }, mqtt: { url: mqtt }, ...espera });
  const gateway = new Gateway({ conector, reloj });
  const mensajes = [];
  gateway.suscribir((m) => mensajes.push(m));
  await gateway.iniciar({ intervaloMs: 200 });
  return { conector, gateway, mensajes, reloj };
}

test('crearConector("planta") crea el conector compuesto y toma los endpoints de config/puertos.json', () => {
  const c = crearConector({ fuente: 'planta', reloj: crearRelojReal() });
  assert.ok(c instanceof ConectorPlanta);
  assert.equal(c.opcua.endpoint, 'opc.tcp://localhost:4840');
  assert.equal(c.mqtt.url, 'mqtt://localhost:1883');
  assert.equal(c.ejemplo, true);
  assert.equal(c.bases().length, 24);
  // las variables de entorno existentes tienen prioridad
  process.env.GATEWAY_OPCUA_ENDPOINT = 'opc.tcp://otro:5000'; process.env.GATEWAY_MQTT_URL = 'mqtt://otro:2000';
  try {
    const d = crearConector({ fuente: 'planta', reloj: crearRelojReal() });
    assert.equal(d.opcua.endpoint, 'opc.tcp://otro:5000');
    assert.equal(d.mqtt.url, 'mqtt://otro:2000');
  } finally { delete process.env.GATEWAY_OPCUA_ENDPOINT; delete process.env.GATEWAY_MQTT_URL; }
});

test('planta: mezcla OPC UA y MQTT (las 17 variables), estado_inicial con ciclo y eventos ciclo sin duplicar', { timeout: 60000 }, async () => {
  const pv = await arrancar({ perfilador: 'B07', rebirthCadaS: 1 });
  const m = await montar({ pv });
  try {
    const vistas = new Set();
    m.conector.alRecibir((l) => { if (l.base === 'B07' && l.calidad !== 'bad') vistas.add(l.variable); });
    await esperar(() => VARIABLES.every((v) => vistas.has(v)), 30000, `todas las variables de B07 (faltan: ${VARIABLES.filter((v) => !vistas.has(v))})`);

    // estado_inicial con el ciclo (formato del simulado): id, fase, inicio, receta, carga, t_horas
    await esperar(() => m.gateway.estadoInicial().bases.every((b) => b.ciclo), 15000, 'ciclo de todas las bases');
    const b07 = m.gateway.estadoInicial().bases.find((b) => b.base === 'B07');
    assert.deepEqual(Object.keys(b07.ciclo).sort(), ['carga', 'fase', 'id', 'inicio', 'receta', 't_horas']);
    assert.match(b07.ciclo.id, /^C-\d{4}-\d{2}-\d{2}-B07$/);
    assert.ok(['carga', 'calentamiento', 'saturacion', 'enfriamiento', 'descarga'].includes(b07.ciclo.fase));
    assert.equal(typeof b07.ciclo.receta.Tsat, 'number'); assert.equal(typeof b07.ciclo.receta.tSat, 'number');
    assert.ok(b07.ciclo.carga.length >= 2);
    for (const r of b07.ciclo.carga) assert.deepEqual(Object.keys(r).sort(), ['ancho', 'destino', 'espesor', 'familia', 'peso', 'posicion', 'reduccion', 'rollo']);
    assert.ok(['h2', 'hnxAlta', 'hnx'].includes(b07.horno));

    // eventos del contrato: llegan solo los eventos reales (a x3600 el ciclo dura segundos) y nunca repetidos
    await esperar(() => m.mensajes.filter((x) => x.tipo === 'ciclo').length >= 5, 40000, 'eventos ciclo');
    const eventos = m.mensajes.filter((x) => x.tipo === 'ciclo');
    const claves = eventos.map((e) => `${e.base}|${e.ciclo}|${e.evento}`);
    assert.equal(new Set(claves).size, claves.length, 'ningún evento duplicado (los DBIRTH reconstruidos no emiten)');
    for (const e of eventos) {
      assert.match(e.t, /^\d{4}-\d{2}-\d{2}T/);
      assert.equal(typeof e.receta?.Tsat, 'number'); assert.ok(e.carga.length >= 2);
    }
  } finally { await m.gateway.detener(); await pv.detener(); }
});

test('planta: si cae MQTT, OPC UA sigue y las variables de MQTT pasan a calidad bad', { timeout: 60000 }, async () => {
  const pv = await arrancar({ perfilador: 'B07', rebirthCadaS: 1 });
  const m = await montar({ pv });
  try {
    await esperar(() => m.gateway.valores.get('B07')?.H2_pct && m.gateway.valores.get('B07')?.T_gas_pv, 20000, 'valores de las dos fuentes');
    await pv.broker.cerrar();      // cae el broker MQTT
    await esperar(() => m.gateway.valores.get('B07').H2_pct.q === 'bad' && m.gateway.valores.get('B07').campana_calentamiento.q === 'bad', 15000, 'MQTT en bad');
    // OPC UA sigue entregando datos buenos
    const antes = m.gateway.valores.get('B07').T_gas_pv;
    await esperar(() => { const x = m.gateway.valores.get('B07').T_gas_pv; return x.q !== 'bad' && x !== antes; }, 15000, 'OPC UA vivo');
    assert.equal(m.conector.mqtt.conectado, false);
    assert.equal(m.conector.opcua.conectado, true);
    assert.equal(m.conector.conectado, true);
    assert.equal(m.conector.estado().mqtt.conectado, false);
  } finally { await m.gateway.detener(); await pv.detener().catch(() => {}); }
});

test('planta: si MQTT nunca conecta, sus variables salen en bad y OPC UA funciona', { timeout: 60000 }, async () => {
  const pv = await arrancar({ perfilador: 'B07', rebirthCadaS: 1 });
  const muerto = await puertoLibre();
  const m = await montar({ pv, mqtt: `mqtt://127.0.0.1:${muerto}` });
  try {
    await esperar(() => m.gateway.valores.get('B07')?.T_gas_pv?.q === 'good', 20000, 'OPC UA');
    await esperar(() => m.gateway.valores.get('B07')?.H2_pct?.q === 'bad' && m.gateway.valores.get('B24')?.O2_ppm?.q === 'bad', 20000, 'MQTT en bad desde el inicio');
    assert.equal(m.conector.opcua.conectado, true);
    assert.equal(m.conector.mqtt.conectado, false);
  } finally { await m.gateway.detener(); await pv.detener(); }
});
