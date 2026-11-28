// Gemelo del gateway: motor r–z con la T medida + modelo de propiedades de src/model.js (DEMOSTRACIÓN, JMAK).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GemeloGateway, diamIntDe } from '../src/gemelo.js';
import { crearGemelo, gas, simular } from '../../src/engine.js';
import { PATIO, paraMotor } from '../../src/furnace.js';
import { evaluar, dosisRequerida } from '../../src/model.js';

const T_INICIO = Date.parse('2026-11-28T09:00:00Z');
const V = 60, PASO_MS = 5000;     // planta a x60; una estimación cada 5 s reales = 300 s de planta
const carga = [
  { posicion: 1, rollo: 'M100001', ...pick(PATIO[0]), destino: 'general' },
  { posicion: 2, rollo: 'M100002', ...pick(PATIO[1]), destino: 'automotriz' },
  { posicion: 3, rollo: 'M100003', ...pick(PATIO[4]), destino: 'construccion' },
];
function pick(r) { return { familia: r.familia, espesor: r.espesor, ancho: r.ancho, peso: r.peso, reduccion: r.reduccion }; }
const receta = { Tsat: 680, tSat: 14 };
const base = (fase, id = 'C-2026-11-28-B07') => [{ base: 'B07', horno: 'h2', ciclo: { id, fase, receta, carga } }];
const rollosMotor = carga.map((c) => ({ ...c, diamInt: diamIntDe(c) }));
const paramsMotor = paraMotor(rollosMotor, 'h2', receta, 250);

// Alimenta al gemelo con la curva `T(horasProceso)` (por defecto la planeada) y devuelve la última estimación.
// Cada paso real de 5 s trae una lectura del gas en el punto medio del intervalo de planta.
function correr(g, { desdeH = 0, hastaH, fase = (h) => (h < 7 ? 'calentamiento' : h < 21 ? 'saturacion' : 'enfriamiento'), curva = (h) => gas(h, paramsMotor[0]), t0 = T_INICIO, calidad = 'good', variable = 'T_gas_pv', id } = {}) {
  let ultima = null, t = t0;
  for (let h = desdeH; h < hastaH - 1e-9; h += PASO_MS / 1000 * V / 3600) {
    const hMed = h + PASO_MS / 1000 * V / 3600 / 2;
    t += PASO_MS;
    g.lectura({ base: 'B07', variable, valor: curva(hMed), calidad, t });
    const e = g.estimaciones(t, base(fase(hMed), id))[0];
    if (e) ultima = e;
  }
  return { ultima, t };
}

test('la dosis y T_frio coinciden con el motor offline alimentado con la misma T (tiempo de planta x60)', () => {
  const g = new GemeloGateway({ velocidad: V });
  // fase `carga` primero: así el arranque es limpio (no en caliente)
  assert.equal(g.estimaciones(T_INICIO, base('carga')).length, 0);
  const { ultima } = correr(g, { hastaH: 22 });
  // referencia: crearGemelo con las mismas T y pasos
  const refs = paramsMotor.map((p) => crearGemelo(p, undefined, { Nr: 8, Nz: 8 }));
  const dt = PASO_MS / 1000 * V;
  // el primer paso (el de arranque) no integra: las T empiezan en el segundo
  for (let h = dt / 3600; h < 22 - 1e-9; h += dt / 3600) for (const rg of refs) rg.avanzar(dt, gas(h + dt / 7200, paramsMotor[0]));
  assert.equal(ultima.degradada, false);
  assert.equal(ultima.rollos.length, 3);
  ultima.rollos.forEach((r, k) => {
    const e = refs[k].estado();
    if (k === 0) assert.ok(e.dosisFrio > 0.2, 'la prueba cubre una dosis no trivial');
    assert.ok(Math.abs(r.dosis - e.dosisFrio) <= 0.001 + 0.02 * e.dosisFrio, `dosis rollo ${k + 1}: ${r.dosis} vs ${e.dosisFrio}`);
    assert.ok(Math.abs(r.T_frio - e.Tfrio) < 2, `T_frio rollo ${k + 1}: ${r.T_frio} vs ${e.Tfrio}`);
    assert.equal(r.dosis_req, Math.round(dosisRequerida(carga[k]) * 1000) / 1000);
  });
});

