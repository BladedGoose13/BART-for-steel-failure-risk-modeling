// Genera src/modelo_tabla_ejemplo.json a partir del modelo demo (solo para probar el formato de la tabla del BART).
import { writeFileSync } from 'node:fs';
import { FAMILIAS, predecir, configurarModelo } from '../src/model.js';
configurarModelo({ tipo: 'demo' });
const ejes = { dosis: [0.2, 0.3, 0.6, 1.2, 2, 3.5, 6, 8], espesor: [0.5, 0.8, 1.2, 2], reduccion: [50, 60, 70, 85] };
const paso = 20, r2 = (x) => Math.round(x * 100) / 100;
const familias = {};
for (const f of Object.keys(FAMILIAS)) {
  familias[f] = { mu: ejes.dosis.map((d) => ejes.espesor.map((e) => ejes.reduccion.map((r) => {
    const { mu } = predecir({ familia: f, espesor: e, reduccion: r }, d);
    return mu.map((m) => m.filter((_, i) => i % paso === 0).map(r2));
  }))) };
}
const tabla = { ejemplo: true, nota: 'EJEMPLO generado del modelo demo; se reemplaza por la exportación del BART (notebook).', version: 1, propiedades: ['ys', 'uts', 'el'], sigma: [2.6, 2.4, 1.9], ejes, familias };
writeFileSync(new URL('../src/modelo_tabla_ejemplo.json', import.meta.url), JSON.stringify(tabla));
