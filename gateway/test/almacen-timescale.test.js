import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { request } from 'node:http';
import {
  crearAlmacenTimescale, construirConsulta, parametrosInsertar, SQL_INSERTAR,
} from '../src/almacen-timescale.js';
import { crearServidor } from '../src/servidor.js';
import { crearRutaHistorial } from '../src/historial.js';
import { Gateway } from '../src/gateway.js';
import { crearRelojManual } from '../src/reloj.js';
import { ConectorSimulado } from '../src/conectores/simulado.js';

const T0 = Date.parse('2026-11-28T06:00:00Z');
const silencio = { error() {} };

// Cliente pg falso: registra cada consulta y devuelve filas programadas.
function clienteFalso({ filas = [], fallos = 0 } = {}) {
  const c = { llamadas: [], cerrado: false, fallos, filas };
  c.query = async (texto, params) => {
    c.llamadas.push({ texto, params });
    if (c.fallos > 0) { c.fallos--; throw new Error('conexión caída (falso)'); }
    return { rows: c.filas };
  };
  c.end = async () => { c.cerrado = true; };
  return c;
}

const lectura = (i, extra = {}) => ({ t: T0 + i * 1000, base: 'B07', variable: 'T_gas_pv', valor: 600 + i, calidad: 'good', ...extra });

test('construirConsulta: sin filtros, con filtros parametrizados y con limite', () => {
  const vacia = construirConsulta({});
  assert.equal(vacia.texto, 'SELECT t, base, variable, v, q FROM lecturas ORDER BY t ASC');
  assert.deepEqual(vacia.params, []);

  const q = construirConsulta({ base: 'B07', variable: 'T_gas_pv', desde: T0, hasta: T0 + 60000 });
  assert.match(q.texto, /WHERE base = \$1 AND variable = \$2 AND t >= \$3::timestamptz AND t <= \$4::timestamptz ORDER BY t ASC$/);
  assert.deepEqual(q.params, ['B07', 'T_gas_pv', new Date(T0).toISOString(), new Date(T0 + 60000).toISOString()]);

  const l = construirConsulta({ base: 'B07', limite: 10 });
  assert.match(l.texto, /ORDER BY t DESC LIMIT \$2\) AS ultimos ORDER BY t ASC$/);
  assert.deepEqual(l.params, ['B07', 10]);
});

test('construirConsulta: los valores del usuario nunca entran en el texto SQL', () => {
  const malo = "B07'; DROP TABLE lecturas; --";
  const q = construirConsulta({ base: malo, variable: "x' OR '1'='1" });
  assert.ok(!q.texto.includes('DROP'));
  assert.ok(!q.texto.includes("OR '1'"));
  assert.deepEqual(q.params, [malo, "x' OR '1'='1"]);
});

test('parametrosInsertar: arreglos alineados; valores no numéricos quedan NULL', () => {
  const p = parametrosInsertar([lectura(0), lectura(1, { valor: NaN, calidad: 'bad' }), lectura(2, { valor: 'texto' })]);
  assert.equal(p.length, 5);
  for (const arr of p) assert.equal(arr.length, 3);
  assert.equal(p[0][0], new Date(T0).toISOString());
  assert.deepEqual(p[3], [600, null, null]);
  assert.deepEqual(p[4], ['good', 'bad', 'good']);
});

