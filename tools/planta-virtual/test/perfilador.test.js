import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarConCliente, esperar } from '../util-pruebas.js';

test('perfilador: B07 publica T_carga (punto frío, medio, borde) como nodo Perfilador1', { timeout: 30000 }, async () => {
  const { pv, sp } = await arrancarConCliente({ perfilador: 'B07' });
  try {
    const nb = await esperar(() => sp.de('NBIRTH', 'Perfilador1')[0], 5000, 'NBIRTH Perfilador1');
    assert.equal(nb.grupo, 'Recocido');
    const db = await esperar(() => sp.de('DBIRTH', 'Perfilador1', 'B07')[0], 5000, 'DBIRTH B07');
    assert.deepEqual(db.payload.metrics.map((m) => m.name), ['TC_Carga/PuntoFrio', 'TC_Carga/Medio', 'TC_Carga/Borde']);
    const dd = await esperar(() => sp.de('DDATA', 'Perfilador1', 'B07')[1], 8000, 'DDATA del perfilador');
    const v = Object.fromEntries(dd.payload.metrics.map((m) => [m.name, m.value]));
    for (const k of ['TC_Carga/PuntoFrio', 'TC_Carga/Medio', 'TC_Carga/Borde']) {
      assert.equal(typeof v[k], 'number', k);
      assert.ok(v[k] > 20 && v[k] < 760, `${k} = ${v[k]}`);
    }
    assert.ok(v['TC_Carga/Borde'] >= v['TC_Carga/PuntoFrio'] - 3, 'el borde no está más frío que el punto frío (salvo ruido)');
    assert.equal(dd.payload.metrics[0].properties.Quality.value, 192);
    assert.equal(sp.de('DBIRTH', 'Perfilador1').length, 1, 'un solo dispositivo a la vez');
  } finally { await sp.cerrar(); await pv.detener(); }
});

test('perfilador: T_carga sigue la carga (sube mientras el horno calienta) y es más lenta que el gas', { timeout: 60000 }, async () => {
  const { pv, sp } = await arrancarConCliente({ perfilador: 'B04', velocidad: 900 });   // B04 arranca a mitad del calentamiento
  try {
    assert.equal(pv.planta.fase('B04'), 'calentamiento');
    await esperar(() => sp.de('DDATA', 'Perfilador1', 'B04').length >= 3, 10000, 'lecturas');
    const frio = sp.de('DDATA', 'Perfilador1', 'B04').map((m) => m.payload.metrics.find((x) => x.name === 'TC_Carga/PuntoFrio').value);
    assert.ok(frio.at(-1) > frio[0], `sube: ${frio[0]} → ${frio.at(-1)}`);
    const gas = pv.planta.instantanea('B04').valores.T_gas_pv.v;
    assert.ok(frio.at(-1) < gas + 3, `el punto frío (${frio.at(-1)}) va por detrás del gas (${gas})`);
  } finally { await sp.cerrar(); await pv.detener(); }
});

test('perfilador automático: elige una base en saturación o calentamiento', { timeout: 30000 }, async () => {
  const { pv, sp } = await arrancarConCliente();
  try {
    assert.ok(['saturacion', 'calentamiento'].includes(pv.planta.fase(pv.perfilador.base)), pv.perfilador.base);
    await esperar(() => sp.de('DBIRTH', 'Perfilador1')[0], 5000, 'DBIRTH');
    assert.equal(sp.de('DBIRTH', 'Perfilador1')[0].dispositivo, pv.perfilador.base);
    await pv.perfilador.cambiarBase('B09');
    await pv.tickPerfilador();
    await esperar(() => sp.de('DDEATH', 'Perfilador1')[0], 3000, 'DDEATH de la base anterior');
    assert.equal(pv.perfilador.base, 'B09');
  } finally { await sp.cerrar(); await pv.detener(); }
});
