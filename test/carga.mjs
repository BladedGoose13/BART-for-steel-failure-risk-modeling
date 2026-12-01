// Prueba del motor por pila y del optimizador de la carga, sin navegador.
// Simulador: física de Paulina (src/fisica/, paraFisica) en cada tipo de horno; los números cambiaron respecto de v0.3
// (otra λr, otro h por cara, otra curva del gas): ver docs/BITACORA.md, noche 2026-12-01, N4.
import { HORNOS, PATIO, paraMotor, pila, nombreRollo } from '../src/furnace.js';
import { paraFisica, erroresRollo } from '../src/fisica/simulacion.js';
import { calcular } from '../src/worker.js';
import { optimizarCarga, evaluar, rolloCritico, decision } from '../src/model.js';
const porModelo = Object.fromEntries(PATIO.map((r) => [r.modelo, r]));
const carga = ['cs08', 'if07', 'cs10', 'cs15'].map((m) => porModelo[m]);
console.log('altura de la carga', pila(carga).altura.toFixed(2), 'm');
const fuera = PATIO.filter((r) => erroresRollo(r).length);
if (fuera.length) { console.error('FALLA: rollos del patio fuera de los rangos de Ternium:', fuera.map((r) => `${r.modelo}: ${erroresRollo(r).join('; ')}`)); process.exit(1); }
for (const horno of Object.keys(HORNOS)) {
  for (const receta of [{ Tsat: 670, tSat: 8 }]) {
    const params = paraFisica(carga, HORNOS[horno], receta);
    const t0 = performance.now();
    let sims, barridos, candidatos, tSims;
    calcular(params, (m) => { if (m.tipo === 'sims') { sims = m.sims; tSims = performance.now() - t0; } if (m.tipo === 'barridos') ({ barridos, candidatos } = m); });
    const tMotor = performance.now() - t0;
    const t1 = performance.now();
    const r = optimizarCarga(carga, candidatos, barridos);
    const evs = carga.map((c, k) => evaluar(c, sims[k].dosisFrio, c.sector));
    const k = rolloCritico(evs);
    console.log(`\n${HORNOS[horno].nombre} (h_ref ${HORNOS[horno].hRefLat}, t_cal ${params[0].tRampa} h): motor ${tMotor.toFixed(0)} ms (sims ${tSims.toFixed(0)}), modelo ${(performance.now() - t1).toFixed(0)} ms`);
    console.log(`  t* = ${r.opt.t} h  (P10–P90 ${r.tP10}–${r.tP90})  ventana ${r.ventana}  costo ${r.opt.total.toFixed(1)}  crítico: pos ${k + 1}`);
    carga.forEach((c, i) => {
      const s = sims[i], ev = evs[i], eo = r.opt.evs[i];
      console.log(`  ${i + 1} ${nombreRollo(c).padEnd(18)} h=${params[i].hCaras.map((v) => v.toFixed(0)).join('/')}  dosisFrio ${s.dosisFrio.toFixed(2)}  tReq ${ev.tReq.toFixed(2)}  p90@receta ${(100 * ev.p90).toFixed(2)}%  p90@t* ${(100 * eo.p90).toFixed(2)}%  ${decision(eo, c.sector).texto}  ΔTmax ${s.dTmax.toFixed(0)}  tIgual ${s.tIgualacion}`);
      if (!(s.dosisFrio > 0) || s.fisica !== 'paulina') { console.error('FALLA: el simulador no usa la física de Paulina'); process.exit(1); }
    });
  }
}

// Gemelo incremental (motor v0.3 del modo En vivo) vs simular(): misma T del gas que la receta -> punto frío con error < 1 °C
{
  const { simular, crearGemelo, gas } = await import('../src/engine.js');
  const params = paraMotor(carga, Object.keys(HORNOS)[0], { Tsat: 680, tSat: 14 }, 250);
  const p0 = params[0], s = simular(p0), gem = crearGemelo(p0);
  const dt = 60; let t = 0, errMax = 0;
  for (let c = 1; c < s.nCuadros; c++) {

    while (t < c * s.dtCuadro * 3600 - 1e-6) { gem.avanzar(dt, gas((t + dt / 2) / 3600, p0)); t += dt; }
    errMax = Math.max(errMax, Math.abs(gem.T[s.frio.k] - s.frio.T[c]));
  }
  const errD = Math.abs(gem.estado().dosisFrio - s.dosisFrio) / s.dosisFrio;
  console.log(`\ngemelo vs simular: error máx T frío ${errMax.toFixed(3)} °C, dosis ${(100 * errD).toFixed(2)}%`);
  if (!(errMax < 1)) { console.error('FALLA: gemelo difiere de simular() en el punto frío'); process.exit(1); }
}
