// Planta en vivo: de la foto del store a las filas de la tabla (lógica pura, la usan la vista y la exportación).
// Umbrales y reglas de formato condicional de EJEMPLO (docs/05_planta_en_vivo.md); se pueden configurar aquí.
import { decision, umbral, SECTORES } from '../model.js';
import { HORNOS } from '../furnace.js';

export const CONFIG_TABLA = { ventanaTendenciaH: 2, factorViejo: 3, periodoS: 5 };   // ejemplo

export const FASES = {
  carga: { nombre: 'Carga', orden: 0 }, calentamiento: { nombre: 'Calentamiento', orden: 1 }, saturacion: { nombre: 'Saturación', orden: 2 },
  enfriamiento: { nombre: 'Enfriamiento', orden: 3 }, descarga: { nombre: 'Descarga', orden: 4 },
};
export const EN_PROCESO = ['calentamiento', 'saturacion', 'enfriamiento'];
export const HORNO_CORTO = { h2: 'H₂ AC', hnxAlta: 'HNx AC', hnx: 'HNx C' };   // AC = alta convección, C = convencional
export const nombreHorno = (k) => HORNOS[k]?.nombre || k || '—';
export const EVENTOS = {
  carga_lista: 'Carga lista', campana_interior_puesta: 'Campana interior puesta', purga: 'Purga',
  campana_calentamiento_puesta: 'Campana de calentamiento puesta', inicio_saturacion: 'Inicio de saturación',
  fin_saturacion: 'Fin de saturación', campana_enfriamiento_puesta: 'Campana de enfriamiento puesta', fin_ciclo: 'Fin de ciclo', descarga: 'Descarga',
};
export const VARIABLES = {
  T_gas_pv: ['T gas PV', '°C'], T_gas_sp: ['T gas SP', '°C'], T_campana_int: ['T campana', '°C'], vent_rpm: ['Ventilador', 'rpm'],
  H2_pct: ['H₂', '%'], punto_rocio: ['Punto de rocío', '°C'],
};
const SEV = { alta: 3, media: 2, baja: 1 };
// Qué celda marca cada alarma
const CELDA_ALARMA = { SENSOR_CONGELADO: 'tgas', SENSOR_FUERA_RANGO: 'tgas', DESVIACION_CONSIGNA: 'tgas', VENTILADOR_DETENIDO: 'vent', ATMOSFERA: 'atm', DOSIS_INSUFICIENTE: 'eta', RIESGO_ALTO: 'p' };

const ms = (s) => (s ? Date.parse(s) : null);
const sector = (d) => (SECTORES[d] ? d : 'general');

// "Ahora" de la planta: el sello de tiempo más reciente de cualquier base (en la demo es tiempo simulado)
export function ahoraDe(foto) {
  let t = 0;
  for (const b of Object.values(foto.bases)) for (const v of Object.values(b.valores)) { const x = ms(v.t); if (x > t) t = x; }
  return t || null;
}

