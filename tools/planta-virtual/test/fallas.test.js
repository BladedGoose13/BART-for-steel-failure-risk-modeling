import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrancar, arrancarConCliente, clienteOpcUa, esperar, dormir, nodeId } from '../util-pruebas.js';
import { parsearFalla, ejecutarComando } from '../src/comandos.js';

test('parsearFalla y comandos de stdin', async () => {
  assert.deepEqual(parsearFalla('b07:termopar_congelado'), { base: 'B07', tipo: 'termopar_congelado' });
  assert.throws(() => parsearFalla('B07'), /formato/);
  assert.throws(() => parsearFalla('B07:inventada'), /desconocida/);
  const pv = await arrancar();
  try {
    assert.match(await ejecutarComando('falla B07 ventilador_detenido', pv), /activa en B07/);
    assert.deepEqual(pv.planta.listarFallas().map((f) => `${f.base}:${f.tipo}`), ['B07:ventilador_detenido']);
    assert.match(await ejecutarComando('listar', pv), /B07\s+ventilador_detenido/);
    assert.match(await ejecutarComando('falla B99 ventilador_detenido', pv).catch((e) => e.message), /base desconocida/);
    assert.match(await ejecutarComando('limpiar B07', pv), /1 falla/);
    assert.equal(pv.planta.listarFallas().length, 0);
    assert.deepEqual(await ejecutarComando('salir', pv), { salir: true });
  } finally { await pv.detener(); }
});

test('termopar_congelado: T_gas_pv no cambia (con calidad buena) y vuelve a cambiar al limpiar', { timeout: 30000 }, async () => {
  const pv = await arrancar({ fallas: [{ base: 'B07', tipo: 'termopar_congelado' }] });
  const cli = await clienteOpcUa(pv);
  try {
    const leer = async (base) => (await cli.leer(nodeId(base, 'TC_Control.PV'))).value.value;
    const congelado = new Set(), vivo = new Set();
    for (let i = 0; i < 10; i++) { congelado.add(await leer('B07')); vivo.add(await leer('B08')); await dormir(120); }
    assert.equal(congelado.size, 1, `valores de B07: ${[...congelado]}`);
    assert.ok(vivo.size >= 3, 'otra base sigue cambiando');
    assert.equal((await cli.leer(nodeId('B07', 'TC_Control.PV'))).statusCode.value, 0, 'calidad buena: el dato solo está pegado');
    pv.planta.limpiarFalla('B07', 'termopar_congelado');
    await esperar(async () => { congelado.add(await leer('B07')); return congelado.size > 3; }, 5000, 'B07 vuelve a cambiar');
  } finally { await cli.cerrar(); await pv.detener(); }
});

test('ventilador_detenido: vent_rpm y vent_A en 0', { timeout: 30000 }, async () => {
  const pv = await arrancar({ fallas: [{ base: 'B07', tipo: 'ventilador_detenido' }] });
  const cli = await clienteOpcUa(pv);
  try {
    for (const ruta of ['Ventilador.Velocidad', 'Ventilador.Corriente']) {
      assert.equal((await cli.leer(nodeId('B07', ruta))).value.value, 0, `B07 ${ruta}`);
    }
    assert.ok((await cli.leer(nodeId('B08', 'Ventilador.Velocidad'))).value.value > 1000, 'otra base con ventilador');
  } finally { await cli.cerrar(); await pv.detener(); }
});

test('punto_rocio_alto y h2_bajo: llegan por MQTT (punto de rocío sobre −30 °C)', { timeout: 30000 }, async () => {
  const { pv, sp } = await arrancarConCliente({ fallas: [{ base: 'B07', tipo: 'punto_rocio_alto' }, { base: 'B01', tipo: 'h2_bajo' }] });
  try {
    const valor = (disp, nombre) => { const m = sp.de('DDATA', 'Nave1', disp).slice(-1)[0]; return m && sp.metrica(m, nombre)?.value; };
    await esperar(() => valor('B07', 'Atmosfera/PuntoRocio') !== undefined && valor('B02', 'Atmosfera/PuntoRocio') !== undefined, 8000, 'DDATA');
    assert.ok(valor('B07', 'Atmosfera/PuntoRocio') > -30, `rocío B07: ${valor('B07', 'Atmosfera/PuntoRocio')}`);
    assert.ok(valor('B02', 'Atmosfera/PuntoRocio') < -30 || valor('B02', 'Atmosfera/PuntoRocio') > 0, 'sin falla: seco (o al aire antes de la purga)');
    assert.ok(valor('B01', 'Atmosfera/H2') <= 60.5, `H2 B01: ${valor('B01', 'Atmosfera/H2')}`);
  } finally { await sp.cerrar(); await pv.detener(); }
});

test('ventilador_detenido baja el h del perfilador y la carga se calienta más lento', { timeout: 60000 }, async () => {
  const corrida = async (conFalla) => {
    const pv = await arrancar({ perfilador: 'B07', fallas: conFalla ? [{ base: 'B07', tipo: 'ventilador_detenido' }] : [], velocidad: 1800, periodoPerfiladorMs: 100000 });
    try {
      await pv.tickPerfilador();
      const h0 = pv.perfilador.hOriginal, h = pv.perfilador.p.hCaras;
      const r = await pv.perfilador.tick();
      return { factor: h[1] / h0[1], frio: r.lecturas['TC_Carga/PuntoFrio'].v, borde: r.lecturas['TC_Carga/Borde'].v };
    } finally { await pv.detener(); }
  };
  const normal = await corrida(false), sin = await corrida(true);
  assert.equal(normal.factor, 1);
  assert.ok(Math.abs(sin.factor - 0.3) < 1e-9, `factor ${sin.factor}`);
  assert.ok(sin.frio < normal.frio && sin.borde < normal.borde, `normal ${normal.frio}/${normal.borde} vs sin ventilador ${sin.frio}/${sin.borde}`);
});
