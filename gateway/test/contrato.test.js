import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montar, avanzar } from '../util/ayuda.js';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const EVENTOS = ['carga_lista', 'campana_interior_puesta', 'purga', 'campana_calentamiento_puesta', 'inicio_saturacion',
  'fin_saturacion', 'campana_enfriamiento_puesta', 'fin_ciclo', 'descarga'];

test('contrato: forma de cada tipo de mensaje', async () => {
  const m = montar({ nBases: 6, fallas: true, sim: { probFalla: 1 }, estimaciones: true, gw: { estimacionMs: 600000 } });
  await m.gateway.iniciar();
  avanzar(m, 12 * 3600 * 1000, 30000);
  const por = (t) => m.mensajes.filter((x) => x.tipo === t);
  for (const t of ['muestras', 'ciclo', 'estimacion', 'alarma', 'latido']) assert.ok(por(t).length > 0, `hay mensajes ${t}`);

  for (const x of por('muestras')) {
    assert.match(x.base, /^B\d\d$/); assert.match(x.t, ISO);
    for (const [k, d] of Object.entries(x.valores)) {
      assert.ok(['good', 'uncertain', 'bad'].includes(d.q), `${k} calidad`);
      assert.deepEqual(Object.keys(d).sort(), ['q', 'v']);
    }
  }
  for (const x of por('ciclo')) {
    assert.ok(EVENTOS.includes(x.evento)); assert.match(x.ciclo, /^C-\d{4}-\d{2}-\d{2}-B\d\d$/); assert.match(x.t, ISO);
    assert.equal(typeof x.receta.Tsat, 'number'); assert.equal(typeof x.receta.tSat, 'number');
    assert.ok(x.carga.length >= 2);
    for (const r of x.carga) {
      assert.deepEqual(Object.keys(r).sort(), ['ancho', 'destino', 'espesor', 'familia', 'peso', 'posicion', 'reduccion', 'rollo']);
      assert.match(r.rollo, /^M\d{6}$/);
    }
  }
  for (const x of por('estimacion')) {
    assert.ok(x.rollos.length >= 2);
    for (const r of x.rollos) {
      for (const k of ['posicion', 'T_frio', 'dosis', 'dosis_req']) assert.equal(typeof r[k], 'number', k);
      assert.ok(r.eta_dosis === null || ISO.test(r.eta_dosis));
      assert.ok('p' in r && 'p10' in r && 'p90' in r);
    }
  }
  for (const x of por('alarma')) {
    assert.ok(['alta', 'media'].includes(x.severidad)); assert.equal(typeof x.activa, 'boolean');
    assert.equal(typeof x.codigo, 'string'); assert.equal(typeof x.mensaje, 'string');
  }
  for (const x of por('latido')) assert.deepEqual(Object.keys(x).sort(), ['t', 'tipo']);
});

test('estado_inicial: foto completa con bases, ciclo y valores', async () => {
  const m = montar({ nBases: 4 });
  await m.gateway.iniciar();
  avanzar(m, 60000);
  const e = m.gateway.estadoInicial();
  assert.equal(e.tipo, 'estado_inicial'); assert.match(e.t, ISO); assert.equal(e.bases.length, 4);
  for (const b of e.bases) {
    assert.match(b.base, /^B\d\d$/); assert.ok(['h2', 'hnxAlta', 'hnx'].includes(b.horno));
    assert.ok(b.ciclo.id && b.ciclo.fase && b.ciclo.receta && b.ciclo.carga.length >= 2);
    assert.ok(b.valores.T_gas_pv && typeof b.valores.T_gas_pv.v === 'number');
  }
  assert.ok(m.mensajes.filter((x) => x.tipo === 'latido').length >= 5, 'latido cada ~5 s');
});

test('latido cada ~5 s del reloj del gateway', async () => {
  const m = montar({ nBases: 1 });
  await m.gateway.iniciar();
  avanzar(m, 31000, 1000);
  assert.equal(m.mensajes.filter((x) => x.tipo === 'latido').length, 6);
});

test('alarmas sin spam: solo transiciones', async () => {
  const m = montar({ nBases: 2 });
  await m.gateway.iniciar();
  avanzar(m, 20000);
  m.conector.inyectarFalla('B01', 'termopar_abierto', 120000);
  avanzar(m, 200000);
  const a = m.mensajes.filter((x) => x.tipo === 'alarma' && x.base === 'B01' && x.codigo === 'SENSOR_FUERA_RANGO');
  assert.deepEqual(a.map((x) => x.activa), [true, false]);
});
