import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generarTags } from '../generar_tags.mjs';
import { crearMapeo } from '../../../gateway/src/mapeo.js';
import { leerPuertos } from '../src/puertos.js';
import { arrancarConCliente, clienteOpcUa, esperar } from '../util-pruebas.js';

const RUTA_TAGS = fileURLToPath(new URL('../../../config/tags.planta-virtual.json', import.meta.url));
const tags = JSON.parse(readFileSync(RUTA_TAGS, 'utf8'));

test('config/puertos.json es la fuente única de puertos (ejemplo)', () => {
  assert.deepEqual(leerPuertos(), { ejemplo: true, opcua: 4840, mqtt: 1883, mqttTls: 8883, ingesta: 8788, websocket: 8787, app: 8765, pi: 443 });
});

test('config/tags.planta-virtual.json está al día con el generador y se marca como ejemplo', async () => {
  assert.deepEqual(tags, JSON.parse(JSON.stringify(await generarTags())));
  assert.equal(tags.ejemplo, true);
  assert.equal(tags.planta_virtual, true);
  assert.equal(Object.keys(tags.bases).length, 24);
  assert.deepEqual(tags.mqtt, { url: 'mqtt://localhost:1883', grupo: 'Recocido', nodo: ['Nave1', 'Perfilador1'] });
  assert.equal(tags.opcua.endpoint, 'opc.tcp://localhost:4840');
  assert.equal(tags.bases.B07.variables.T_gas_pv.opcua, 'ns=2;s=Recocido.B07.TC_Control.PV');
  assert.equal(tags.bases.B07.variables.H2_pct.mqtt, 'B07/Atmosfera/H2');
  assert.equal(tags.bases.B07.variables.T_carga.mqtt, 'B07/TC_Carga/PuntoFrio');
  for (const b of Object.values(tags.bases)) for (const v of Object.values(b.variables)) assert.equal(Boolean(v.opcua) !== Boolean(v.mqtt), true, 'un solo protocolo por variable');
});

test('todos los tags del archivo existen en la planta: OPC UA legibles y métricas MQTT publicadas', { timeout: 60000 }, async () => {
  const mapeo = crearMapeo(tags);
  assert.equal(mapeo.ejemplo, true);
  const { pv, sp } = await arrancarConCliente({ perfilador: 'B07' });
  const cli = await clienteOpcUa(pv);
  try {
    const opc = mapeo.tags('opcua');
    assert.equal(opc.length, 24 * 8);
    for (const e of opc) {
      const r = await cli.leer(e.tag);
      assert.equal(r.statusCode.value, 0, `${e.tag}: ${r.statusCode.name}`);
      assert.equal(typeof r.value.value, 'number', e.tag);
    }
    const mq = mapeo.tags('mqtt');
    assert.equal(mq.length, 24 * 9);
    const vistos = new Set();
    const recoger = () => {
      for (const m of sp.mensajes) {
        if (!['DDATA', 'DBIRTH'].includes(m.tipo) || !m.payload) continue;
        for (const x of m.payload.metrics) vistos.add(`${m.dispositivo}/${x.name}`);
      }
      return mq.filter((e) => e.variable !== 'T_carga').every((e) => vistos.has(e.tag));
    };
    await esperar(recoger, 10000, 'todas las métricas MQTT de la Nave');
    const frio = mq.find((e) => e.variable === 'T_carga' && e.base === 'B07');
    await esperar(() => { recoger(); return vistos.has(frio.tag); }, 10000, 'T_carga de B07');
  } finally { await cli.cerrar(); await sp.cerrar(); await pv.detener(); }
});