export function derivarBase(b, tRef) {
  const v = b.valores || {}, val = (k) => (v[k] && Number.isFinite(v[k].v) ? v[k].v : null);
  const plan = b.plan, fase = b.fase || null;
  const tCiclo = plan && tRef ? (tRef - ms(plan.inicio_ciclo)) / 3.6e6 : null;
  const finSat = ms(plan?.fin_saturacion);
  const est = b.estimacion?.rollos || [];
  const post = fase === 'enfriamiento' || fase === 'descarga';
  const rollos = (b.carga || []).map((c) => {
    const e = est.find((r) => r.posicion === c.posicion) || null;
    const margen = e && e.dosis_req > 0 ? e.dosis / e.dosis_req : null;
    return { ...c, est: e, margen, dec: e ? decision(e, sector(c.destino)) : null, umbral: umbral(sector(c.destino)) };
  });
  const conEst = rollos.filter((r) => r.est);
  const critico = conEst.length ? conEst.reduce((a, r) => (r.margen < a.margen ? r : a)) : null;
  const peor = conEst.length ? conEst.reduce((a, r) => (r.est.p90 > a.est.p90 ? r : a)) : null;
  const eta = ms(critico?.est.eta_dosis);
  // La ETA se extrapola con la tasa de dosis reciente, que sigue creciendo al inicio de la saturación: solo se
  // recomienda extender a partir de la mitad de la saturación planeada (regla de ejemplo)
  const iniSat = ms(plan?.inicio_saturacion), mitad = iniSat && finSat ? (iniSat + finSat) / 2 : null;
  const etaTarde = fase === 'saturacion' && critico && critico.margen < 1 && tRef >= mitad && (!eta || (finSat && eta > finSat));
  const alarmas = Object.values(b.alarmas || {}).sort((a, c) => (SEV[c.severidad] || 0) - (SEV[a.severidad] || 0));
  const activa = (cod) => alarmas.some((a) => a.codigo === cod);

  // Acción recomendada (texto corto) y su nivel de estado
  let accion = { texto: '—', corto: '—', nivel: null };
  if (fase === 'carga') accion = { texto: 'Cargando', corto: 'Carga', nivel: null };
  else if (fase === 'calentamiento') accion = { texto: 'En curso', corto: 'En curso', nivel: null };
  else if (fase === 'saturacion') {
    const nh = eta && finSat ? Math.max(1, Math.ceil((eta - finSat) / 3.6e6)) : null;
    if (critico && critico.margen >= 1) accion = { texto: 'Listo para enfriar', corto: 'Enfriar', nivel: 'ok' };
    // Más de 12 h es una extrapolación poco creíble (la tasa de dosis aún sube): se dice «> 12 h»
    else if (etaTarde) accion = nh && nh <= 12 ? { texto: `Extender ${nh} h`, corto: `+${nh} h`, nivel: 'aviso' } : { texto: 'Extender > 12 h', corto: '> 12 h', nivel: 'aviso' };
    else accion = { texto: 'En curso', corto: 'En curso', nivel: null };
  } else if (post && peor) {
    const nivel = activa('DOSIS_INSUFICIENTE') ? 'critico' : peor.dec.nivel;
    accion = nivel === 'ok' ? { texto: 'Enviar', corto: 'Enviar', nivel } : { texto: 'A laboratorio', corto: 'A lab.', nivel };
  }

  // Datos viejos: sin muestra nueva en más de factorViejo × el periodo de la base
  const serie = b.serie?.T_gas_pv || [];
  const periodo = serie.length > 1 ? Math.max(1000, ms(serie.at(-1)[0]) - ms(serie.at(-2)[0])) : CONFIG_TABLA.periodoS * 1000;
  const viejo = (k) => !!(v[k] && tRef && tRef - ms(v[k].t) > CONFIG_TABLA.factorViejo * periodo);

  // Formato condicional por celda
  const marcas = {};
  for (const a of alarmas) { const c = CELDA_ALARMA[a.codigo]; if (c) marcas[c] = c === 'atm' || (c === 'p' && marcas[c] !== 'critico') ? 'aviso' : 'critico'; }
  if (!marcas.eta && etaTarde) marcas.eta = 'aviso';
  if (post && peor && peor.dec.nivel !== 'ok') marcas.p = peor.dec.nivel === 'critico' ? 'critico' : (marcas.p || 'aviso');
  if (critico && critico.margen >= 1) marcas.dosis = 'ok';
  if (alarmas.length) marcas.alarmas = alarmas.some((x) => x.severidad === 'alta') ? 'critico' : 'aviso';
  for (const [k, c] of [['T_gas_pv', 'tgas'], ['T_campana_int', 'tcamp'], ['vent_rpm', 'vent'], ['punto_rocio', 'atm']]) if (!marcas[c] && viejo(k)) marcas[c] = 'viejo';

  // Rollos en riesgo: después de la saturación los que no salen "Enviar"; en saturación, los que no llegan a tiempo
  const enRiesgo = rollos.filter((r) => r.est && ((post && (r.dec.nivel !== 'ok' || activa('DOSIS_INSUFICIENTE'))) || (etaTarde && r.margen < 1)));
  const caidos = Object.keys(v).filter((k) => v[k].q === 'bad' || viejo(k) || alarmas.some((a) => a.variable === k && /^SENSOR_/.test(a.codigo)));

  const desde = tRef ? tRef - CONFIG_TABLA.ventanaTendenciaH * 3.6e6 : 0;
  return {
    id: b.base, b, nave: b.nave || '—', horno: b.horno, fase, tCiclo, finSat, plan,
    pv: val('T_gas_pv'), sp: val('T_gas_sp'), tcamp: val('T_campana_int'), vent: val('vent_rpm'), h2: val('H2_pct'), rocio: val('punto_rocio'),
    tendencia: serie.filter(([t]) => ms(t) >= desde).map(([t, y]) => [ms(t), y]),
    rollos, critico, peor, eta, etaTarde, accion, alarmas, marcas, enRiesgo, caidos, post,
    tFrio: critico?.est.T_frio ?? null, margen: critico?.margen ?? null,
  };
}

