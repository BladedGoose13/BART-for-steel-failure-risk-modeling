// Pruebas del modo en vivo del Horno 3D (lógica pura, sin navegador): carga de la base → rollos del motor y tiempo transcurrido.
import assert from 'node:assert/strict';
import { rollosDeCarga, tProcesoDe, idRolloVivo, posicionDeId, criticoDe } from '../src/vivo.js';
import { HORNOS, DIAM_INT_MM, pila } from '../src/furnace.js';

const carga = [
  { posicion: 2, rollo: 'M200002', familia: 'IF', espesor: 0.7, ancho: 1070, peso: 18, reduccion: 75, destino: 'automotriz' },
  { posicion: 1, rollo: 'M200001', familia: 'CS', espesor: 0.8, ancho: 1270, peso: 22, reduccion: 65, destino: 'general' },
  { posicion: 3, rollo: 'M200003', familia: 'XX', espesor: 1.1, ancho: 1000, peso: 20, reduccion: 60, destino: 'inexistente' },
];
const rs = rollosDeCarga(carga, 'pesqueria');
assert.deepEqual(rs.map((r) => r.posicion), [1, 2, 3], 'de abajo hacia arriba, por posición');
assert.deepEqual(rs.map((r) => r.id), ['v1', 'v2', 'v3']);
assert.ok(rs.every((r) => r.diamInt === DIAM_INT_MM) && DIAM_INT_MM === 1016, 'Ø interior de la app (1016 mm, decisión de Max) para todos los rollos');
assert.equal(rs[2].sector, 'general', 'un destino desconocido cae a «general»');
assert.equal(posicionDeId(idRolloVivo(3)), 3);
assert.equal(posicionDeId('r3'), null);
assert.equal(posicionDeId(null), null);

// No caben más de 4 rollos ni más alto que el horno: se descartan los de arriba
const muchos = Array.from({ length: 6 }, (_, i) => ({ posicion: i + 1, rollo: `M${i}`, familia: 'CS', espesor: 0.8, ancho: 1500, peso: 20, reduccion: 65, destino: 'general' }));
const cab = rollosDeCarga(muchos, 'pesqueria');
assert.ok(cab.length <= 4 && pila(cab).altura <= HORNOS.pesqueria.alturaMax + 1e-6, `la pila cabe en el horno (${cab.length} rollos, ${pila(cab).altura.toFixed(2)} m)`);
assert.deepEqual(rollosDeCarga([], 'pesqueria'), []);

// Tiempo de proceso: tRampa + (ahora − inicio de la saturación); 0 antes de calentar
const iniSat = Date.parse('2026-11-28T16:30:00Z'), plan = { inicio_ciclo: '2026-11-28T09:00:00Z', inicio_saturacion: new Date(iniSat).toISOString(), fin_saturacion: '2026-11-29T06:30:00Z' };
assert.ok(Math.abs(tProcesoDe(plan, 'pesqueria', iniSat) - HORNOS.pesqueria.tRampa) < 1e-9, 'al empezar la saturación ya pasó la rampa');
assert.ok(Math.abs(tProcesoDe(plan, 'pesqueria', iniSat + 3 * 3.6e6) - (HORNOS.pesqueria.tRampa + 3)) < 1e-9, '3 h después de iniciar la saturación');
assert.equal(tProcesoDe(plan, 'pesqueria', iniSat - 20 * 3.6e6), 0, 'en la fase de carga el tiempo es 0');
assert.equal(tProcesoDe(null, 'pesqueria', iniSat), 0, 'sin plan: 0');
assert.equal(tProcesoDe(plan, 'horno-raro', iniSat), HORNOS.pesqueria.tRampa, 'horno desconocido: usa H₂');

assert.equal(criticoDe({ critico: { posicion: 2 } }), 2);
assert.equal(criticoDe({ critico: null }), null);
assert.equal(criticoDe(null), null);
console.log('vivo: ok');
