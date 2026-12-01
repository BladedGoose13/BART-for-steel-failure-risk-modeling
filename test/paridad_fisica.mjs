// Paridad numérica de la traducción JS (src/fisica/) contra el Python de Paulina (docs/12_codigo_real.md §4).
// Referencias: test/referencia/notebook.json (el notebook ejecutado tal cual) y test/referencia/pilas.json (pilas de
// prueba con fisica/). Se exige: dosis del punto frío ≤ 0.5 % relativo, campo T ≤ 0.5 °C en cada corte, misma posición
// del punto frío y mismo ciclo. Regenerar las referencias: python tools/referencia_fisica.py
import { readFileSync } from 'node:fs';
import { Rollo, simularRollo, simularPila, curvaGas, hDeLaPila, tCalDeLaPila, repartoCaudal, hCanal, lambdaR } from '../src/fisica/modelo.js';
import { barrerSaturacion } from '../src/fisica/simulacion.js';
import { T_SAT, K0 } from '../src/fisica/constantes.js';

const leer = (r) => JSON.parse(readFileSync(new URL(r, import.meta.url), 'utf8'));
const NB = leer('./referencia/notebook.json'), PILAS = leer('./referencia/pilas.json');
const TOL_D = 0.005, TOL_T = 0.5;
const fallas = [];
const peor = { dosis: 0, T: 0, dosisCaso: '', TCaso: '' };
let comparaciones = 0, sims = 0;
const t0 = performance.now();

const rolloDe = (j) => new Rollo(j.id, j.espesor, j.ancho, j.peso, j.espesor_entrada, { validar: false });
const relErr = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-12);

function comparar(caso, s, r, Nz) {
  comparaciones++;
  const e = relErr(s.dosis, r.dosis);
  if (e > peor.dosis) { peor.dosis = e; peor.dosisCaso = caso; }
  if (e > TOL_D) fallas.push(`${caso}: dosis ${s.dosis.toFixed(5)} vs ${r.dosis} (${(100 * e).toFixed(3)} %)`);
  if (s.iFrio[0] !== r.i_frio[0] || s.iFrio[1] !== r.i_frio[1]) fallas.push(`${caso}: punto frío en ${s.iFrio} vs ${r.i_frio}`);
  const campos = [['final', s.T, r.T_final]];
  if (r.cortes) for (const [k, v] of Object.entries(r.cortes)) campos.push([`corte ${k} h`, s.cortes.get(+k), v]);
  for (const [nom, js, py] of campos) {
    if (!js) { fallas.push(`${caso}: falta el ${nom}`); continue; }
    let m = 0;
    py.forEach((fila, i) => fila.forEach((v, j) => { m = Math.max(m, Math.abs(js[i * Nz + j] - v)); }));
    if (m > peor.T) { peor.T = m; peor.TCaso = `${caso} · ${nom}`; }
    if (m > TOL_T) fallas.push(`${caso}: ${nom} difiere ${m.toFixed(3)} °C`);
  }
  if (r.dosis_frio) for (const [k, v] of Object.entries(r.dosis_frio)) {
    const d = s.dosisFrio.get(+k);
    if (relErr(d, v) > TOL_D && Math.abs(d - v) > 1e-4) fallas.push(`${caso}: dosis del punto frío a ${k} h ${d} vs ${v}`);
  }
  for (const [nom, a, b] of [['T frío máx', s.TFrioMax, r.T_frio_max], ['ΔT máx', s.spreadMax, r.spread_max]]) {
    if (Math.abs(a - b) > TOL_T) fallas.push(`${caso}: ${nom} ${a.toFixed(2)} vs ${b}`);
  }
}