test('guardar encola y vaciar escribe un lote con INSERT ... unnest', async () => {
  const pool = clienteFalso();
  const a = await crearAlmacenTimescale({ cliente: pool, intervaloMs: 60000, log: silencio });
  a.guardar(lectura(0)); a.guardar(lectura(1)); a.guardar(lectura(2));
  assert.equal(pool.llamadas.length, 0, 'guardar no toca la base de forma síncrona');
  assert.equal(a.pendientes, 3);
  await a.vaciar();
  assert.equal(pool.llamadas.length, 1);
  assert.equal(pool.llamadas[0].texto, SQL_INSERTAR);
  assert.match(SQL_INSERTAR, /^INSERT INTO lecturas \(t, base, variable, v, q\) SELECT \* FROM unnest\(/);
  assert.equal(pool.llamadas[0].params[1][0], 'B07');
  assert.equal(a.pendientes, 0);
  await a.cerrar();
  assert.equal(pool.cerrado, true);
});

test('lotes: se parte en tamanoLote y el último lote queda escrito', async () => {
  const pool = clienteFalso();
  const a = await crearAlmacenTimescale({ cliente: pool, tamanoLote: 2, intervaloMs: 60000, log: silencio });
  for (let i = 0; i < 5; i++) a.guardar(lectura(i));   // al llegar a 2 ya se dispara una escritura
  await a.vaciar();
  const tamanos = pool.llamadas.map((c) => c.params[0].length);
  assert.deepEqual(tamanos.reduce((s, n) => s + n, 0), 5);
  assert.ok(tamanos.every((n) => n <= 2));
  assert.equal(a.pendientes, 0);
  await a.cerrar();
});

test('si la escritura falla, las lecturas se conservan y se reintentan', async () => {
  const pool = clienteFalso({ fallos: 1 });
  const a = await crearAlmacenTimescale({ cliente: pool, intervaloMs: 60000, log: silencio });
  a.guardar(lectura(0)); a.guardar(lectura(1));
  await a.vaciar();
  assert.equal(a.pendientes, 2, 'nada se pierde tras un fallo');
  await a.vaciar();
  assert.equal(a.pendientes, 0);
  assert.equal(pool.llamadas.length, 2);
  await a.cerrar();
});

test('consultar vacía lo pendiente, mapea filas a la forma del almacén en memoria y respeta el orden', async () => {
  const filas = [
    { t: new Date(T0), base: 'B07', variable: 'T_gas_pv', v: 600, q: 'good' },
    { t: new Date(T0 + 1000), base: 'B07', variable: 'T_gas_pv', v: 601, q: 'uncertain' },
  ];
  const pool = clienteFalso({ filas });
  const a = await crearAlmacenTimescale({ cliente: pool, intervaloMs: 60000, log: silencio });
  a.guardar(lectura(0));
  const r = await a.consultar({ base: 'B07', variable: 'T_gas_pv', limite: 2 });
  assert.equal(pool.llamadas[0].texto, SQL_INSERTAR, 'primero escribe lo pendiente');
  assert.match(pool.llamadas[1].texto, /LIMIT \$3/);
  assert.deepEqual(r, [
    { base: 'B07', variable: 'T_gas_pv', t: T0, valor: 600, calidad: 'good' },
    { base: 'B07', variable: 'T_gas_pv', t: T0 + 1000, valor: 601, calidad: 'uncertain' },
  ]);
  await a.cerrar();
});

test('sin cliente ni GATEWAY_DB_URL no se puede crear el almacén', async () => {
  await assert.rejects(crearAlmacenTimescale({ log: silencio }), /GATEWAY_DB_URL/);
});

test('esquema: tabla, hipertabla por t e índice base+variable+t', () => {
  const sql = readFileSync(fileURLToPath(new URL('../sql/001_lecturas.sql', import.meta.url)), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS lecturas \(/);
  assert.match(sql, /t\s+timestamptz\s+NOT NULL/);
  assert.match(sql, /v\s+double precision/);
  assert.match(sql, /create_hypertable\('lecturas', 't'/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS lecturas_base_variable_t ON lecturas \(base, variable, t DESC\)/);
});

test('REST de historial con el almacén TimescaleDB (cliente falso)', async () => {
  const pool = clienteFalso({ filas: [{ t: new Date(T0 + 2000), base: 'B07', variable: 'T_gas_pv', v: 602.5, q: 'good' }] });
  const almacen = await crearAlmacenTimescale({ cliente: pool, intervaloMs: 60000, log: silencio });
  const reloj = crearRelojManual(T0);
  const gateway = new Gateway({ conector: new ConectorSimulado({ reloj, nBases: 1, semilla: 1 }), reloj, almacen });
  const srv = crearServidor({ gateway, rutas: [crearRutaHistorial()], port: 0, host: '127.0.0.1' });
  const puerto = await srv.escuchar();
  try {
    const cuerpo = await new Promise((ok, mal) => {
      request({ host: '127.0.0.1', port: puerto, path: `/historial?base=B07&variable=T_gas_pv&desde=${T0}&limite=50` }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => ok({ status: res.statusCode, json: JSON.parse(s) }));
      }).on('error', mal).end();
    });
    assert.equal(cuerpo.status, 200);
    assert.deepEqual(cuerpo.json, {
      base: 'B07', variable: 'T_gas_pv',
      puntos: [{ t: new Date(T0 + 2000).toISOString(), variable: 'T_gas_pv', v: 602.5, q: 'good' }],
    });
    const consulta = pool.llamadas.at(-1);
    assert.match(consulta.texto, /LIMIT \$4/);
    assert.equal(consulta.params[0], 'B07');
  } finally {
    await srv.cerrar();
    await almacen.cerrar();
  }
});