test('al final del ciclo la dosis queda cerca de la del motor offline completo (simular) y p/p10/p90 son numéricos y ordenados', () => {
  const g = new GemeloGateway({ velocidad: V });
  g.estimaciones(T_INICIO, base('carga'));
  const total = receta.tSat + paramsMotor[0].tRampa + 12;
  const { ultima } = correr(g, { hastaH: total - 0.2 });
  const sim = paramsMotor.map((p) => simular(p, { Nr: 8, Nz: 8, dtCuadro: 0.25 }));
  ultima.rollos.forEach((r, k) => {
    assert.ok(Math.abs(r.dosis - sim[k].dosisFrio) < 0.03 * sim[k].dosisFrio + 0.01, `rollo ${k + 1}: ${r.dosis} vs simular ${sim[k].dosisFrio}`);
    for (const x of [r.p, r.p10, r.p90]) assert.equal(typeof x, 'number');
    assert.ok(r.p10 <= r.p && r.p <= r.p90, `p10 <= p <= p90 (${r.p10}, ${r.p}, ${r.p90})`);   // con un posterior no extremo (aquí sí)
    assert.ok(r.p >= 0 && r.p <= 1);
    // el mismo modelo que usa la app: los números coinciden con evaluar()
    const ev = evaluar(carga[k], Math.max(r.dosis, 1e-3), carga[k].destino);
    assert.ok(Math.abs(r.p - ev.p) < 2e-3 && Math.abs(r.p90 - ev.p90) < 2e-3, `p coincide con evaluar: ${r.p} vs ${ev.p}`);
  });
  assert.equal(ultima.ejemplo, true);
});

test('con una T medida distinta de la curva planeada el resultado cambia (menos dosis, más riesgo)', () => {
  const planeada = new GemeloGateway({ velocidad: V }), fria = new GemeloGateway({ velocidad: V });
  for (const g of [planeada, fria]) g.estimaciones(T_INICIO, base('carga'));
  const a = correr(planeada, { hastaH: 21 }).ultima;
  const b = correr(fria, { hastaH: 21, curva: (h) => gas(h, paramsMotor[0]) - 25 }).ultima;
  for (let k = 0; k < 3; k++) {
    assert.ok(b.rollos[k].dosis < 0.6 * a.rollos[k].dosis, `dosis ${b.rollos[k].dosis} < ${a.rollos[k].dosis}`);
    assert.ok(b.rollos[k].T_frio < a.rollos[k].T_frio - 10);
    assert.ok(b.rollos[k].p > a.rollos[k].p, `p ${b.rollos[k].p} > ${a.rollos[k].p}`);
  }
});

test('calidad no buena: mantiene el último valor, marca degradada; con T_campana_int buena la usa', () => {
  const g = new GemeloGateway({ velocidad: V });
  g.estimaciones(T_INICIO, base('carga'));
  const antes = correr(g, { hastaH: 18 });
  assert.equal(antes.ultima.degradada, false);
  // el gas deja de ser bueno (dato pegado): se mantiene el último valor y la estimación sale degradada
  const t = antes.t + PASO_MS;
  g.lectura({ base: 'B07', variable: 'T_gas_pv', valor: 600, calidad: 'uncertain', t });
  const e = g.estimaciones(t, base('saturacion'))[0];
  assert.equal(e.degradada, true); assert.match(e.motivo, /último valor/);
  assert.ok(e.rollos[0].dosis > antes.ultima.rollos[0].dosis, `la dosis sigue avanzando con la T retenida: ${e.rollos[0].dosis} vs ${antes.ultima.rollos[0].dosis}`);
  // T_campana_int buena: se usa como frontera y la estimación deja de estar degradada
  g.lectura({ base: 'B07', variable: 'T_campana_int', valor: 677, calidad: 'good', t: t + PASO_MS });
  const f = g.estimaciones(t + PASO_MS, base('saturacion'))[0];
  assert.equal(f.degradada, false); assert.equal(f.fuente_T, 'T_campana_int');
  // sin ninguna medida buena nunca vista: no inventa estimaciones
  const vacio = new GemeloGateway({ velocidad: V });
  assert.deepEqual(vacio.estimaciones(T_INICIO, base('saturacion')), []);
});

