// Contrato del campo del gemelo (mensaje `campo`, docs/02_arquitectura.md y src/campovivo.js): forma y límites, ventilador
// detenido en el gemelo, y que el servidor solo lo manda a quien observa esa base (mensaje `ver`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { GemeloGateway, diamIntDe } from '../src/gemelo.js';
import { crearServidor, leerVer } from '../src/servidor.js';
import { montar, avanzar } from '../util/ayuda.js';
import { gas } from '../../src/engine.js';
import { PATIO, paraMotor } from '../../src/furnace.js';
import { errorCampo, CAMPO, fusionarCampo } from '../../src/campovivo.js';
import { VENTILADOR, factorHVentilador } from '../../src/ventilador.js';

const T_INICIO = Date.parse('2026-11-28T09:00:00Z');
const V = 60, PASO_MS = 5000;
const pick = (r) => ({ familia: r.familia, espesor: r.espesor, ancho: r.ancho, peso: r.peso, reduccion: r.reduccion });
const carga = [{ posicion: 1, rollo: 'M1', ...pick(PATIO[0]), destino: 'general' }, { posicion: 2, rollo: 'M2', ...pick(PATIO[1]), destino: 'automotriz' }];
const receta = { Tsat: 680, tSat: 14 };
const params = paraMotor(carga.map((c) => ({ ...c, diamInt: diamIntDe(c) })), 'h2', receta, 250);
const bases = (fase) => [{ base: 'B07', horno: 'h2', ciclo: { id: 'C-1', fase, receta, carga } }];

// Corre el gemelo con la curva planeada como T medida; `rpm(h)` da el ventilador (null: sin señal)
function correr(g, { desdeH = 0, hastaH, rpm = () => null, qRpm = 'good', fase = (h) => (h < 7 ? 'calentamiento' : 'saturacion') }) {
  let t = T_INICIO + desdeH * 3600e3 / V, ultima = null;
  for (let h = desdeH; h < hastaH - 1e-9; h += PASO_MS / 1000 * V / 3600) {
    t += PASO_MS;
    g.lectura({ base: 'B07', variable: 'T_gas_pv', valor: gas(h, params[0]), calidad: 'good', t });
    const v = rpm(h);
    if (v !== null) g.lectura({ base: 'B07', variable: 'vent_rpm', valor: v, calidad: qRpm, t });
    const e = g.estimaciones(t, bases(fase(h)))[0];
    if (e) ultima = e;
  }
  return ultima;
}

test('campo: forma válida del contrato, historia desde el arranque y solo el último cuadro sin historia', () => {
  const g = new GemeloGateway({ velocidad: V });
  assert.equal(g.campo('B07'), null, 'sin gemelo activo no hay campo');
  g.estimaciones(T_INICIO, bases('carga'));
  const e = correr(g, { hastaH: 6 });
  assert.ok(Math.abs(e.t_proceso - 6) < 0.2, `t_proceso en horas de planta: ${e.t_proceso}`);
  const h = g.campo('B07', { historia: true, periodoS: 5 });
  assert.equal(errorCampo(h), null, errorCampo(h));
  assert.equal(h.historia, true); assert.equal(h.ciclo, 'C-1'); assert.deepEqual(h.malla, { Nr: 8, Nz: 8 }); assert.equal(h.periodo_s, 5);
  assert.ok(h.cuadros.length >= 12 && h.cuadros.length <= CAMPO.maxCuadros, `${h.cuadros.length} cuadros (uno por media hora)`);
  assert.ok(h.cuadros[0].t_proceso < 0.1, 'la historia empieza en el arranque');
  for (let k = 1; k < h.cuadros.length; k++) assert.ok(h.cuadros[k].t_proceso > h.cuadros[k - 1].t_proceso);
  assert.equal(h.cuadros.at(-1).t_proceso, h.t_proceso, 'el último cuadro es el instante actual');
  const ult = h.cuadros.at(-1).rollos[0];
  assert.equal(ult.T.length, 64); assert.ok(ult.T.every(Number.isInteger), 'T en °C enteros');
  assert.ok(Math.abs(Math.min(...ult.T) - e.rollos[0].T_frio) < 60, 'la rejilla es la del gemelo');
  const i = g.campo('B07');
  assert.equal(errorCampo(i), null); assert.equal(i.historia, false); assert.equal(i.cuadros.length, 1);
  assert.ok(JSON.stringify(h).length < 300e3, `historia de ${(JSON.stringify(h).length / 1e3).toFixed(0)} kB`);
});

