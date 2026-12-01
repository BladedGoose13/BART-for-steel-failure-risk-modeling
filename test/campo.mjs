// Contrato del campo del gemelo en la app (Node, sin navegador): forma y límites del mensaje `campo`, fusión de la
// historia, store, muestreo para la escena, tiempo de proceso sin plan, avisos y el mensaje `ver` de FuenteGateway.
// El mensaje se genera con el gemelo REAL del gateway (gateway/src/gemelo.js): el mismo contrato de los dos lados.
import assert from 'node:assert/strict';
import { CAMPO, errorCampo, fusionarCampo, agregarCuadro, vivoPorRollo, cubre, muestrearVivo, valorVivo, avisoCampo } from '../src/campovivo.js';
import { crearStore } from '../src/datos/store.js';
import { FuenteGateway } from '../src/datos/fuenteGateway.js';
import { FuenteDemo } from '../src/datos/fuenteDemo.js';
import { tProcesoBase } from '../src/vivo.js';
import { GemeloGateway, diamIntDe } from '../gateway/src/gemelo.js';
import { gas } from '../src/engine.js';
import { PATIO, paraMotor } from '../src/furnace.js';

// ---------- Un campo real del gemelo del gateway ----------
const pick = (r) => ({ familia: r.familia, espesor: r.espesor, ancho: r.ancho, peso: r.peso, reduccion: r.reduccion });
const carga = [{ posicion: 1, rollo: 'M1', ...pick(PATIO[0]), destino: 'general' }, { posicion: 2, rollo: 'M2', ...pick(PATIO[2]), destino: 'general' }];
const receta = { Tsat: 680, tSat: 14 }, p0 = paraMotor(carga.map((c) => ({ ...c, diamInt: diamIntDe(c) })), 'pesqueria', receta, 250)[0];
const g = new GemeloGateway({ velocidad: 60 }), T0 = Date.parse('2026-11-28T09:00:00Z');
const ciclo = (fase) => [{ base: 'B07', horno: 'pesqueria', ciclo: { id: 'C-1', fase, receta, carga } }];
g.estimaciones(T0, ciclo('carga'));
let t = T0;
for (let h = 0; h < 4; h += 5 * 60 / 3600) { t += 5000; g.lectura({ base: 'B07', variable: 'T_gas_pv', valor: gas(h, p0), calidad: 'good', t }); g.estimaciones(t, ciclo('calentamiento')); }
const hist = g.campo('B07', { historia: true });
assert.equal(errorCampo(hist), null, `el campo del gateway cumple el contrato: ${errorCampo(hist)}`);

// ---------- Validación: forma y límites ----------
const copia = (o) => JSON.parse(JSON.stringify(o));
const mal = (cambio, texto) => { const m = copia(hist); cambio(m); assert.notEqual(errorCampo(m), null, texto); };
mal((m) => { m.tipo = 'estimacion'; }, 'tipo');
mal((m) => { delete m.malla; }, 'sin malla');
mal((m) => { m.malla.Nr = CAMPO.maxLado + 1; }, 'rejilla más grande que el límite');
mal((m) => { m.cuadros[0].rollos[0].T.pop(); }, 'T con menos celdas que la malla');
mal((m) => { m.cuadros[0].rollos[0].D[3] = -1; }, 'dosis negativa');
mal((m) => { m.cuadros[0].rollos[0].T[0] = null; }, 'T no numérica');
mal((m) => { m.cuadros = []; }, 'sin cuadros');
mal((m) => { m.cuadros = Array.from({ length: CAMPO.maxCuadros + 1 }, () => m.cuadros[0]); }, 'más cuadros que el límite');
mal((m) => { m.cuadros[0].rollos = Array.from({ length: CAMPO.maxRollos + 1 }, (_, k) => ({ ...m.cuadros[0].rollos[0], posicion: k + 1 })); }, 'más rollos que el límite');
mal((m) => { m.cuadros[0].factor_h = 0; }, 'factor_h fuera de (0, 1]');
mal((m) => { m.base = '<script>'; }, 'base con caracteres raros');
// Opcionales: un mensaje mínimo (sin ciclo, degradada, motivo, periodo_s, T_gas, factor_h) es válido
const minimo = { tipo: 'campo', base: 'B07', t: hist.t, malla: hist.malla, cuadros: [{ t_proceso: 1, rollos: [{ posicion: 1, T: hist.cuadros[0].rollos[0].T, D: hist.cuadros[0].rollos[0].D }] }] };
assert.equal(errorCampo(minimo), null, 'los campos opcionales pueden faltar');
assert.ok(JSON.stringify(hist).length < 300e3, 'la historia cabe en el límite de tamaño');

