import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearMapeo, convertirUnidad } from '../src/mapeo.js';
import { Normalizador } from '../src/normalizador.js';
import { crearAlmacenMemoria } from '../src/almacen.js';
import { crearConector } from '../src/conectores/index.js';

const config = JSON.parse(readFileSync(new URL('../../config/tags.ejemplo.json', import.meta.url), 'utf8'));

test('mapeo: tag -> variable canónica, unidad y marca de ejemplo', () => {
  const m = crearMapeo(config);
  assert.equal(m.ejemplo, true);
  const r = m.traducir('opcua', 'ns=2;s=Recocido.B07.Ventilador.Velocidad', 1480);
  assert.deepEqual(r, { base: 'B07', horno: 'h2', variable: 'vent_rpm', valor: 1480 });
  assert.equal(m.traducir('opcua', 'ns=2;s=no.existe', 1), null);
  assert.ok(m.tags('opcua').length >= 7);
});

test('mapeo: °F -> °C hacia la variable destino', () => {
  const m = crearMapeo(config);
  const r = m.traducir('opcua', 'ns=2;s=Recocido.B07.TC_Control.PV_F', 1256);
  assert.equal(r.variable, 'T_gas_pv');
  assert.ok(Math.abs(r.valor - 680) < 1e-9);
  assert.equal(convertirUnidad(32, '°F', '°C'), 0);
  assert.throws(() => convertirUnidad(1, 'bar', '°C'));
  const m2 = crearMapeo({ bases: { B01: { variables: { X: { opcua: 't', unidad: 'bar', factor: 1000 } } } } });
  assert.equal(m2.traducir('opcua', 't', 2).valor, 2000);
  assert.equal(m2.ejemplo, false);
});

function norm(reglas) {
  const alarmas = [];
  const n = new Normalizador({ reglas, alAlarma: (a) => alarmas.push(a) });
  return { n, alarmas };
}
const lec = (variable, valor, t, calidad = 'good', base = 'B01') => ({ base, variable, valor, calidad, t });

test('datos viejos: sin cambio > 3x el periodo -> uncertain y SENSOR_CONGELADO, sin repetir', () => {
  const { n, alarmas } = norm({ periodoEsperadoMs: 2000 });
  let q;
  for (let t = 0; t <= 6000; t += 2000) q = n.procesar(lec('T_gas_pv', 500, t)).calidad;
  assert.equal(q, 'good');                                   // 6 s exactos: aún no
  assert.equal(n.procesar(lec('T_gas_pv', 500, 8000)).calidad, 'uncertain');
  n.procesar(lec('T_gas_pv', 500, 10000)); n.procesar(lec('T_gas_pv', 500, 12000));
  assert.equal(alarmas.filter((a) => a.codigo === 'SENSOR_CONGELADO').length, 1);
  assert.equal(n.procesar(lec('T_gas_pv', 501.2, 14000)).calidad, 'good');
  assert.deepEqual(alarmas.map((a) => a.activa), [true, false]);
});

test('datos viejos: detección sin llegada de datos (revisar) y las consignas no se congelan', () => {
  const { n, alarmas } = norm({ periodoEsperadoMs: 2000 });
  n.procesar(lec('T_gas_pv', 500, 0)); n.procesar(lec('T_gas_sp', 680, 0));
  const deg = n.revisar(20000);
  assert.deepEqual(deg.map((d) => d.variable), ['T_gas_pv']);
  assert.equal(deg[0].calidad, 'uncertain');
  assert.deepEqual(n.revisar(30000), []);
  assert.deepEqual(alarmas.map((a) => [a.codigo, a.variable]), [['SENSOR_CONGELADO', 'T_gas_pv']]);
});

test('fuera de rango físico: bad, alarma con histéresis', () => {
  const { n, alarmas } = norm({});
  assert.equal(n.procesar(lec('T_gas_pv', 600, 0)).calidad, 'good');
  assert.equal(n.procesar(lec('T_gas_pv', 1370, 2000)).calidad, 'bad');
  assert.equal(n.procesar(lec('punto_rocio', 40, 2000)).calidad, 'bad');
  assert.equal(n.procesar(lec('T_gas_pv', 1371, 4000)).calidad, 'bad');
  assert.equal(n.procesar(lec('T_gas_pv', 849, 6000)).calidad, 'bad');    // dentro del rango pero sin salir de la histéresis
  assert.equal(n.procesar(lec('T_gas_pv', 700, 8000)).calidad, 'good');
  assert.deepEqual(alarmas.filter((a) => a.variable === 'T_gas_pv').map((a) => a.activa), [true, false]);
  assert.equal(alarmas.filter((a) => a.codigo === 'SENSOR_FUERA_RANGO' && a.variable === 'T_gas_pv' && a.activa).length, 1);
});

