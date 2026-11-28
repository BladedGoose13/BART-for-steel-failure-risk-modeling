// Pruebas del generador demo y de las fuentes (Node, sin navegador)
import { crearGenerador } from '../src/datos/generadorDemo.js';
import { crearStore } from '../src/datos/store.js';
import { parsearCSV, agrupar } from '../src/datos/fuenteRepeticion.js';
import { EVENTOS_CICLO } from '../src/datos/fuente.js';
let fallas = 0;
const ok = (c, m) => { console.log(`${c ? 'ok ' : 'MAL'} ${m}`); if (!c) fallas++; };

function correr(semilla, horas, paso = 60, extra = {}) {
  const g = crearGenerador({ semilla, ...extra }), msgs = [g.estadoInicial()];
  for (let s = 0; s < horas * 3600; s += paso) msgs.push(...g.avanzar(paso));
  return msgs;
}
const t0 = performance.now();
const A = correr(2026, 30), B = correr(2026, 30), Cc = correr(7, 12);
console.log(`generador: 24 bases × 30 h simuladas en ${(performance.now() - t0).toFixed(0)} ms`);
ok(JSON.stringify(A) === JSON.stringify(B), 'misma semilla -> mismos mensajes');
ok(JSON.stringify(A) !== JSON.stringify(Cc), 'otra semilla -> otros mensajes');
const ini = A[0];
ok(ini.tipo === 'estado_inicial' && ini.bases.length === 24 && ini.bases[0].base === 'B01' && ini.bases[23].base === 'B24', 'estado_inicial con 24 bases B01–B24');
const fases0 = new Set(ini.bases.map((b) => b.fase));
ok(['calentamiento', 'saturacion', 'enfriamiento'].every((f) => fases0.has(f)), `ciclos escalonados: fases al arrancar = ${[...fases0].join(', ')}`);
const tipos = new Set(A.map((m) => m.tipo));
ok(['muestras', 'ciclo', 'estimacion', 'alarma', 'latido'].every((t) => tipos.has(t)), `tipos de mensaje: ${[...tipos].join(', ')}`);
const eventos = new Set(A.filter((m) => m.tipo === 'ciclo').map((m) => m.evento));
ok(eventos.size >= 8 && [...eventos].every((e) => EVENTOS_CICLO.includes(e)), `eventos del ciclo: ${[...eventos].join(', ')}`);
// orden de eventos de una base dentro de un ciclo completo
const F = correr(11, 40, 60, { probFalla: 1 });
const ordenEsp = ['carga_lista', 'campana_interior_puesta', 'purga', 'campana_calentamiento_puesta', 'inicio_saturacion', 'fin_saturacion', 'campana_enfriamiento_puesta', 'fin_ciclo', 'descarga'];
const completos = ini.bases.filter(({ base }) => {   // bases con un ciclo completo dentro de la corrida
  const ev = F.filter((m) => m.tipo === 'ciclo' && m.base === base).map((m) => m.evento);
  const i = ev.indexOf('carga_lista');
  return i >= 0 && ordenEsp.every((e, k) => ev[i + k] === e);
});
ok(completos.length >= 3, `orden de eventos de un ciclo completo en ${completos.length} bases`);
const alarmas = A.filter((m) => m.tipo === 'alarma');
const cods = new Set(alarmas.map((m) => m.codigo));
ok(alarmas.length > 0, `alarmas generadas: ${[...cods].join(', ')}`);
ok(alarmas.every((m) => m.codigo && m.severidad && typeof m.activa === 'boolean' && m.t), 'alarmas con el formato del contrato');
// forzar fallas: con probFalla=1 deben aparecer congelado y ventilador/dosis
const cF = new Set(F.filter((m) => m.tipo === 'alarma' && m.activa).map((m) => m.codigo));
ok(cF.has('SENSOR_CONGELADO') && cF.has('VENTILADOR_DETENIDO') && cF.has('DOSIS_INSUFICIENTE'), `fallas inyectadas disparan alarmas: ${[...cF].join(', ')}`);
// sin fallas no hay alarmas de sensor
const S = correr(11, 20, 60, { probFalla: 0 }).filter((m) => m.tipo === 'alarma' && ['SENSOR_CONGELADO', 'VENTILADOR_DETENIDO'].includes(m.codigo));
ok(S.length === 0, 'sin fallas: sin congelado ni ventilador detenido');
// estimaciones sensatas
const es = A.filter((m) => m.tipo === 'estimacion').at(-1);
ok(es.rollos.every((r) => r.dosis >= 0 && r.dosis_req > 0 && r.p >= 0 && r.p <= 1 && r.p10 <= r.p90), 'estimaciones con dosis y riesgo válidos');
const m1 = A.find((m) => m.tipo === 'muestras');
ok(m1.valores.T_gas_pv && 'v' in m1.valores.T_gas_pv && m1.valores.T_gas_pv.q === 'good', 'muestras con { v, q }');
// store
{
  const st = crearStore({ hzUI: 1000 });
  for (const m of A) st.alRecibir(m);
  await new Promise((r) => setTimeout(r, 20));
  const f = st.foto();
  ok(Object.keys(f.bases).length === 24 && f.registro.length > 0 && f.bases.B01.serie.T_gas_pv.length > 0, 'store: 24 bases, registro y serie de tendencia');
  ok(st.foto() === f, 'store: foto estable sin cambios');
}
// repetición CSV
{
  const f = parsearCSV('t_iso,base,variable,valor,calidad\n2026-11-01T08:00:00Z,B07,T_gas_pv,412.5,good\n2026-11-01T08:00:00Z,B07,T_gas_sp,420,good\n2026-11-01T08:00:05Z,B07,T_gas_pv,413,uncertain\nbasura');
  const g = agrupar(f);
  ok(f.length === 3 && g.length === 2 && g[0].msg.valores.T_gas_sp.v === 420 && g[1].msg.valores.T_gas_pv.q === 'uncertain', 'CSV de repetición: lectura y agrupado');
}
if (fallas) { console.log(`\n${fallas} pruebas fallaron`); process.exit(1); }
