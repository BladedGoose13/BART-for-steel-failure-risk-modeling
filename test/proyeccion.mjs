// Proyección del 3D en vivo SIN salto en «ahora» (Node, sin navegador). Después de «ahora» la app corre el motor desde el
// último cuadro del gemelo (src/campovivo.js estadoInicialDe → src/engine.js simular(p, { inicial })), en el worker
// (src/worker.js calcular con `iniciales`), y sigue con la receta planeada. Aquí:
//   (a) con el ventilador detenido, el último cuadro medido (8 × 8 del gateway) y el primer cuadro proyectado (18 × 18 del
//       motor) dibujan el mismo campo salvo el error de interpolación, con una cota calculada (abajo);
//   (b) la prueba es significativa: sin la corrección (modelo con la receta desde t = 0) el salto excede esa cota;
//   (c) la caché del worker distingue el estado inicial y, sin campo del gemelo, todo sigue como antes.
//
// ---- Cota del salto (por qué la tolerancia es la que es) ----
// La escena dibuja el campo como textura con filtro LINEAR y CLAMP_TO_EDGE: la superficie es la interpolación bilineal entre
// centros de celda, constante fuera del primer/último centro (remuestrear() hace exactamente eso). Sea f8 la superficie del
// último cuadro del gemelo (rejilla 8 × 8) y f18 la del primer cuadro proyectado: f18 toma f8 en los centros 18 × 18 y la
// interpola. El salto se mide en los 64 centros de la rejilla del gemelo (sus datos), donde f8 vale exactamente lo medido.
// En una dirección (unidades de celda 8: Δ8 = 1, Δ18 = 8/18), f8 es lineal a trozos con quiebres solo en los centros 8; entre
// dos nodos 18 consecutivos (separación h = 8/18 < 1) cae a lo más un quiebre x0, y el error de la interpolación lineal en x0 es
//   (x0 − a)(b − x0)/h · |Δpendiente| ≤ h/4 · |δ²f| = |δ²f| / 9,
// con δ²f = f[i+1] − 2 f[i] + f[i−1] la segunda diferencia (en los bordes, con la celda fantasma igual a la del borde, que es
// lo que da el CLAMP). En 2D la interpolación es producto tensorial: I_r I_z f − f = I_r (I_z f − f) + (I_r f − f), así que
//   |salto(i, j)| ≤ ( |δ²_r f(i, j)| + max_{i' = i−1..i+1} |δ²_z f(i', j)| ) / 9 + redondeo,
// donde el máximo en i' cubre las columnas que mezclan los nodos 18 vecinos, y el redondeo es el del estado inicial (T a
// 0.01 °C → ±0.005; dosis a 5 cifras). La cota es por celda: grande donde el campo tiene curvatura fuerte (bordes que se
// calientan) y casi cero en el núcleo. El paso de tiempo no entra: el primer cuadro proyectado ES el estado inicial (t0 = tFin).
import assert from 'node:assert/strict';
import { GemeloGateway } from '../gateway/src/gemelo.js';
import { gas, simular } from '../src/engine.js';
import { PATIO, paraMotor } from '../src/furnace.js';
import { fusionarCampo, vivoPorRollo, remuestrear, estadoInicialDe, paramsProyeccion } from '../src/campovivo.js';
import { rollosDeCarga } from '../src/vivo.js';
import { calcular } from '../src/worker.js';

const pick = (r) => ({ familia: r.familia, espesor: r.espesor, ancho: r.ancho, peso: r.peso, reduccion: r.reduccion });
const carga = [{ posicion: 1, rollo: 'M1', ...pick(PATIO[0]), destino: 'general' }, { posicion: 2, rollo: 'M2', ...pick(PATIO[2]), destino: 'general' }];
const receta = { Tsat: 680, tSat: 14 }, horno = 'pesqueria', Q = 250;
const rollos = rollosDeCarga(carga, horno);                        // los de la app (ids v1, v2), como en el modo en vivo
const params = paraMotor(rollos, horno, receta, Q);                 // los mismos parámetros que useMotor
const pGas = params[0];
const T0 = Date.parse('2026-11-28T09:00:00Z');
const ciclo = (fase) => [{ base: 'B07', horno, ciclo: { id: 'C-1', fase, receta, carga } }];

