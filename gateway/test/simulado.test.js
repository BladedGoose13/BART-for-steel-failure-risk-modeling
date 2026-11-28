import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montar, avanzar } from '../util/ayuda.js';

async function corrida(semilla, nBases = 8) {
  const m = montar({ nBases, semilla, fallas: true, sim: { probFalla: 0.5 } });
  await m.gateway.iniciar();
  avanzar(m, 8 * 3600 * 1000, 20000);
  return m.mensajes;
}

test('simulador determinista con semilla; otra semilla da otra corrida', async () => {
  const a = await corrida(7), b = await corrida(7), c = await corrida(8);
  assert.ok(a.length > 100);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('simulador: la T del gas sigue la receta y las bases están escalonadas', async () => {
  const m = montar({ nBases: 24 });
  await m.gateway.iniciar();
  avanzar(m, 20000);
  const bases = m.gateway.estadoInicial().bases;
  assert.equal(bases.length, 24);
  const fases = new Set(bases.map((b) => b.ciclo.fase));
  assert.ok(fases.size >= 3, `varias fases a la vez: ${[...fases]}`);
  for (const b of bases.filter((x) => x.ciclo.fase === 'saturacion')) {
    assert.ok(Math.abs(b.valores.T_gas_pv.v - b.ciclo.receta.Tsat) < 10, 'PV ≈ Tsat en saturación');
    assert.equal(b.valores.T_gas_sp.v, b.ciclo.receta.Tsat);
  }
});

test('fallas inyectadas generan sus alarmas', async () => {
  const casos = { termopar_abierto: 'SENSOR_FUERA_RANGO', dato_congelado: 'SENSOR_CONGELADO', ventilador_detenido: 'VENTILADOR_DETENIDO', h2_bajo: 'ATMOSFERA', rocio_alto: 'ATMOSFERA' };
  for (const [tipo, codigo] of Object.entries(casos)) {
    const m = montar({ nBases: 24 });
    await m.gateway.iniciar();
    avanzar(m, 20000);
    const b = m.gateway.estadoInicial().bases.find((x) => x.ciclo.fase === 'saturacion');
    assert.ok(b, 'hay una base en saturación');
    m.conector.inyectarFalla(b.base, tipo, 600000);
    avanzar(m, 60000);
    const a = m.mensajes.find((x) => x.tipo === 'alarma' && x.base === b.base && x.codigo === codigo && x.activa);
    assert.ok(a, `${tipo} -> ${codigo}`);
    avanzar(m, 700000);
    assert.ok(m.mensajes.some((x) => x.tipo === 'alarma' && x.base === b.base && x.codigo === codigo && !x.activa), `${tipo} se limpia`);
  }
});

test('sin fallas inyectadas no hay alarmas espurias en 6 h', async () => {
  const m = montar({ nBases: 24, fallas: false });
  await m.gateway.iniciar();
  avanzar(m, 6 * 3600 * 1000, 10000);
  const alarmas = m.mensajes.filter((x) => x.tipo === 'alarma');
  assert.deepEqual(alarmas, []);
});
