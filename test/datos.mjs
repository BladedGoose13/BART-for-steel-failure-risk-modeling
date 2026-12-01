// Pruebas del generador demo y de las fuentes (Node, sin navegador)
import { crearGenerador } from '../src/datos/generadorDemo.js';
import { crearStore } from '../src/datos/store.js';
import { parsearCSV, agrupar } from '../src/datos/fuenteRepeticion.js';
import { EVENTOS_CICLO } from '../src/datos/fuente.js';
import { derivar, hojasExport, tablaPlana } from '../src/datos/tabla.js';
import { crearXlsx, crearCSV, crearTSV } from '../src/excel.js';
import { parsearTabla, leerXlsx, filasARollos } from '../src/datos/importar.js';
import { validarTags, porDefecto } from '../src/datos/config.js';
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
ok(completos.length >= 1, `orden de eventos de un ciclo completo en ${completos.length} bases`);
const alarmas = A.filter((m) => m.tipo === 'alarma');
const cods = new Set(alarmas.map((m) => m.codigo));
ok(alarmas.length > 0, `alarmas generadas: ${[...cods].join(', ')}`);
ok(alarmas.every((m) => m.codigo && m.severidad && typeof m.activa === 'boolean' && m.t), 'alarmas con el formato del contrato');
// forzar fallas: con probFalla=1 deben aparecer congelado y ventilador/dosis
const cF = new Set(F.filter((m) => m.tipo === 'alarma' && m.activa).map((m) => m.codigo));
ok(cF.has('SENSOR_CONGELADO') && cF.has('DOSIS_INSUFICIENTE'), `fallas aleatorias disparan alarmas: ${[...cF].join(', ')}`);
// falla inyectada a mano (botón «Simular falla» de la demo): la alarma sale en el siguiente paso
{
  const g = crearGenerador({ semilla: 3, probFalla: 0 }), ini = g.estadoInicial();
  const enProc = ini.bases.filter((b) => ['calentamiento', 'saturacion'].includes(b.fase)).map((b) => b.base);
  g.inyectar(enProc[0], 'ventilador_detenido'); g.inyectar(enProc[1], 'termopar_congelado');
  const m = [...g.avanzar(5), ...g.avanzar(120)].filter((x) => x.tipo === 'alarma' && x.activa);
  ok(m.some((x) => x.base === enProc[0] && x.codigo === 'VENTILADOR_DETENIDO') && m.some((x) => x.base === enProc[1] && x.codigo === 'SENSOR_CONGELADO'), 'falla inyectada: ventilador detenido y termopar congelado disparan su alarma');
}
// sin fallas no hay alarmas de sensor
const S = correr(11, 20, 60, { probFalla: 0 }).filter((m) => m.tipo === 'alarma' && ['SENSOR_CONGELADO', 'VENTILADOR_DETENIDO'].includes(m.codigo));
ok(S.length === 0, 'sin fallas: sin congelado ni ventilador detenido');
// estimaciones sensatas
const es = A.filter((m) => m.tipo === 'estimacion').at(-1);
ok(es.rollos.every((r) => r.dosis >= 0 && r.dosis_req > 0 && r.p >= 0 && r.p <= 1 && r.p10 <= r.p90), 'estimaciones con dosis y riesgo válidos');
const m1 = A.find((m) => m.tipo === 'muestras');
ok(m1.valores.T_gas_pv && 'v' in m1.valores.T_gas_pv && m1.valores.T_gas_pv.q === 'good', 'muestras con { v, q }');
ok(A.filter((m) => m.tipo === 'muestras').every((m) => Object.values(m.valores).every((o) => Number.isFinite(o.v))), 'muestras siempre numéricas (también al empezar un ciclo nuevo)');
// store
{
  const st = crearStore({ hzUI: 1000 });
  for (const m of A) st.alRecibir(m);
  await new Promise((r) => setTimeout(r, 20));
  const f = st.foto();
  ok(Object.keys(f.bases).length === 24 && f.registro.length > 0 && f.bases.B01.serie.T_gas_pv.length > 0, 'store: 24 bases, registro y serie de tendencia');
  ok(st.foto() === f, 'store: foto estable sin cambios');
  // tabla de Planta en vivo y exportación
  const d = derivar(f), k = d.kpi;
  ok(d.filas.length === 24 && k.calentamiento + k.saturacion + k.enfriamiento === k.activas && d.filas.every((x) => x.plan && x.tCiclo >= 0 && x.accion.texto), `tabla: 24 filas con plan y acción (activas ${k.activas}, riesgo ${k.riesgo}, alarmas ${k.alarmas})`);
  const hojas = hojasExport(d.filas, { tRef: d.tRef });
  ok(hojas[0].filas.length === 25 && hojas[0].filas[0].includes('T gas PV (°C)') && hojas[1].filas.length > 25 && hojas[1].filas[0].includes('Espesor (mm)'), 'exportación: hoja de bases y de rollos con unidades');
  const x = crearXlsx(hojas), tx = Buffer.from(x).toString('utf8');
  ok(x[0] === 0x50 && x[1] === 0x4b && tx.includes('xl/worksheets/hoja2.xml') && tx.includes('>B24<') && Buffer.from(x).readUInt32LE(x.length - 22) === 0x06054b50, `xlsx: ZIP válido con las hojas (${x.length} bytes)`);
  const csv = crearCSV(tablaPlana(hojas));
  ok(csv.charCodeAt(0) === 0xfeff && csv.split('\r\n').length === hojas[1].filas.length + 1 && crearTSV([['a', 'b,c']]) === 'a\tb,c', 'CSV con BOM (una fila por rollo) y TSV');
}
// store: estado_inicial del gateway (ciclo como objeto, docs/02) y de la demo (ciclo = id, fase/receta/carga planos)
{
  const carga = [{ posicion: 1, rollo: 'M1', familia: 'CS', espesor: 0.8, ancho: 1270, peso: 22, reduccion: 65, destino: 'general' }];
  const st = crearStore({ hzUI: 1000 });
  st.alRecibir({ tipo: 'estado_inicial', t: '2026-11-28T09:00:00Z', bases: [
    { base: 'B07', horno: 'pesqueria', ciclo: { id: 'C-2026-11-28-B07', fase: 'saturacion', inicio: null, receta: { Tsat: 680, tSat: 14 }, carga, t_horas: null }, valores: { T_gas_pv: { v: 680, q: 'good' } } },
    { base: 'B08', horno: 'pesqueria', ciclo: null, valores: {} },
    { base: 'B09', horno: 'pesqueria', ciclo: 'C-2026-11-28-B09', fase: 'calentamiento', receta: { Tsat: 670, tSat: 12 }, carga, valores: {} },
  ] });
  await new Promise((r) => setTimeout(r, 20));
  const b = st.foto().bases;
  ok(b.B07.ciclo === 'C-2026-11-28-B07' && b.B07.fase === 'saturacion' && b.B07.receta.Tsat === 680 && b.B07.carga.length === 1, 'store: estado_inicial con ciclo como objeto (gateway) rellena id, fase, receta y carga');
  ok(b.B08.ciclo === null && b.B08.fase === null && b.B09.ciclo === 'C-2026-11-28-B09' && b.B09.fase === 'calentamiento' && b.B09.carga.length === 1, 'store: sin ciclo queda vacío y el formato plano de la demo sigue funcionando');
}
// store: alarmas activas que llegan en el estado_inicial del gateway (antes se descartaban)
{
  const st = crearStore({ hzUI: 1000 });
  st.alRecibir({ tipo: 'estado_inicial', t: '2026-11-28T09:00:00Z', bases: [
    { base: 'B07', horno: 'pesqueria', ciclo: null, valores: {}, alarmas: [{ codigo: 'SENSOR_CONGELADO', severidad: 'alta', variable: 'T_gas_pv', mensaje: 'Sin cambio en 15 s', t: '2026-11-28T08:59:00Z' }, { codigo: 'SENSOR_CONGELADO', severidad: 'alta', variable: 'T_campana_int', mensaje: 'Sin cambio en 15 s' }] },
    { base: 'B08', horno: 'pesqueria', ciclo: null, valores: {} },
  ] });
  await new Promise((r) => setTimeout(r, 20));
  const f = st.foto();
  ok(f.alarmasActivas.length === 2 && f.alarmasActivas.every((a) => a.base === 'B07' && a.activa) && !!f.bases.B07.alarmas.SENSOR_CONGELADO && Object.keys(f.bases.B08.alarmas).length === 0, 'store: estado_inicial carga las alarmas activas por base');
  ok(f.registro.filter((r) => r.tipo === 'alarma').length === 2, 'store: las alarmas activas al conectar también entran al registro');
  st.alRecibir({ tipo: 'alarma', base: 'B07', t: '2026-11-28T09:00:10Z', codigo: 'SENSOR_CONGELADO', severidad: 'alta', variable: 'T_gas_pv', activa: false, mensaje: 'normal' });
  await new Promise((r) => setTimeout(r, 20));
  ok(st.foto().alarmasActivas.length === 1, 'store: una alarma cargada al conectar se normaliza con el mensaje `alarma` correspondiente');
}
// repetición CSV
{
  const f = parsearCSV('t_iso,base,variable,valor,calidad\n2026-11-01T08:00:00Z,B07,T_gas_pv,412.5,good\n2026-11-01T08:00:00Z,B07,T_gas_sp,420,good\n2026-11-01T08:00:05Z,B07,T_gas_pv,413,uncertain\nbasura');
  const g = agrupar(f);
  ok(f.length === 3 && g.length === 2 && g[0].msg.valores.T_gas_sp.v === 420 && g[1].msg.valores.T_gas_pv.q === 'uncertain', 'CSV de repetición: lectura y agrupado');
}
// importación de rollos (CSV y xlsx propio) y configuración
{
  const csv = '\uFEFFMaterial;RH- Espesor;RH- Ancho;RH- Peso Entrada;Reducción en frío;RH-Familia acero;Destino\nA1;1,0;1220;20;62;cs;Automotriz\nA2;0.7;1000;18;70;XX;general\nA3;0;1000;18;70;CS;general\n';
  const t = parsearTabla(csv), r = filasARollos(t, { familias: ['CS', 'IF'], destinos: { general: { nombre: 'Uso general' }, automotriz: { nombre: 'Automotriz' } } });
  ok(t.length === 4 && r.rollos.length === 2 && r.rollos[0].espesor === 1 && r.rollos.every((x) => x.sector === 'general' && x.familia === 'general') && r.avisos.length >= 1, 'importar CSV con ; y coma decimal: todo «acero general» (sin familia ni destino) y filas inválidas');
  const x = await leerXlsx(crearXlsx([{ nombre: 'R', filas: [['Material', 'RH- Espesor', 'RH- Ancho', 'RH- Peso Entrada', 'Reducción en frío'], ['Z9', 1.2, 1100, 22, 55], ['Z10', 0.9, 1000, 19, 0.6]] }]).buffer);
  const rx = filasARollos(x);
  ok(rx.rollos.length === 2 && rx.rollos[0].rollo === 'Z9' && rx.rollos[1].reduccion === 60, 'importar xlsx (ida y vuelta con crearXlsx; reducción en fracción → %)');
  ok(filasARollos([['a', 'b'], [1, 2]]).avisos[0].startsWith('Faltan columnas'), 'importar: avisa de columnas faltantes');
  ok(validarTags({ bases: { B07: { variables: { a: {}, b: {} } } } }).variables === 2, 'mapeo de tags: validación');
  let e = ''; try { validarTags({}); } catch (er) { e = er.message; }
  ok(e.includes('bases') && porDefecto().sectores.general.lo[0] === -Infinity, 'mapeo inválido avisa; la configuración por defecto conserva ±∞');
}
if (fallas) { console.log(`\n${fallas} pruebas fallaron`); process.exit(1); }