test('campo: arranque en caliente reconstruye la historia (cuadros marcados) y lo dice con causa', () => {
  const g = new GemeloGateway({ velocidad: V });
  const e = correr(g, { desdeH: 10, hastaH: 10.5, fase: () => 'saturacion' });
  assert.equal(e.degradada, true); assert.equal(e.causa, 'arranque_caliente');
  const h = g.campo('B07', { historia: true });
  assert.equal(errorCampo(h), null);
  assert.equal(h.causa, 'arranque_caliente');
  assert.ok(h.cuadros[0].reconstruido === true && h.cuadros[0].t_proceso === 0, 'la parte reconstruida empieza en 0 y va marcada');
  assert.ok(!h.cuadros.at(-1).reconstruido, 'lo último ya es con la T medida');
});

test('gemelo: ventilador detenido baja el h (h ∝ rpm^0.8 con piso, ejemplo) y la carga se calienta más lento', () => {
  const normal = new GemeloGateway({ velocidad: V }), sinVent = new GemeloGateway({ velocidad: V }), lento = new GemeloGateway({ velocidad: V });
  for (const g of [normal, sinVent, lento]) g.estimaciones(T_INICIO, bases('carga'));
  const a = correr(normal, { hastaH: 5, rpm: () => 1480 });
  const b = correr(sinVent, { hastaH: 5, rpm: (h) => (h < 3 ? 1480 : 0) });
  const l = correr(lento, { hastaH: 5, rpm: (h) => (h < 3 ? 1480 : 740) });
  assert.equal(a.factor_h, 1); assert.equal(b.factor_h, factorHVentilador(0)); assert.equal(b.factor_h, VENTILADOR.pisoNatural);
  assert.equal(l.factor_h, Math.round(0.5 ** 0.8 * 1e4) / 1e4, `a la mitad de las rpm: ${l.factor_h}`);
  assert.equal(b.degradada, false, 'el ventilador detenido se modela; no degrada la estimación');
  const ca = normal.campo('B07'), cb = sinVent.campo('B07'), cl = lento.campo('B07');
  const media = (c) => c.cuadros[0].rollos.flatMap((r) => r.T).reduce((s, v) => s + v, 0) / 128;
  assert.ok(media(cb) < media(cl) - 5 && media(cl) < media(ca) - 5, `más frío cuanto más lento: ${media(cb).toFixed(0)} < ${media(cl).toFixed(0)} < ${media(ca).toFixed(0)} °C`);
  assert.equal(cb.cuadros[0].factor_h, VENTILADOR.pisoNatural); assert.equal(cb.cuadros[0].vent_rpm, 0);
  assert.equal(errorCampo(cb), null);
  // sin la señal del ventilador el h es el nominal (y el resultado, el de antes)
  const sinSenal = new GemeloGateway({ velocidad: V }); sinSenal.estimaciones(T_INICIO, bases('carga'));
  assert.deepEqual(correr(sinSenal, { hastaH: 5 }).rollos.map((r) => r.T_frio), a.rollos.map((r) => r.T_frio));
  // la señal del ventilador sin calidad buena: se conserva el último factor y se marca degradada
  const malo = new GemeloGateway({ velocidad: V }); malo.estimaciones(T_INICIO, bases('carga'));
  const m = correr(malo, { hastaH: 2, rpm: () => 1480, qRpm: 'bad' });
  assert.equal(m.degradada, true); assert.equal(m.causa, 'ventilador_sin_dato');
});

test('leerVer: solo `ver` con una base conocida o null; lo demás se ignora', () => {
  const conoce = (b) => b === 'B01';
  assert.equal(leerVer(Buffer.from('{"tipo":"ver","base":"B01"}'), false, conoce), 'B01');
  assert.equal(leerVer(Buffer.from('{"tipo":"ver","base":null}'), false, conoce), null);
  for (const x of ['{"tipo":"ver","base":"B99"}', '{"tipo":"ver","base":"B 01"}', '{"tipo":"ver"}', '{"tipo":"escribir","base":"B01"}', 'basura', `{"tipo":"ver","base":"B01","x":"${'a'.repeat(300)}"}`]) {
    assert.equal(leerVer(Buffer.from(x), false, conoce), undefined, x.slice(0, 40));
  }
  assert.equal(leerVer(Buffer.from('{"tipo":"ver","base":"B01"}'), true, conoce), undefined, 'binario');
});