test('desviación de consigna: |PV-SP| > 15 °C por más de 10 min', () => {
  const { n, alarmas } = norm({ periodoEsperadoMs: 1e9 });
  let t = 0;
  const paso = (pv) => { n.procesar(lec('T_gas_sp', 680, t)); n.procesar(lec('T_gas_pv', pv, t)); t += 60000; };
  for (let i = 0; i < 9; i++) paso(640);                      // 9 min: aún no
  assert.equal(alarmas.length, 0);
  for (let i = 0; i < 3; i++) paso(640);
  assert.deepEqual(alarmas.map((a) => [a.codigo, a.activa, a.severidad]), [['DESVIACION_CONSIGNA', true, 'media']]);
  paso(666);                                                  // 14 °C: entre 12 y 15 (histéresis) -> sigue activa
  assert.equal(alarmas.length, 1);
  paso(678);
  assert.deepEqual(alarmas.map((a) => a.activa), [true, false]);
});

test('ventilador y atmósfera según la fase de la campana', () => {
  const { n, alarmas } = norm({ periodoEsperadoMs: 1e9 });
  n.fijarBase('B01', { fase: 'saturacion', gas: 'H2' }, 0);
  n.procesar(lec('vent_rpm', 0, 1000)); n.procesar(lec('H2_pct', 60, 1000)); n.procesar(lec('punto_rocio', -10, 1000));
  assert.deepEqual(alarmas.map((a) => a.codigo).sort(), ['ATMOSFERA', 'ATMOSFERA', 'VENTILADOR_DETENIDO']);
  n.fijarBase('B01', { fase: 'descarga' }, 5000);             // sin campana: se limpian
  assert.equal(alarmas.filter((a) => !a.activa).length, 3);
});

test('almacén en memoria: guardar / consultar', () => {
  const a = crearAlmacenMemoria({ maxPorSerie: 3 });
  for (let t = 1; t <= 5; t++) a.guardar({ base: 'B01', variable: 'T_gas_pv', valor: t, calidad: 'good', t: t * 1000 });
  a.guardar({ base: 'B02', variable: 'T_gas_pv', valor: 9, calidad: 'good', t: 2000 });
  assert.deepEqual(a.consultar({ base: 'B01' }).map((x) => x.valor), [3, 4, 5]);
  assert.equal(a.consultar({ desde: 3000, hasta: 4000, variable: 'T_gas_pv' }).length, 2);
  assert.equal(a.consultar({ desde: new Date(5000).toISOString() }).length, 1);
});

test('fábrica de conectores', () => {
  assert.throws(() => crearConector({ fuente: 'inexistente' }), /sin conector/);
});

test('ceros legítimos: quemadores, corriente, flujos y agua en 0 no son SENSOR_CONGELADO; un valor pegado distinto de 0 sí', () => {
  const { n, alarmas } = norm({ periodoEsperadoMs: 2000 });
  const ceros = ['quemadores_pct', 'vent_rpm', 'vent_A', 'flujo_N2', 'flujo_H2', 'enfriamiento_agua', 'H2_pct'];
  for (let t = 0; t <= 60000; t += 2000) for (const v of ceros) assert.equal(n.procesar(lec(v, 0, t)).calidad, 'good', v);
  assert.deepEqual(n.revisar(120000), []);
  // las booleanas de campanas y la consigna tampoco se congelan
  n.procesar(lec('campana_calentamiento', true, 0)); n.procesar(lec('campana_enfriamiento', false, 0));
  assert.deepEqual(n.revisar(120000), []);
  assert.deepEqual(alarmas, []);
  // pegado en un valor que no es el cero: congelado
  for (let t = 0; t <= 10000; t += 2000) n.procesar(lec('quemadores_pct', 37.5, t));
  n.procesar(lec('flujo_N2', 9.5, 0));
  assert.equal(n.procesar(lec('quemadores_pct', 37.5, 12000)).calidad, 'uncertain');
  assert.deepEqual(n.revisar(60000).map((d) => d.variable), ['flujo_N2']);
  assert.deepEqual(alarmas.map((a) => [a.codigo, a.variable]).sort(), [['SENSOR_CONGELADO', 'flujo_N2'], ['SENSOR_CONGELADO', 'quemadores_pct']]);
});

test('periodo por variable y por origen: T_carga (5 s) y la ingesta no se marcan como viejas con su ritmo normal', () => {
  const { n, alarmas } = norm({ periodoEsperadoMs: 2000 });
  // T_carga llega cada 5 s con cambios: nunca se congela; sin llegar 16 s sí (3 x 5 s = 15 s)
  for (let t = 0; t <= 20000; t += 5000) n.procesar(lec('T_carga', 400 + t / 1000, t));
  assert.deepEqual(n.revisar(34000), []);
  assert.equal(n.revisar(36500).length, 1);
  // origen ingesta: periodo de 5 s
  const e = norm({ periodoEsperadoMs: 2000 });
  e.n.procesar({ ...lec('T_calentamiento', 300, 0), origen: 'ingesta' });
  assert.deepEqual(e.n.revisar(14000), []);
  assert.equal(e.n.revisar(16000).length, 1);
  assert.equal(alarmas.length, 1);
});