// ── piezas sueltas (celdas 10 y 12) ──
const rc = repartoCaudal(4);
const tabla1 = [100, 79.8, 65.2, 54.3], placas = [20.2, 14.6, 10.9, 54.3];
rc.anular.forEach((v, k) => { if (Math.abs(100 * v - tabla1[k]) > 0.05) fallas.push(`reparto anular ${k}: ${100 * v}`); });
rc.placa.forEach((v, k) => { if (Math.abs(100 * v - placas[k]) > 0.05) fallas.push(`reparto placa ${k}: ${100 * v}`); });
const hEsperado = [[90.0, 30.0, 108.0], [75.2, 23.2, 30.0], [63.9, 18.3, 23.2], [55.2, 66.3, 18.3]];   // celda 12
hDeLaPila(4).forEach((caras, k) => {
  const v = caras.map(([f, hr]) => hCanal(f, T_SAT + K0, hr));
  [v[0], v[2], v[3]].forEach((x, q) => { if (Math.abs(x - hEsperado[k][q]) > 0.05) fallas.push(`h de la pila pos ${k + 1}: ${x.toFixed(2)} vs ${hEsperado[k][q]}`); });
});
[[0.4e-3, 10.3], [0.8e-3, 15.3], [1.5e-3, 20.1], [3.0e-3, 24.9]].forEach(([S, esperado]) => {   // celda 10
  const ly = lambdaR(600, S, 600 + K0);
  if (Math.abs(ly - esperado) > 0.05) fallas.push(`λr(600 °C, ${S * 1e3} mm) = ${ly.toFixed(2)} vs ${esperado}`);
});

// ── 1. la carga del notebook (celda 20) ──
const B = NB.base, rollosB = B.rollos.map(rolloDe);
B.rollos.forEach((j, k) => { if (Math.abs(rollosB[k].r2 - j.r2) > 1e-12) fallas.push(`r2 del rollo ${j.id}`); });
const masa = rollosB.reduce((s, r) => s + r.peso, 0);
if (tCalDeLaPila(masa, B.T_sat) !== B.t_cal_h) fallas.push(`t_cal ${tCalDeLaPila(masa, B.T_sat)} vs ${B.t_cal_h}`);
const cg = curvaGas(B.T_sat, B.t_sat_h, B.t_cal_h, B.t_enf_h);
if (cg.t.length !== B.curva.t.length) fallas.push(`curva del gas: ${cg.t.length} puntos vs ${B.curva.t.length}`);
else {
  let m = 0, mt = 0;
  cg.Tg.forEach((v, i) => { m = Math.max(m, Math.abs(v - B.curva.Tg[i])); mt = Math.max(mt, Math.abs(cg.t[i] - B.curva.t[i])); });
  if (m > 1e-9 || mt > 1e-9) fallas.push(`curva del gas difiere ${m} °C / ${mt} h`);
}
const pb = simularPila(rollosB, { t_sat_h: B.t_sat_h, t_cal_h: B.t_cal_h, t_enf_h: B.t_enf_h, T_sat: B.T_sat, h_ref_lat: B.h_ref_lat, Nr: B.Nr, Nz: B.Nz, instantes: B.instantes });
sims += 4;
if (Math.abs(pb.t_h.at(-1) - 34.25) > 1e-9) fallas.push(`ciclo ${pb.t_h.at(-1)} vs 34.25`);
pb.resultados.forEach((s, k) => comparar(`notebook ${B.rollos[k].id}`, s, B.resultados[k], B.Nz));
const dosisBase = pb.resultados.map((s) => s.dosis);
const esperadoNb = [0.754, 0.382, 0.711, 0.566];
dosisBase.forEach((d, k) => { if (Math.abs(d - esperadoNb[k]) > 0.0006) fallas.push(`dosis impresa ${k + 1}#: ${d.toFixed(4)} vs ${esperadoNb[k]}`); });
const razon = Math.max(...dosisBase) / Math.min(...dosisBase);
if (Math.abs(razon - 1.97) > 0.006) fallas.push(`razón ${razon.toFixed(3)} vs 1.97`);

// ── 2. acomodo óptimo con la receta con potencia real (celda 50) ──
const O = NB.opt, pilaOpt = O.orden_opt.map((i) => rollosB[i]), carasOpt = hDeLaPila(4);
O.res_opt.forEach((r, k) => {
  const s = simularRollo(pilaOpt[k], O.curva_lim.t, O.curva_lim.Tg, carasOpt[k], { Nr: 24, Nz: 16, instantes: O.instantes_opt });
  sims++; comparar(`acomodo óptimo pos ${k + 1}`, s, r, 16);
});

// ── 3. matriz de dosis del orden (celda 45, malla 16x12, receta por tramos) ──
let peorM = 0;
const carasM = hDeLaPila(4);
for (let i = 0; i < 4; i++) for (let p = 0; p < 4; p++) {
  const d = simularRollo(rollosB[i], O.curva_rec.t, O.curva_rec.Tg, carasM[p], { Nr: O.Nr, Nz: O.Nz, historia: false }).dosis;
  sims++; const e = relErr(d, O.M[i][p]); peorM = Math.max(peorM, e);
  if (e > TOL_D) fallas.push(`M[${i}][${p}] ${d.toFixed(5)} vs ${O.M[i][p]}`);
}
peor.dosis = Math.max(peor.dosis, peorM);