// ---------- Historia: un cuadro por media hora, el primero se conserva, fuera de orden se descarta ----------
const L = [];
for (const x of [0, 0.1, 0.2, 0.6, 0.7, 0.4, 1.2]) agregarCuadro(L, { t_proceso: x });
assert.deepEqual(L.map((c) => c.t_proceso), [0, 0.2, 0.7, 1.2]);
const largo = []; for (let k = 0; k < 300; k++) agregarCuadro(largo, { t_proceso: k * 0.5 });
assert.equal(largo.length, CAMPO.maxCuadros, 'a lo más maxCuadros en memoria');

// ---------- Fusión y store ----------
const inc = g.campo('B07');
assert.equal(inc.historia, false); assert.equal(inc.cuadros.length, 1);
const f1 = fusionarCampo(null, hist, 1000);
assert.equal(f1.cuadros.length, hist.cuadros.length); assert.equal(f1.recibido, 1000);
const sig = copia(inc); sig.cuadros[0].t_proceso = inc.t_proceso + 0.6; sig.t_proceso = sig.cuadros[0].t_proceso;
const f2 = fusionarCampo(f1, sig, 2000);
assert.equal(f2.cuadros.length, f1.cuadros.length + 1, 'el incremento se agrega');
assert.equal(f2.t_proceso, sig.t_proceso);
const otro = copia(sig); otro.ciclo = 'C-2';
assert.equal(fusionarCampo(f2, otro).cuadros.length, 1, 'otro ciclo reemplaza la historia');
assert.equal(fusionarCampo(f2, hist).cuadros.length, hist.cuadros.length, '`historia: true` reemplaza todo');

const st = crearStore({ hzUI: 1000 });
st.alRecibir({ tipo: 'estado_inicial', t: hist.t, bases: [{ base: 'B07', horno: 'pesqueria', ciclo: { id: 'C-1', fase: 'calentamiento', receta, carga }, valores: {} }, { base: 'B08', horno: 'pesqueria', valores: {} }] });
st.alRecibir({ tipo: 'estimacion', base: 'B07', t: hist.t, rollos: [], t_proceso: 3.9, degradada: false });
st.alRecibir(hist);
st.alRecibir({ ...copia(hist), base: 'B08', cuadros: [{ t_proceso: 1, rollos: [{ posicion: 1, T: [1, 2], D: [0, 0] }] }] });   // fuera de contrato
const b7 = st.foto().bases.B07;
assert.ok(b7.campo && b7.campo.cuadros.length === hist.cuadros.length, 'el store guarda el campo válido');
assert.equal(st.foto().bases.B08.campo, null, 'y descarta el que no cumple el contrato');
assert.equal(b7.estimacion.t_proceso, 3.9, 'estimacion conserva t_proceso (opcional)');
st.soltarCampos('B07'); assert.ok(st.foto().bases.B07.campo, 'soltarCampos conserva la base observada');
st.soltarCampos(null); assert.equal(st.foto().bases.B07.campo, null, 'y descarta las demás al dejar de observar');
st.alRecibir(hist); st.alRecibir({ tipo: 'ciclo', base: 'B07', t: hist.t, evento: 'carga_lista', ciclo: 'C-9', carga });
assert.equal(st.foto().bases.B07.campo, null, 'un ciclo nuevo descarta el campo del anterior');

// ---------- Tiempo de proceso: plan (demo) o gemelo (gateway) ----------
const plan = { inicio_ciclo: '2026-11-28T08:00:00Z', inicio_saturacion: '2026-11-28T09:00:00Z', fin_saturacion: '2026-11-28T23:00:00Z' };
assert.deepEqual(tProcesoBase({ plan }, 'pesqueria', Date.parse('2026-11-28T10:00:00Z')), { t: 19, fuente: 'plan' });   // rampa de 18 h de Pesquería + 1 h
assert.deepEqual(tProcesoBase({ estimacion: { t_proceso: 9.5 }, campo: { t_proceso: 9.6 } }, 'pesqueria', 0), { t: 9.6, fuente: 'gemelo' });
assert.deepEqual(tProcesoBase({ estimacion: { t_proceso: null } }, 'pesqueria', 0), { t: 0, fuente: null });

// ---------- Escena: el campo por rollo, cobertura en el tiempo e interpolación ----------
const rollos = [{ id: 'v1', posicion: 1 }, { id: 'v2', posicion: 2 }, { id: 'v3', posicion: 3 }];
const pv = vivoPorRollo(f1, rollos);
assert.deepEqual(Object.keys(pv), ['v1', 'v2'], 'un rollo sin campo se queda con el modelo');
const rv = pv.v1;
assert.equal(rv.N, 64); assert.equal(rv.n, f1.cuadros.length);
assert.ok(cubre(rv, rv.tFin) && cubre(rv, 0) && !cubre(rv, rv.tFin + 0.5), 'cubre la parte transcurrida, no la proyección');
const a = muestrearVivo(rv, rv.tiempos[1], 'T', new Float32Array(64)), b = muestrearVivo(rv, rv.tiempos[2], 'T', new Float32Array(64));
const mid = muestrearVivo(rv, (rv.tiempos[1] + rv.tiempos[2]) / 2, 'T', new Float32Array(64));
assert.ok(Math.abs(mid[10] - (a[10] + b[10]) / 2) < 1e-3, 'interpola en el tiempo');
const c00 = rv.T[(rv.n - 1) * 64];
assert.ok(Math.abs(valorVivo(rv, rv.tFin, 0, 0, 'T') - c00) < 1e-6, 'valor bajo el puntero en la esquina');
assert.equal(Object.keys(vivoPorRollo(null, rollos)).length, 0, 'sin campo (demo): nada, la escena usa el modelo');

