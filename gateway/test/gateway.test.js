import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConectorBase } from '../src/conectores/interfaz.js';
import { Gateway } from '../src/gateway.js';
import { crearRelojManual } from '../src/reloj.js';

function montar(gw = {}) {
  const reloj = crearRelojManual();
  const conector = new ConectorBase();
  conector.bases = () => [{ base: 'B07', horno: 'h2', gas: 'H2', ciclo: null }];
  const gateway = new Gateway({ conector, reloj, ...gw });
  const mensajes = [];
  gateway.suscribir((m) => mensajes.push(m));
  return { reloj, conector, gateway, mensajes };
}

test('refrescoMs: los valores sin cambio se reenvían en muestras con la calidad vigente, sin duplicar el historial', async () => {
  const m = montar({ refrescoMs: 5000 });
  await m.gateway.iniciar();
  m.conector.emitirLectura({ base: 'B07', variable: 'T_gas_sp', valor: 680, calidad: 'good', t: m.reloj.ahora() });
  m.conector.emitirLectura({ base: 'B07', variable: 'quemadores_pct', valor: 0, calidad: 'good', t: m.reloj.ahora() });
  for (let i = 0; i < 12; i++) { m.reloj.avanzar(1000); m.gateway.paso(); }
  const sp = m.mensajes.filter((x) => x.tipo === 'muestras' && x.valores.T_gas_sp);
  assert.ok(sp.length >= 3 && sp.length <= 4, `reenvíos: ${sp.length}`);   // al llegar y cada ~5 s
  assert.deepEqual(sp[1].valores.T_gas_sp, { v: 680, q: 'good' });
  assert.ok(Date.parse(sp[1].t) > Date.parse(sp[0].t), 'el sello de tiempo del reenvío es el actual');
  assert.equal(m.gateway.almacen.consultar({ base: 'B07', variable: 'T_gas_sp' }).length, 1, 'el historial no se duplica');
  // sin refresco (por omisión) solo se publica lo que llega
  const n = montar();
  await n.gateway.iniciar();
  n.conector.emitirLectura({ base: 'B07', variable: 'T_gas_sp', valor: 680, calidad: 'good', t: n.reloj.ahora() });
  for (let i = 0; i < 12; i++) { n.reloj.avanzar(1000); n.gateway.paso(); }
  assert.equal(n.mensajes.filter((x) => x.tipo === 'muestras').length, 1);
});

test('el mensaje ciclo lleva la fase y el estado_inicial el ciclo del conector', async () => {
  const m = montar();
  await m.gateway.iniciar();
  m.conector.bases = () => [{ base: 'B07', horno: 'h2', ciclo: { id: 'C-1', fase: 'saturacion', inicio: null, receta: { Tsat: 680, tSat: 14 }, carga: [], t_horas: null } }];
  m.conector.emitirEvento({ base: 'B07', t: m.reloj.ahora(), evento: 'inicio_saturacion', ciclo: 'C-1', receta: { Tsat: 680, tSat: 14 }, carga: [], fase: 'saturacion' });
  const c = m.mensajes.find((x) => x.tipo === 'ciclo');
  assert.equal(c.fase, 'saturacion');
  assert.equal(m.gateway.estadoInicial().bases[0].ciclo.id, 'C-1');
});

test('estado de base sin evento (nacimiento reconstruido): el normalizador conoce la fase y no se publica un ciclo', async () => {
  const m = montar();
  await m.gateway.iniciar();
  m.conector.emitirEstadoBase({ base: 'B07', fase: 'saturacion', horno: 'h2', gas: 'H2' });
  m.conector.emitirLectura({ base: 'B07', variable: 'vent_rpm', valor: 0, calidad: 'good', t: m.reloj.ahora() });
  assert.deepEqual(m.mensajes.filter((x) => x.tipo === 'alarma').map((x) => x.codigo), ['VENTILADOR_DETENIDO']);
  assert.equal(m.mensajes.filter((x) => x.tipo === 'ciclo').length, 0);
});