// ── 4. pilas de prueba (rollos de ejemplo) ──
for (const c of PILAS.casos) {
  const a = c.args;
  const res = simularPila(c.rollos.map(rolloDe), { t_sat_h: a.t_sat_h, t_cal_h: a.t_cal_h, t_enf_h: a.t_enf_h, T_sat: a.T_sat, h_ref_lat: a.h_ref_lat, Nr: a.Nr, Nz: a.Nz, instantes: c.instantes });
  sims += c.rollos.length;
  if (res.t_cal_h !== c.t_cal_h) fallas.push(`${c.nombre}: t_cal ${res.t_cal_h} vs ${c.t_cal_h}`);
  if (Math.abs(res.t_h.at(-1) - c.curva.t_fin) > 1e-9) fallas.push(`${c.nombre}: ciclo ${res.t_h.at(-1)} vs ${c.curva.t_fin}`);
  res.resultados.forEach((s, k) => comparar(`${c.nombre} · ${c.rollos[k].id}`, s, c.resultados[k], a.Nz));
}

// ── 5. sensibilidad a h de la celda 29 (malla 20x14) ──
const S = PILAS.sensibilidad_20x14, rollosS = S.rollos.map(rolloDe);
for (const c of S.casos) {
  const res = simularPila(rollosS, { t_sat_h: 8.0, h_ref_lat: c.h, Nr: 20, Nz: 14, historia: false });
  sims += 4;
  res.resultados.forEach((s, k) => {
    const e = relErr(s.dosis, c.dosis[k]); peor.dosis = Math.max(peor.dosis, e);
    if (e > TOL_D) fallas.push(`sensibilidad h ${c.h} rollo ${k + 1}: ${s.dosis.toFixed(5)} vs ${c.dosis[k]}`);
  });
}

// ── 6. el barrido de saturación (bifurcar el enfriamiento) contra la simulación completa ──
let peorBarrido = 0;
const pApp = (r, k) => ({ espesor: r.espesor * 1e3, ancho: r.ancho * 1e3, peso: r.peso / 1e3, reduccion: 100 * (1 - r.espesor / r.espesor_entrada), diamInt: 508,
  Tsat: B.T_sat, tSat: 8, tRampa: B.t_cal_h, tEnf: 8, caras: hDeLaPila(4)[k] });
const candidatos = [4, 8, 12.5];
for (const k of [1, 3]) {
  const p = pApp(rollosB[k], k);
  const barr = barrerSaturacion(p, candidatos);
  candidatos.forEach((c, n) => {
    const cc = curvaGas(B.T_sat, c, B.t_cal_h, 8);
    const ref = simularRollo(new Rollo('x', p.espesor / 1000, p.ancho / 1000, p.peso * 1000, null, { validar: false }), cc.t, cc.Tg, p.caras, { Nr: 16, Nz: 12, historia: false }).dosis;
    const e = relErr(barr[n], ref); peorBarrido = Math.max(peorBarrido, e);
    if (e > TOL_D) fallas.push(`barrido rollo ${k + 1}, t_sat ${c} h: ${barr[n].toFixed(5)} vs completa ${ref.toFixed(5)}`);
  });
}

const ms = performance.now() - t0;
console.log(`paridad física: ${comparaciones} rollos comparados (${sims} simulaciones JS, ${(ms / 1000).toFixed(1)} s)`);
console.log(`  peor error de dosis ${(100 * peor.dosis).toFixed(4)} % (${peor.dosisCaso || 'matriz/sensibilidad'}) · peor campo T ${peor.T.toFixed(4)} °C (${peor.TCaso})`);
console.log(`  matriz 4×4 peor ${(100 * peorM).toFixed(4)} % · barrido vs simulación completa peor ${(100 * peorBarrido).toFixed(4)} %`);
console.log(`  notebook: dosis ${dosisBase.map((d) => d.toFixed(3)).join(' · ')} · razón ${razon.toFixed(2)}× · ciclo ${pb.t_h.at(-1)} h`);
if (fallas.length) { for (const f of fallas) console.error(`FALLA ${f}`); process.exit(1); }
console.log('paridad física: ok');