export function derivar(foto) {
  const tRef = ahoraDe(foto);
  const filas = Object.values(foto.bases).sort((a, c) => a.base.localeCompare(c.base)).map((b) => derivarBase(b, tRef));
  const cuenta = (f) => filas.filter((x) => x.fase === f).length;
  return {
    tRef, filas,
    hayCampana: filas.some((f) => f.tcamp !== null),
    kpi: {
      total: filas.length, activas: filas.filter((f) => EN_PROCESO.includes(f.fase)).length,
      calentamiento: cuenta('calentamiento'), saturacion: cuenta('saturacion'), enfriamiento: cuenta('enfriamiento'),
      riesgo: filas.reduce((s, f) => s + f.enRiesgo.length, 0),
      alarmas: foto.alarmasActivas.length, altas: foto.alarmasActivas.filter((a) => a.severidad === 'alta').length,
      caidos: filas.reduce((s, f) => s + f.caidos.length, 0),
    },
  };
}

// ---------- Exportación (tabla visible: bases y sus rollos, con unidades en el encabezado) ----------
const r1 = (x, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p100 = (x) => (x === null || x === undefined ? null : r1(100 * x, 3));
export const fechaHora = (t) => {
  if (!t) return null;
  const d = new Date(t), z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
};

export function hojasExport(filas, { hayCampana = false, fuente = 'demo', tRef = null, filtros = '' } = {}) {
  const cabB = ['Base', 'Nave', 'Horno', 'Fase', 't ciclo (h)', 'T gas PV (°C)', 'T gas SP (°C)', ...(hayCampana ? ['T campana (°C)'] : []), 'H₂ (%)', 'Punto de rocío (°C)',
    'Ventilador (rpm)', 'T frío est. (°C)', 'Dosis / requerida (–)', 'ETA dosis (hora local)', 'Fin de saturación plan (hora local)', 'P(fuera) media (%)', 'P(fuera) P10 (%)', 'P(fuera) P90 (%)',
    'Acción', 'Alarmas activas (n)', 'Alarma más severa'];
  const filaB = (f) => [f.id, f.nave, nombreHorno(f.horno), FASES[f.fase]?.nombre || f.fase, r1(f.tCiclo, 2), r1(f.pv), r1(f.sp), ...(hayCampana ? [r1(f.tcamp)] : []), r1(f.h2), r1(f.rocio),
    r1(f.vent, 0), r1(f.tFrio), r1(f.margen, 3), fechaHora(f.eta), fechaHora(f.finSat), p100(f.peor?.est.p), p100(f.peor?.est.p10), p100(f.peor?.est.p90),
    f.accion.texto, f.alarmas.length, f.alarmas[0]?.codigo || null];
  const cabR = ['Base', 'Posición', 'Rollo', 'Familia', 'Espesor (mm)', 'Ancho (mm)', 'Peso (t)', 'Reducción (%)', 'Destino', 'T frío est. (°C)', 'Dosis (h-eq)', 'Dosis requerida (h-eq)',
    'Dosis / requerida (–)', 'ETA dosis (hora local)', 'P(fuera) media (%)', 'P(fuera) P10 (%)', 'P(fuera) P90 (%)', 'Decisión'];
  const filasR = filas.flatMap((f) => f.rollos.map((r) => [f.id, r.posicion, r.rollo, r.familia, r.espesor, r.ancho, r.peso, r.reduccion, SECTORES[r.destino]?.nombre || r.destino,
    r1(r.est?.T_frio), r1(r.est?.dosis, 3), r1(r.est?.dosis_req, 3), r1(r.margen, 3), fechaHora(ms(r.est?.eta_dosis)), p100(r.est?.p), p100(r.est?.p10), p100(r.est?.p90), r.dec?.texto || null]));
  return [
    { nombre: 'Bases', filas: [cabB, ...filas.map(filaB)], anchos: cabB.map((c) => Math.max(9, Math.min(24, c.length + 2))) },
    { nombre: 'Rollos', filas: [cabR, ...filasR], anchos: cabR.map((c) => Math.max(9, Math.min(24, c.length + 2))) },
    { nombre: 'Notas', filas: [['Campo', 'Valor'], ['Fuente', fuente], ['Hora de la planta', fechaHora(tRef)], ['Filtros', filtros || 'ninguno'],
      ['Aviso', fuente === 'demo' ? 'Datos simulados de EJEMPLO: no son de Ternium.' : 'Datos del gateway; umbrales y costos de ejemplo.'],
      ['Umbrales', 'P(fuera) y reglas de alarma de ejemplo (docs/05_planta_en_vivo.md); configurables.']], anchos: [20, 70] },
  ];
}
// Una sola tabla "ordenada" (una fila por rollo con los datos de su base): lo más cómodo para filtrar en Excel
export function tablaPlana(hojas) {
  const [B, R] = hojas, cabB = B.filas[0], porBase = new Map(B.filas.slice(1).map((f) => [f[0], f]));
  return [[...cabB, ...R.filas[0].slice(1)], ...R.filas.slice(1).map((r) => [...porBase.get(r[0]), ...r.slice(1)])];
}
