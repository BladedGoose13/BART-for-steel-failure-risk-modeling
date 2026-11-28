// Prueba del motor por pila y del optimizador de la carga, sin navegador
import { HORNOS, PATIO, paraMotor, pila, nombreRollo, carasDe } from '../src/furnace.js';
import { calcular } from '../src/worker.js';
import { optimizarCarga, evaluar, rolloCritico, decision } from '../src/model.js';
const porModelo = Object.fromEntries(PATIO.map((r) => [r.modelo, r]));
const carga = ['cs08', 'if07', 'cs10', 'cs15'].map((m) => porModelo[m]);
console.log('altura de la carga', pila(carga).altura.toFixed(2), 'm');
for (const horno of Object.keys(HORNOS)) {
  for (const receta of [{ Tsat: 680, tSat: 14 }]) {
    const params = paraMotor(carga, horno, receta, 250);
    const t0 = performance.now();
    let sims, barridos, candidatos, tSims;
    calcular(params, (m) => { if (m.tipo === 'sims') { sims = m.sims; tSims = performance.now() - t0; } if (m.tipo === 'barridos') ({ barridos, candidatos } = m); });
    const tMotor = performance.now() - t0;
    const t1 = performance.now();
    const r = optimizarCarga(carga, candidatos, barridos);
    const evs = carga.map((c, k) => evaluar(c, sims[k].dosisFrio, c.sector));
    const k = rolloCritico(evs);
    console.log(`\n${HORNOS[horno].nombre}: motor ${tMotor.toFixed(0)} ms (sims ${tSims.toFixed(0)}), modelo ${(performance.now() - t1).toFixed(0)} ms`);
    console.log(`  t* = ${r.opt.t} h  (P10–P90 ${r.tP10}–${r.tP90})  ventana ${r.ventana}  costo ${r.opt.total.toFixed(1)}  crítico: pos ${k + 1}`);
    carga.forEach((c, i) => {
      const s = sims[i], ev = evs[i], eo = r.opt.evs[i];
      console.log(`  ${i + 1} ${nombreRollo(c).padEnd(18)} h=${carasDe(i, carga.length, HORNOS[horno].h).map((v) => v.toFixed(0)).join('/')}  dosisFrio ${s.dosisFrio.toFixed(2)}  tReq ${ev.tReq.toFixed(2)}  p90@receta ${(100 * ev.p90).toFixed(2)}%  p90@t* ${(100 * eo.p90).toFixed(2)}%  ${decision(eo, c.sector).texto}  ΔTmax ${s.dTmax.toFixed(0)}  tIgual ${s.tIgualacion}`);
    });
  }
}