test('arranque en caliente: reconstruye con la curva planeada y lo dice (degradada con motivo)', () => {
  const g = new GemeloGateway({ velocidad: V });
  const t = T_INICIO;
  g.lectura({ base: 'B07', variable: 'T_gas_pv', valor: 679.5, calidad: 'good', t });
  assert.deepEqual(g.estimaciones(t, base('saturacion')).length, 1);
  const e = g.estimaciones(t + PASO_MS, base('saturacion'))[0];
  assert.equal(e.degradada, true); assert.match(e.motivo, /arranque en caliente/);
  // al empezar la saturación el punto frío ya acumuló dosis de la rampa: coincide con el motor offline a tRampa
  const ref = paramsMotor.map((p) => crearGemelo(p, undefined, { Nr: 8, Nz: 8 }));
  for (let s = 0; s < 7 * 3600; s += 120) for (const rg of ref) rg.avanzar(120, gas((s + 60) / 3600, paramsMotor[0]));
  assert.ok(Math.abs(e.rollos[0].T_frio - ref[0].estado().Tfrio) < 15, `T_frio ${e.rollos[0].T_frio} vs ${ref[0].estado().Tfrio}`);
  // en calentamiento la reconstrucción usa la T medida para saber en qué punto de la rampa va
  const h = new GemeloGateway({ velocidad: V });
  h.lectura({ base: 'B07', variable: 'T_gas_pv', valor: 30 + 650 * 0.5, calidad: 'good', t });   // mitad de la rampa
  h.estimaciones(t, base('calentamiento'));
  const m = h.estimaciones(t + PASO_MS, base('calentamiento'))[0];
  assert.ok(m.rollos[0].T_frio > 30 && m.rollos[0].T_frio < 355, `T_frio en la rampa: ${m.rollos[0].T_frio}`);
});

test('ciclo nuevo reinicia el gemelo; fuera de proceso no hay estimaciones; la descarga emite una última y calla', () => {
  const g = new GemeloGateway({ velocidad: V });
  g.estimaciones(T_INICIO, base('carga'));
  const { t } = correr(g, { hastaH: 18 });
  const d1 = g.bases.get('B07').gemelos[0].estado().dosisFrio;
  assert.ok(d1 > 0.01);
  g.lectura({ base: 'B07', variable: 'T_gas_pv', valor: 40, calidad: 'good', t: t + 1000 });
  assert.equal(g.estimaciones(t + 1000, base('carga', 'C-OTRO-B07')).length, 0);
  assert.equal(g.bases.get('B07').gemelos[0].estado().dosisFrio, 0, 'gemelo nuevo del ciclo nuevo');
  // descarga de un ciclo en proceso: una estimación final y luego nada
  const h = new GemeloGateway({ velocidad: V });
  h.estimaciones(T_INICIO, base('carga', 'C-X'));
  const r = correr(h, { hastaH: 5, id: 'C-X' });
  h.lectura({ base: 'B07', variable: 'T_gas_pv', valor: 45, calidad: 'good', t: r.t + 1000 });
  assert.equal(h.estimaciones(r.t + 1000, base('descarga', 'C-X')).length, 1);
  assert.equal(h.estimaciones(r.t + 6000, base('descarga', 'C-X')).length, 0);
});

test('contraste con T_carga del perfilador (rollo 1) y rollos de destino desconocido caen en uso general', () => {
  const g = new GemeloGateway({ velocidad: V });
  g.estimaciones(T_INICIO, base('carga'));
  const { ultima, t } = correr(g, { hastaH: 9 });
  assert.equal(ultima.rollos[0].T_carga, undefined);
  g.lectura({ base: 'B07', variable: 'T_carga', valor: 300, calidad: 'good', t });
  g.lectura({ base: 'B07', variable: 'T_gas_pv', valor: gas(9, paramsMotor[0]), calidad: 'good', t });
  const e = g.estimaciones(t + 1000, base('saturacion'))[0];
  assert.equal(e.rollos[0].T_carga, 300);
  assert.equal(e.rollos[0].dif_T_carga, Math.round((e.rollos[0].T_frio - 300) * 10) / 10);
  assert.equal(e.rollos[1].T_carga, undefined);
  const raro = [{ base: 'B07', horno: 'h2', ciclo: { id: 'C-Z', fase: 'carga', receta, carga: [{ ...carga[0], destino: 'espacial' }] } }];
  const z = new GemeloGateway({ velocidad: V });
  z.estimaciones(T_INICIO, raro);
  z.lectura({ base: 'B07', variable: 'T_gas_pv', valor: 300, calidad: 'good', t: T_INICIO });
  raro[0].ciclo.fase = 'calentamiento';
  z.estimaciones(T_INICIO + 1000, raro);
  raro[0].ciclo.fase = 'saturacion';
  const out = z.estimaciones(T_INICIO + 7000, raro)[0];
  assert.equal(typeof out.rollos[0].p, 'number');
});

test('opciones inválidas', () => {
  assert.throws(() => new GemeloGateway({ velocidad: 0 }), /velocidad/);
  assert.throws(() => new GemeloGateway({ fuenteT: 'T_carga' }), /fuenteT/);
});