// Gemelo del gateway: T del gas = la curva planeada (medida buena), ventilador nominal hasta 2.5 h y detenido después
function correrGemelo(paradaH, hastaH) {
  const g = new GemeloGateway({ velocidad: 60 });
  g.estimaciones(T0, ciclo('carga'));
  let t = T0;
  for (let h = 0; h < hastaH - 1e-9; h += 5 * 60 / 3600) {
    t += 5000;
    g.lectura({ base: 'B07', variable: 'T_gas_pv', valor: gas(h, pGas), calidad: 'good', t });
    g.lectura({ base: 'B07', variable: 'T_campana_int', valor: gas(h, pGas), calidad: 'good', t });
    g.lectura({ base: 'B07', variable: 'vent_rpm', valor: h < paradaH ? 1480 : 0, calidad: 'good', t });
    g.estimaciones(t, ciclo(h < 7 ? 'calentamiento' : 'saturacion'));
  }
  return fusionarCampo(null, g.campo('B07', { historia: true }), Date.now());
}
const campo = correrGemelo(2.5, 5.5);
assert.ok(campo.factor_h < 1, `el último cuadro trae el ventilador detenido (factor_h ${campo.factor_h})`);
const porRollo = vivoPorRollo(campo, rollos);
assert.deepEqual(Object.keys(porRollo), ['v1', 'v2']);

// Segunda diferencia con celda fantasma = la del borde (CLAMP)
function cota(f, Nr, Nz, extra) {
  const v = (i, j) => f[Math.max(0, Math.min(Nz - 1, j)) * Nr + Math.max(0, Math.min(Nr - 1, i))];
  const d2r = (i, j) => Math.abs(v(i + 1, j) - 2 * v(i, j) + v(i - 1, j));
  const d2z = (i, j) => Math.abs(v(i, j + 1) - 2 * v(i, j) + v(i, j - 1));
  return Array.from({ length: Nr * Nz }, (_, k) => {
    const i = k % Nr, j = (k / Nr) | 0;
    return (d2r(i, j) + Math.max(d2z(i - 1, j), d2z(i, j), d2z(i + 1, j))) / 9 + extra(f[k]);
  });
}
const maximo = (a) => a.reduce((m, x) => Math.max(m, x), -Infinity);
const n1 = (x) => x.toFixed(1);

