// Ventilador con física (src/ventilador.js): h = h_nom · (rpm/rpm_nom)^0.8 con piso de convección natural, la MISMA función en
// el gemelo del gateway y en la planta virtual (paridad), la configuración de ejemplo (config/ventilador.json) y que, con
// `ventilador_detenido`, las temperaturas MEDIDAS de la planta virtual llevan la falla: el gemelo la ve aunque no lea rpm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VENTILADOR, configVentilador, factorHVentilador, circulacionReducida } from '../../src/ventilador.js';
import { leerVentilador, RUTA_VENTILADOR } from '../src/ventilador.js';
import { GemeloGateway } from '../src/gemelo.js';
import { PlantaFisica } from '../../tools/planta-virtual/src/fisica.js';
import { gas } from '../../src/engine.js';

test('ventilador: h/h_nom = (rpm/rpm_nom)^0.8 con piso y tope; configuración de ejemplo', () => {
  assert.equal(factorHVentilador(1480), 1);
  assert.equal(factorHVentilador(3000), 1, 'arriba de las nominales no sube');
  assert.equal(factorHVentilador(0), VENTILADOR.pisoNatural, 'detenido: el piso de convección natural');
  assert.ok(Math.abs(factorHVentilador(740) - 0.5 ** 0.8) < 1e-12, `a la mitad: ${factorHVentilador(740)}`);
  assert.equal(factorHVentilador(NaN), null); assert.equal(factorHVentilador('1480'), null);
  for (let r = 0, prev = 0; r <= 1600; r += 20) { const f = factorHVentilador(r); assert.ok(f >= prev && f >= VENTILADOR.pisoNatural && f <= 1); prev = f; }
  assert.equal(circulacionReducida(factorHVentilador(1468)), false, 'el ruido normal de la velocidad no es circulación reducida');
  assert.equal(circulacionReducida(factorHVentilador(0)), true);
  // config/ventilador.json = los valores de ejemplo del código (marcados como ejemplo en los dos)
  const crudo = JSON.parse(readFileSync(RUTA_VENTILADOR, 'utf8'));
  assert.equal(crudo.ejemplo, true); assert.equal(VENTILADOR.ejemplo, true);
  assert.deepEqual({ ...leerVentilador() }, { ...VENTILADOR }, 'el archivo y el código dicen lo mismo');
  assert.equal(leerVentilador('/no/existe.json').pisoNatural, VENTILADOR.pisoNatural, 'sin archivo: valores de ejemplo');
  const otra = configVentilador({ rpmNominal: 1000, pisoNatural: 0.2 });
  assert.equal(factorHVentilador(500, otra), Math.max(0.2, 0.5 ** 0.8));
  assert.throws(() => configVentilador({ pisoNatural: 0 }), /pisoNatural/);
  assert.throws(() => configVentilador({ rpmNominal: -1 }), /rpmNominal/);
});

// Planta virtual (física sola, reloj real falso) → gemelo del gateway, como lo conecta el gateway pero sin red
async function plantaYBase() {
  let real = Date.parse('2026-11-28T09:00:00Z');
  const planta = new PlantaFisica({ velocidad: 60, ahoraReal: () => real });
  await planta.iniciar();
  // una base en calentamiento con al menos 3 h de rampa por delante
  const X = planta.nombres.find((b) => { const i = planta.info(b); const tc = i.ciclo.t_horas - 1; return i.ciclo.fase === 'calentamiento' && tc > 1 && planta.detalle(b).c.params[0].tRampa - tc > 3; });
  assert.ok(X, 'hay una base en calentamiento con margen');
  return { planta, X, avanzarReal: (ms) => { real += ms; planta.avanzar(); return real; } };
}
const comoBase = (planta, b) => { const i = planta.info(b); return { base: b, horno: i.horno, ciclo: i.ciclo }; };
function alimentar(g, base, inst, t, conRpm) {
  for (const v of ['T_gas_pv', 'T_campana_int', ...(conRpm ? ['vent_rpm'] : [])]) {
    const x = inst.valores[v];
    g.lectura({ base, variable: v, valor: x.v, calidad: x.q, t });
  }
}

test('paridad: la planta virtual y el gemelo usan el mismo h(rpm) con la falla', async () => {
  const { planta, X, avanzarReal } = await plantaYBase();
  const g = new GemeloGateway({ velocidad: 60 });
  planta.inyectarFalla(X, 'ventilador_detenido');
  let e = null;
  for (let k = 0; k < 4; k++) { const t = avanzarReal(5000); alimentar(g, X, planta.instantanea(X), t, true); e = g.estimaciones(t, [comoBase(planta, X)])[0] || e; }
  assert.equal(planta.instantanea(X).valores.vent_rpm.v, 0);
  assert.equal(planta.factorH(X), factorHVentilador(0, planta.ventilador));
  assert.equal(e.factor_h, planta.factorH(X), `gemelo ${e.factor_h} = planta ${planta.factorH(X)}`);
  assert.equal(e.fuente_T, 'T_campana_int', 'con la circulación reducida la frontera es la T de alimentación');
  const c = g.campo(X);
  assert.equal(c.cuadros[0].vent_rpm, 0); assert.equal(c.cuadros[0].factor_h, VENTILADOR.pisoNatural);
});

