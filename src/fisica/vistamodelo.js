// Cálculos de la vista Modelo (docs/14_pestana_modelo.md) con la traducción JS de Paulina. Corre en el worker.
// - «antes»: la carga de referencia del notebook en su acomodo de partida con la práctica actual (celda 20).
// - «después»: el acomodo óptimo con la receta ejecutada con potencia real (celda 50: mismas curvas, recalculadas aquí).
// - «curvaFrio»: el punto frío de cada rollo (acomodo de partida) con la práctica y con la receta (lado derecho de
//   figura_recetas).
// Los campos van en el orden de numpy (i·Nz + j), cuadros cada dtCuadro h, sin recortar el paso (no alteran el resultado).
import { Rollo, simularRollo, hDeLaPila, curvaGas } from './modelo.js';
import { T_SAT } from './constantes.js';
import { rolloDeApp, curvaDe } from './simulacion.js';

const MALLA = { Nr: 24, Nz: 16 };

function submuestrear(h, n = 360) {
  const L = h.t.length, paso = Math.max(1, Math.floor(L / n)), idx = [];
  for (let i = 0; i < L; i += paso) idx.push(i);
  if (idx[idx.length - 1] !== L - 1) idx.push(L - 1);
  const f = (a) => Float32Array.from(idx, (i) => a[i]);
  return { t: f(h.t), frio: f(h.frio), caliente: f(h.caliente) };
}

/** Simula una pila con cuadros para animar. rollos: [Rollo] de abajo hacia arriba; caras: hDeLaPila. */
export function pilaConCuadros(rollos, t, Tg, caras, { dtCuadro = 0.25 } = {}) {
  const { Nr, Nz } = MALLA, N = Nr * Nz;
  const salida = rollos.map((r, k) => {
    const s = simularRollo(r, t, Tg, caras[k], { Nr, Nz, cuadrosCada: dtCuadro });
    const nF = s.cuadros.t.length, T = new Float32Array(nF * N);
    s.cuadros.T.forEach((f, i) => T.set(f, i * N));
    return { id: r.id, r1: r.r1, r2: r.r2, ancho: r.ancho, Nr, Nz, nF, T, iFrio: s.iFrio, dosis: s.dosis, TFrioMax: s.TFrioMax, spreadMax: s.spreadMax, hist: submuestrear(s.hist) };
  });
  const nF = Math.min(...salida.map((s) => s.nF));
  const tg = Float32Array.from({ length: nF }, (_, i) => { const x = i * dtCuadro; let j = 0; while (j < t.length - 2 && t[j + 1] < x) j++; const w = Math.max(0, Math.min(1, (x - t[j]) / (t[j + 1] - t[j]))); return Tg[j] + w * (Tg[j + 1] - Tg[j]); });
  return { rollos: salida, nF, dtCuadro, tFin: t[t.length - 1], Tg: tg, gas: { t: Float32Array.from(t.filter((_, i) => i % 5 === 0 || i === t.length - 1)), Tg: Float32Array.from(Tg.filter((_, i) => i % 5 === 0 || i === Tg.length - 1)) } };
}

const rolloRef = (c) => new Rollo(c.id, c.espesor_mm / 1000, c.ancho_mm / 1000, c.peso_kg, (c.espesor_mm / 1000) / (1 - c.reduccion_pct / 100), { validar: false });

/** La carga de referencia del notebook: antes, después y el punto frío con cada curva. ref = optimizacion_referencia.json */
export function calcularReferencia(ref) {
  const rollos = ref.carga.map(rolloRef);
  const n = rollos.length, caras = hDeLaPila(n, ref.h_ref_lat);
  const p = ref.practica, cg = curvaGas(T_SAT, p.t_sat_h, p.t_cal_h, p.t_enf_h);
  const antes = pilaConCuadros(rollos, cg.t, cg.Tg, caras);
  const ce = ref.receta_potencia.curva_exacta;
  const despues = pilaConCuadros(ref.orden_opt.map((i) => rollos[i]), ce.t, ce.Tg, caras);
  const conReceta = rollos.map((r, k) => submuestrear(simularRollo(r, ce.t, ce.Tg, caras[k], { ...MALLA }).hist));
  return { antes, despues, curvaFrio: { practica: antes.rollos.map((s) => s.hist), receta: conReceta } };
}

/** La carga del simulador (solo Mapas de calor): params de paraFisica. */
export function calcularSimulador(params) {
  if (!params.length) return null;
  const rollos = params.map((p, k) => { const r = rolloDeApp(p, `${k + 1}`); return r; });
  const { t, Tg } = curvaDe(params[0]);
  return { antes: pilaConCuadros(rollos, t, Tg, params.map((p) => p.caras)) };
}