const pProy = paramsProyeccion(params, campo.factor_h);
const sinCorreccion = params.map((p) => simular(p));               // lo de antes: modelo con la receta desde t = 0, h nominal
let peorSaltoT = 0, peorCotaT = 0, peorSinT = 0;
for (const [k, r] of rollos.entries()) {
  const rv = porRollo[r.id], N8 = rv.N, f = rv.n - 1;
  const medT = rv.T.subarray(f * N8, (f + 1) * N8), medD = rv.D.subarray(f * N8, (f + 1) * N8);
  const ini = estadoInicialDe(rv, 18, 18);
  assert.equal(ini.t, Math.round(rv.tFin * 1e4) / 1e4, 'la proyección arranca en «ahora» (el último cuadro del gemelo)');
  const s = simular(pProy[k], { inicial: ini });
  assert.ok(Math.abs(s.t0 - rv.tFin) < 1e-3 && Math.abs(s.tiempos[0] - rv.tFin) < 1e-3, 'el primer cuadro proyectado es el de «ahora»');
  // (a) salto en los centros del gemelo: primer cuadro proyectado (18 × 18) muestreado donde están los datos medidos
  const proy18T = s.cuadrosT.subarray(0, s.N), proy18D = s.cuadrosD.subarray(0, s.N);
  const enMedidoT = remuestrear(proy18T, s.Nr, s.Nz, rv.Nr, rv.Nz), enMedidoD = remuestrear(proy18D, s.Nr, s.Nz, rv.Nr, rv.Nz);
  const saltoT = Array.from(medT, (x, c) => Math.abs(enMedidoT[c] - x)), saltoD = Array.from(medD, (x, c) => Math.abs(enMedidoD[c] - x));
  const cotaT = cota(medT, rv.Nr, rv.Nz, () => 0.005 + 1e-4), cotaD = cota(medD, rv.Nr, rv.Nz, (x) => 1e-4 * Math.abs(x) + 1e-6);
  saltoT.forEach((x, c) => assert.ok(x <= cotaT[c], `${r.id} celda ${c}: salto de T ${x.toFixed(3)} °C > cota ${cotaT[c].toFixed(3)} °C`));
  saltoD.forEach((x, c) => assert.ok(x <= cotaD[c], `${r.id} celda ${c}: salto de dosis ${x.toExponential(2)} > cota ${cotaD[c].toExponential(2)} h-eq`));
  // Y en los centros del motor la proyección es exactamente la superficie del gemelo (salvo el redondeo a 0.01 °C)
  const gem18 = remuestrear(medT, rv.Nr, rv.Nz, s.Nr, s.Nz);
  assert.ok(maximo(Array.from(proy18T, (x, c) => Math.abs(x - gem18[c]))) <= 0.006, `${r.id}: en la rejilla del motor el primer cuadro es el del gemelo`);
  // (b) sin la corrección: el modelo con la receta en el mismo instante, en los mismos centros
  const sc = sinCorreccion[k], fr = Math.min(sc.nCuadros - 1, rv.tFin / sc.dtCuadro), a = Math.floor(fr), b = Math.min(sc.nCuadros - 1, a + 1), w = fr - a;
  const modelo18 = Float64Array.from({ length: sc.N }, (_, c) => sc.cuadrosT[a * sc.N + c] * (1 - w) + sc.cuadrosT[b * sc.N + c] * w);
  const enMedidoSin = remuestrear(modelo18, sc.Nr, sc.Nz, rv.Nr, rv.Nz);
  const saltoSin = Array.from(medT, (x, c) => Math.abs(enMedidoSin[c] - x));
  console.log(`  ${r.id}: salto en «ahora» ${n1(maximo(saltoT))} °C (cota por celda, máx. ${n1(maximo(cotaT))} °C) · sin la corrección ${n1(maximo(saltoSin))} °C`);
  peorSaltoT = Math.max(peorSaltoT, maximo(saltoT)); peorCotaT = Math.max(peorCotaT, maximo(cotaT)); peorSinT = Math.max(peorSinT, maximo(saltoSin));
  assert.ok(maximo(saltoSin) > maximo(cotaT), `${r.id}: sin la corrección el salto (${n1(maximo(saltoSin))} °C) debe exceder la cota (${n1(maximo(cotaT))} °C)`);
  assert.ok(saltoSin.filter((x, c) => x > cotaT[c]).length >= N8 / 2, `${r.id}: sin la corrección más de la mitad de las celdas salta más que su cota`);
  // la proyección sigue con la receta: se sigue calentando y la dosis no baja
  assert.ok(s.cuadrosT[s.N * 4] > proy18T[0] && maximo(Array.from(proy18D, (x, c) => x - s.cuadrosD[s.N * 4 + c])) <= 1e-9);
}
console.log(`  peor salto ${n1(peorSaltoT)} °C ≤ cota ${n1(peorCotaT)} °C; sin la corrección ${n1(peorSinT)} °C`);

// (c) Caché del worker: el estado inicial va en la clave; sin estado, la misma simulación de siempre
const recoger = (rs, opc) => { let sims = null; calcular(rs, (m) => { if (m.tipo === 'sims') sims = m.sims; }, { soloSims: true, ...opc }); return sims; };
const ini1 = estadoInicialDe(porRollo.v1, 18, 18), ini2 = { ...ini1, T: ini1.T.map((x) => x + 1) };
const [x1] = recoger([pProy[0]], { iniciales: [ini1] }), [x2] = recoger([pProy[0]], { iniciales: [ini1] }), [x3] = recoger([pProy[0]], { iniciales: [ini2] });
assert.equal(x1, x2, 'mismo estado: la caché lo reusa');
assert.notEqual(x1, x3, 'otro estado: otra simulación');
const [y1] = recoger([params[0]]), [y2] = recoger([params[0]], { iniciales: [null] });
assert.equal(y1, y2, 'sin estado inicial (demo, repetición o sin campo): la clave y la simulación son las de antes');
assert.equal(y1.t0, 0); assert.equal(y1.tiempos[0], 0);
assert.equal(estadoInicialDe(undefined), null, 'un rollo sin campo del gemelo no tiene estado inicial');
assert.throws(() => simular(params[0], { inicial: { t: 1, T: [1, 2], D: [0, 0] } }), /estado inicial/);
console.log('proyeccion: ok');