// ---------- Avisos del 3D ----------
const ahora = 1e6, base = { ...f1, recibido: ahora - 1000 };
const v0 = avisoCampo({ campo: null, fuente: 'demo', fase: 'saturacion', ahora });
assert.equal(v0.fuente, 'modelo'); assert.match(v0.texto, /modelo con la receta planeada/); assert.match(v0.detalle, /esta fuente no manda/);
assert.match(avisoCampo({ campo: null, fuente: 'gateway', fase: 'saturacion', ahora }).detalle, /esperando/);
assert.match(avisoCampo({ campo: null, fuente: 'gateway', fase: 'carga', ahora }).detalle, /en proceso/);
const ok = avisoCampo({ campo: { ...base, degradada: false }, fuente: 'gateway', ahora });
assert.equal(ok.nivel, 'ok'); assert.equal(ok.fuente, 'gemelo'); assert.match(ok.texto, /gemelo con la T medida/);
const deg = avisoCampo({ campo: { ...base, degradada: true, causa: 'arranque_caliente' }, fuente: 'gateway', ahora });
assert.equal(deg.nivel, 'aviso'); assert.match(deg.detalle, /curva planeada/);
assert.match(avisoCampo({ campo: { ...base, degradada: true, causa: 'raro', motivo: 'algo pasó' }, fuente: 'gateway', ahora }).detalle, /algo pasó/);
const viejo = avisoCampo({ campo: { ...base, recibido: ahora - 120000 }, fuente: 'gateway', ahora });
assert.equal(viejo.nivel, 'aviso'); assert.match(viejo.texto, /sin datos nuevos hace 2 min/);
assert.match(avisoCampo({ campo: { ...base, factor_h: 0.15, vent_rpm: 0 }, fuente: 'gateway', ahora }).detalle, /ventilador detenido: h al 15 % del nominal .*ejemplo/);
assert.match(avisoCampo({ campo: { ...base, factor_h: 0.574, vent_rpm: 740 }, fuente: 'gateway', ahora }).detalle, /ventilador a 740 rpm: h al 57 %/);
assert.match(avisoCampo({ campo: { ...base, factor_h: 0.4 }, fuente: 'gateway', ahora }).detalle, /ventilador lento: h al 40 %/);
assert.doesNotMatch(avisoCampo({ campo: { ...base, factor_h: 0.995, vent_rpm: 1472 }, fuente: 'gateway', ahora }).detalle, /ventilador/, 'el ruido normal no avisa');
mal((m) => { m.cuadros[0].vent_rpm = -3; }, 'vent_rpm negativas');

// ---------- FuenteGateway.ver: manda `ver` al abrir y al cambiar; la demo no manda nada ----------
class WSFalso {
  static ultimo = null;
  constructor(url) { this.url = url; this.readyState = 0; this.enviados = []; WSFalso.ultimo = this; }
  send(x) { this.enviados.push(JSON.parse(x)); }
  close() { this.readyState = 3; this.onclose?.(); }
  abrir() { this.readyState = 1; this.onopen?.(); }
}
const fg = new FuenteGateway({ url: 'ws://falso', WS: WSFalso, esperaMinMs: 5 });
fg.ver('B07');                       // antes de conectar: se recuerda
await fg.conectar();
const w1 = WSFalso.ultimo; w1.abrir();
assert.deepEqual(w1.enviados, [{ tipo: 'ver', base: 'B07' }], 'al abrir manda la base observada');
fg.ver('B07'); assert.equal(w1.enviados.length, 1, 'la misma base no se repite');
fg.ver('B08'); fg.ver(null);
assert.deepEqual(w1.enviados.slice(1), [{ tipo: 'ver', base: 'B08' }, { tipo: 'ver', base: null }]);
fg.ver('B09'); w1.close();
await new Promise((ok) => setTimeout(ok, 30));
const w2 = WSFalso.ultimo; assert.notEqual(w2, w1, 'reconecta'); w2.abrir();
assert.deepEqual(w2.enviados, [{ tipo: 'ver', base: 'B09' }], 'al reconectar repite la base observada');
fg.desconectar();
const demo = new FuenteDemo({ velocidad: 60 });
assert.equal(typeof demo.ver, 'function'); demo.ver('B07');   // no-op: la demo no manda campo
console.log('campo: ok');
