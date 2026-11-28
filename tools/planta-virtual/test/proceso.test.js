import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { puertoLibre, esperar, clienteOpcUa, clienteSparkplug, nodeId, dormir } from '../util-pruebas.js';

const INDEX = fileURLToPath(new URL('../index.js', import.meta.url));

async function lanzar(extra = []) {
  const opcua = await puertoLibre(), mqtt = await puertoLibre();
  const hijo = spawn(process.execPath, [INDEX, '--velocidad', '3600', '--puerto-opcua', String(opcua), '--puerto-mqtt', String(mqtt), ...extra], { stdio: ['pipe', 'pipe', 'pipe'] });
  let salida = '';
  hijo.stdout.on('data', (d) => { salida += d; });
  hijo.stderr.on('data', (d) => { salida += d; });
  const fin = new Promise((ok) => hijo.once('exit', (codigo, senal) => ok({ codigo, senal })));
  await esperar(() => /Escribe "ayuda"/.test(salida), 20000, 'arranque del proceso');
  return { hijo, fin, opcua, mqtt, salida: () => salida, endpoint: `opc.tcp://localhost:${opcua}`, urlMqtt: `mqtt://127.0.0.1:${mqtt}` };
}

test('proceso: arranca, falla por bandera y por stdin, y "salir" cierra limpio con NDEATH', { timeout: 60000 }, async () => {
  const p = await lanzar(['--falla', 'B07:termopar_congelado', '--perfilador', 'B07']);
  let cli, sp;
  try {
    assert.match(p.salida(), /OPC UA : opc\.tcp:\/\/localhost:\d+/);
    assert.match(p.salida(), /Fallas al arrancar: B07:termopar_congelado/);
    cli = await clienteOpcUa({ endpointOpcUa: p.endpoint });
    sp = await clienteSparkplug(p.urlMqtt);
    const a = (await cli.leer(nodeId('B07', 'TC_Control.PV'))).value.value;
    await dormir(1300);
    assert.equal((await cli.leer(nodeId('B07', 'TC_Control.PV'))).value.value, a, 'congelada por la bandera');
    p.hijo.stdin.write('limpiar B07\nlistar\n');
    await esperar(() => /Sin fallas activas/.test(p.salida()), 5000, 'respuesta de listar');
    p.hijo.stdin.write('falla B03 ventilador_detenido\n');
    await esperar(() => /falla ventilador_detenido activa en B03/.test(p.salida()), 5000, 'respuesta de falla');
    await esperar(async () => (await cli.leer(nodeId('B03', 'Ventilador.Velocidad'))).value.value === 0, 5000, 'ventilador de B03 en 0');
    p.hijo.stdin.write('salir\n');
    const { codigo } = await p.fin;
    assert.equal(codigo, 0);
    await esperar(() => sp.de('NDEATH', 'Nave1')[0] && sp.de('NDEATH', 'Perfilador1')[0], 5000, 'NDEATH al cerrar');
  } finally { p.hijo.kill('SIGKILL'); await cli?.cerrar(); await sp?.cerrar(); }
});

test('proceso: SIGTERM cierra limpio (código 0)', { timeout: 60000 }, async () => {
  const p = await lanzar();
  try {
    p.hijo.kill('SIGTERM');
    const { codigo, senal } = await Promise.race([p.fin, dormir(15000).then(() => ({ codigo: 'colgado' }))]);
    assert.equal(senal, null);
    assert.equal(codigo, 0);
  } finally { p.hijo.kill('SIGKILL'); }
});

test('proceso: argumentos inválidos terminan con error y sin colgarse', { timeout: 30000 }, async () => {
  for (const args of [['--falla', 'B07:inventada'], ['--velocidad', 'rapido'], ['--perfilador', 'B99', '--puerto-opcua', String(await puertoLibre()), '--puerto-mqtt', '0']]) {
    const hijo = spawn(process.execPath, [INDEX, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; hijo.stderr.on('data', (d) => { err += d; });
    const { codigo } = await new Promise((ok) => hijo.once('exit', (c) => ok({ codigo: c })));
    assert.notEqual(codigo, 0, args.join(' '));
    assert.ok(err.length > 0);
  }
});
