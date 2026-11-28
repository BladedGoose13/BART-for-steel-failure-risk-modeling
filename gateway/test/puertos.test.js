import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerPuertos, resolverPuertos } from '../src/puertos.js';

test('puertos: salen de config/puertos.json y las variables de entorno tienen prioridad', () => {
  const p = leerPuertos();
  assert.equal(p.ejemplo, true);
  assert.deepEqual(resolverPuertos({}), { websocket: p.websocket, ingesta: p.ingesta, opcua: p.opcua, mqtt: p.mqtt });
  assert.deepEqual([p.websocket, p.ingesta, p.opcua, p.mqtt], [8787, 8788, 4840, 1883]);
  const r = resolverPuertos({ GATEWAY_PORT: '9001', GATEWAY_INGESTA_PORT: '9002' });
  assert.equal(r.websocket, 9001); assert.equal(r.ingesta, 9002);
  assert.equal(resolverPuertos({ GATEWAY_PORT: '0' }).websocket, 0);
  assert.throws(() => resolverPuertos({ GATEWAY_PORT: 'abc' }), /GATEWAY_PORT inválido/);
  assert.throws(() => resolverPuertos({ GATEWAY_INGESTA_PORT: '70000' }), /GATEWAY_INGESTA_PORT inválido/);
});