test('ventilador_detenido: la T medida lleva la falla y el gemelo la ve aunque no lea rpm', async () => {
  const { planta, X, avanzarReal } = await plantaYBase();
  const conRpm = new GemeloGateway({ velocidad: 60 }), sinRpm = new GemeloGateway({ velocidad: 60 }), plan = new GemeloGateway({ velocidad: 60 });
  const p0 = planta.detalle(X).c.params[0];
  let eCon = null, eSin = null, ePlan = null, inst = null;
  const paso = (falla) => {
    const t = avanzarReal(5000); inst = planta.instantanea(X);
    alimentar(conRpm, X, inst, t, true); alimentar(sinRpm, X, inst, t, false);
    // gemelo de control: la curva planeada como si nada pasara (lo que se vería sin la falla en la T medida)
    const m = planta.modeloCarga(X), hProc = (planta.reloj.ahora() - m.inicio) / 3.6e6 - m.tCalent;
    plan.lectura({ base: X, variable: 'T_gas_pv', valor: gas(hProc, p0), calidad: 'good', t });
    const bs = [comoBase(planta, X)];
    eCon = conRpm.estimaciones(t, bs)[0] || eCon; eSin = sinRpm.estimaciones(t, bs)[0] || eSin; ePlan = plan.estimaciones(t, bs)[0] || ePlan;
    return inst;
  };
  for (let k = 0; k < 6; k++) paso(false);                      // 30 min de planta con el ventilador nominal
  const antes = paso(false);
  assert.ok(Math.abs(antes.valores.T_gas_pv.v - antes.valores.T_gas_sp.v) < 8, 'sin falla la T de retorno sigue a la consigna');
  planta.inyectarFalla(X, 'ventilador_detenido');
  for (let k = 0; k < 24; k++) paso(true);                      // 2 h de planta con el ventilador detenido
  const brecha = inst.valores.T_gas_sp.v - inst.valores.T_gas_pv.v;
  assert.ok(brecha > 40, `la T de retorno medida cae bajo la consigna: ${brecha.toFixed(0)} °C`);
  assert.ok(Math.abs(inst.valores.T_campana_int.v - inst.valores.T_gas_sp.v) < 10, 'la campana interior (alimentación) sigue regulada');
  // la verdad de la planta (su modelo de la carga) y los gemelos: punto frío y T media del rollo 1 (lo que pinta el 3D)
  const gv = planta.modeloCarga(X).gemelos[0], verdad = gv.estado().Tfrio, mediaVerdad = gv.T.reduce((s, v) => s + v, 0) / gv.N;
  const [tCon, tSin, tPlan] = [eCon, eSin, ePlan].map((e) => e.rollos[0].T_frio);
  const mediaCampo = (g) => { const T = g.campo(X).cuadros[0].rollos[0].T; return T.reduce((s, v) => s + v, 0) / T.length; };
  const [mCon, mSin, mPlan] = [conRpm, sinRpm, plan].map(mediaCampo);
  console.log(`  ${X}: rollo 1, punto frío / T media — planta ${verdad.toFixed(0)} / ${mediaVerdad.toFixed(0)} °C · gemelo con rpm ${tCon} / ${mCon.toFixed(0)}`
    + ` · sin rpm ${tSin} / ${mSin.toFixed(0)} · con la curva planeada ${tPlan} / ${mPlan.toFixed(0)}`);
  assert.ok(mPlan - mediaVerdad > 40, `sin ver la falla el campo del gemelo se adelanta: ${mPlan.toFixed(0)} vs ${mediaVerdad.toFixed(0)} °C`);
  assert.ok(tPlan > verdad + 5, 'y su punto frío también');
  for (const [nombre, m, tf] of [['sin rpm, solo con la T medida', mSin, tSin], ['con rpm (h reducido y T de alimentación)', mCon, tCon]]) {
    assert.ok(Math.abs(m - mediaVerdad) < 12 && Math.abs(tf - verdad) < 8, `${nombre}, el gemelo sigue a la planta: ${m.toFixed(0)} vs ${mediaVerdad.toFixed(0)} °C (frío ${tf} vs ${verdad.toFixed(0)})`);
  }
  assert.equal(eSin.factor_h, 1, 'el gemelo sin rpm usa el h nominal'); assert.equal(eSin.fuente_T, 'T_gas_pv');
  // al limpiar la falla la T de retorno vuelve a la consigna (con la inercia del gas, unos minutos)
  planta.limpiarFalla(X, 'ventilador_detenido');
  for (let k = 0; k < 6; k++) paso(false);
  assert.ok(Math.abs(inst.valores.T_gas_pv.v - inst.valores.T_gas_sp.v) < 10, `vuelve: ${inst.valores.T_gas_pv.v} vs ${inst.valores.T_gas_sp.v}`);
  const gv2 = planta.modeloCarga(X).gemelos[0];
  assert.ok(gv2.T.reduce((s, v) => s + v, 0) / gv2.N < mediaCampo(plan) - 30, 'la carga sigue atrasada respecto al plan');
});
