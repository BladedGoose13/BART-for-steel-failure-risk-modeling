// Pruebas del lanzador `npm run planta` que no necesitan red: interpretación de banderas y variables del gateway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraerExtras, interpretarOpciones, entornoGateway, filasServicios } from './planta.mjs';

const PUERTOS = { ejemplo: true, opcua: 4840, mqtt: 1883, mqttTls: 8883, ingesta: 8788, websocket: 8787, app: 8765, pi: 443 };

test('las opciones tras -- se reenvían; sin -- se toma lo que sigue al script', () => {
  assert.deepEqual(extraerExtras(['node', 'planta.mjs', '--', '--falla', 'B07:termopar_congelado']), ['--falla', 'B07:termopar_congelado']);
  assert.deepEqual(extraerExtras(['node', 'planta.mjs', '--velocidad', '600']), ['--velocidad', '600']);
  assert.deepEqual(extraerExtras(['node', 'planta.mjs']), []);
});

test('interpreta velocidad (por defecto 60), host y puertos con y sin =', () => {
  assert.equal(interpretarOpciones([]).velocidad, 60);
  assert.equal(interpretarOpciones(['--velocidad', '600']).velocidad, 600);
  assert.equal(interpretarOpciones(['--velocidad=0']).velocidad, 60);
  const o = interpretarOpciones(['--host=0.0.0.0', '--puerto-mqtt', '1884', '--falla', 'B07:h2_bajo']);
  assert.equal(o.host, '0.0.0.0');
  assert.equal(o.puertoMqtt, 1884);
  assert.equal(o.puertoOpcua, null);
  assert.deepEqual(o.extras, ['--host=0.0.0.0', '--puerto-mqtt', '1884', '--falla', 'B07:h2_bajo']);
});

test('el gateway va en fuente planta con la velocidad de la planta; respeta variables ya definidas', () => {
  const env = entornoGateway(interpretarOpciones(['--velocidad', '600']), PUERTOS, { PATH: '/bin' });
  assert.equal(env.GATEWAY_FUENTE, 'planta');
  assert.equal(env.GATEWAY_PLANTA_VELOCIDAD, '600');
  assert.equal(env.GATEWAY_OPCUA_ENDPOINT, undefined);   // sin banderas de puerto no se fija nada
  assert.equal(env.PATH, '/bin');

  const forzado = entornoGateway(interpretarOpciones([]), PUERTOS, { GATEWAY_FUENTE: 'mqtt', GATEWAY_PLANTA_VELOCIDAD: '1' });
  assert.equal(forzado.GATEWAY_FUENTE, 'planta');
  assert.equal(forzado.GATEWAY_PLANTA_VELOCIDAD, '60');

  const conPuerto = entornoGateway(interpretarOpciones(['--puerto-opcua', '4941']), PUERTOS, {});
  assert.equal(conPuerto.GATEWAY_OPCUA_ENDPOINT, 'opc.tcp://127.0.0.1:4941');
  const endpointDefinido = entornoGateway(interpretarOpciones(['--puerto-opcua', '4941']), PUERTOS, { GATEWAY_OPCUA_ENDPOINT: 'opc.tcp://otro:4840' });
  assert.equal(endpointDefinido.GATEWAY_OPCUA_ENDPOINT, 'opc.tcp://otro:4840');
});

test('las URLs de la tabla usan los puertos efectivos (0.0.0.0 se muestra como loopback)', () => {
  const filas = filasServicios(interpretarOpciones(['--host', '0.0.0.0']), PUERTOS, { GATEWAY_PORT: '9787' });
  assert.deepEqual(filas.map((f) => f[1]), [
    'opc.tcp://127.0.0.1:4840', 'mqtt://127.0.0.1:1883', 'ws://127.0.0.1:9787', 'http://127.0.0.1:8788',
  ]);
});