function cliente(puerto) {
  const ws = new WebSocket(`ws://127.0.0.1:${puerto}`);
  const recibidos = [];
  ws.on('message', (d) => recibidos.push(JSON.parse(d.toString())));
  return { ws, recibidos, campos: () => recibidos.filter((m) => m.tipo === 'campo'), abierto: new Promise((ok, mal) => { ws.once('open', ok); ws.once('error', mal); }) };
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('servidor: el campo va solo al cliente que observa esa base, cambia con `ver` y se detiene con base null', { timeout: 30000 }, async () => {
  const m = montar({ nBases: 4, gw: { gemelo: new GemeloGateway({ velocidad: 1 }), estimacionMs: 5000 } });
  await m.gateway.iniciar();
  const srv = crearServidor({ gateway: m.gateway, port: 0, host: '127.0.0.1' });
  const puerto = await srv.escuchar();
  try {
    avanzar(m, 120000, 5000);   // el gemelo arranca (en caliente) en las bases en proceso
    const activas = m.mensajes.filter((x) => x.tipo === 'estimacion').map((x) => x.base);
    const [b1, b2] = [...new Set(activas)];
    assert.ok(b1 && b2, `dos bases con gemelo (${[...new Set(activas)]})`);
    const a = cliente(puerto), b = cliente(puerto); await a.abierto; await b.abierto;
    a.ws.send(JSON.stringify({ tipo: 'ver', base: b1 }));
    await dormir(400);
    assert.equal(a.campos().length, 1, 'al observar llega la historia');
    const h = a.campos()[0];
    assert.equal(h.base, b1); assert.equal(h.historia, true); assert.equal(errorCampo(h), null, errorCampo(h));
    await dormir(1100); avanzar(m, 5000, 5000); await dormir(100);
    assert.equal(a.campos().length, 2, 'con cada paso del gemelo, el último cuadro');
    assert.equal(a.campos()[1].historia, false); assert.equal(a.campos()[1].base, b1);
    assert.ok(a.campos()[1].t_proceso > h.t_proceso);
    // la app fusiona la historia y el incremento
    const f = fusionarCampo(fusionarCampo(null, h), a.campos()[1]);
    assert.equal(f.cuadros.at(-1).t_proceso, a.campos()[1].t_proceso);
    assert.equal(b.campos().length, 0, 'un cliente que no observa nada no recibe campo');
    assert.ok(b.recibidos.some((x) => x.tipo === 'estimacion'), 'pero sí el resto del contrato');

    a.ws.send(JSON.stringify({ tipo: 'ver', base: b2 }));
    await dormir(1200); avanzar(m, 5000, 5000); await dormir(100);
    const despues = a.campos().slice(2);
    assert.ok(despues.length >= 1 && despues.every((x) => x.base === b2), `al cambiar de base solo llega la nueva: ${despues.map((x) => x.base)}`);
    assert.equal(despues[0].historia, true);

    a.ws.send(JSON.stringify({ tipo: 'ver', base: 'B99' }));   // base desconocida: se ignora (sigue en b2)
    a.ws.send(JSON.stringify({ tipo: 'ver', base: null }));
    await dormir(1200); const n = a.campos().length; avanzar(m, 10000, 5000); await dormir(200);
    assert.equal(a.campos().length, n, 'con base null deja de llegar');
    assert.equal(a.ws.readyState, WebSocket.OPEN);
    a.ws.close(); b.ws.close();
  } finally { await srv.cerrar(); }
});

test('compatibilidad: sin gemelo (fuente simulado) no hay campo aunque la app lo pida', { timeout: 15000 }, async () => {
  const m = montar({ nBases: 2, estimaciones: true, gw: { estimacionMs: 5000 } });
  await m.gateway.iniciar();
  const srv = crearServidor({ gateway: m.gateway, port: 0, host: '127.0.0.1' });
  const puerto = await srv.escuchar();
  try {
    avanzar(m, 60000, 5000);
    const a = cliente(puerto); await a.abierto;
    a.ws.send(JSON.stringify({ tipo: 'ver', base: 'B01' }));
    await dormir(400); avanzar(m, 20000, 5000); await dormir(200);
    assert.equal(a.campos().length, 0);
    assert.equal(m.gateway.campo('B01'), null);
    a.ws.close();
  } finally { await srv.cerrar(); }
});
