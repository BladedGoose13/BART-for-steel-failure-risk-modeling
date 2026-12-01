// En vivo: todas las bases y sus rollos conectados a la capa src/datos/ (FuenteDemo por defecto, Gateway si se
// configura). Indicadores arriba y cuatro pestañas: Bases (tabla tipo hoja de cálculo paginada que cabe en pantalla,
// cajón de detalle, exportación a Excel), Alarmas (activas), Tendencias (una base) y Eventos (registro).
import { store } from './datos/store.js';
import { conectar, asegurarFuente, fuenteActual, suscribirFuente, ponerVelocidad, inyectarFalla, urlGuardada, VELOCIDADES } from './datos/conexion.js';
import { derivar, hojasExport, tablaPlana, FASES, EN_PROCESO, HORNO_CORTO, nombreHorno, EVENTOS, VARIABLES, fechaHora } from './datos/tabla.js';
import { crearXlsx, crearCSV, crearTSV, descargar } from './excel.js';
import { SECTORES } from './model.js';
import { HORNOS, HORNOS_VIVO } from './furnace.js';
import { Grafica, Relleno } from './charts.jsx';
import { n, pct, Switch, Icono } from './ui.jsx';
import { Pestanas, panelDe } from './lateral.jsx';

const { useState, useEffect, useMemo, useRef, useCallback, useSyncExternalStore } = React;
const FRIO = '#2394c4', CAL = '#e06a00', GRIS = '#5f676a';
const FILA = { normal: 28, compacta: 22 };
const SEV = { alta: 3, media: 2, baja: 1 };
const CORTO = { SENSOR_CONGELADO: 'Congelado', SENSOR_FUERA_RANGO: 'Rango', DESVIACION_CONSIGNA: 'Desviación', VENTILADOR_DETENIDO: 'Ventilador', ATMOSFERA: 'Atmósfera', DOSIS_INSUFICIENTE: 'Dosis', RIESGO_ALTO: 'Riesgo' };
const FASE_CORTA = { calentamiento: 'Calent.', saturacion: 'Satur.', enfriamiento: 'Enfr.' };
const FALLAS_DEMO = [['ventilador_detenido', 'Ventilador detenido'], ['termopar_congelado', 'Termopar congelado'], ['rocio_alto', 'Punto de rocío alto'], ['h2_bajo', 'H₂ bajo']];

const num = (v, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : n(v, d));
// Hora local; si cae otro día que la hora de la planta, se agrega «+N d»
export function hora(t, tRef) {
  if (!t) return '—';
  const d = new Date(t), hm = d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
  const dia = (x) => Math.floor((x - new Date(x).getTimezoneOffset() * 6e4) / 864e5), dd = tRef ? dia(t) - dia(tRef) : 0;
  return dd ? `${hm} ${dd > 0 ? '+' : '−'}${Math.abs(dd)} d` : hm;
}
const posLog = (v) => ((Math.log10(Math.max(v, 1e-4)) + 4) / 4) * 100;

// Estado de la fuente (se refresca a 1 Hz: el error y el reintento del gateway no llegan como mensajes)
export function useFuente() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((x) => x + 1), q = suscribirFuente(f), i = setInterval(f, 1000); return () => { q(); clearInterval(i); }; }, []);
  const f = fuenteActual();
  return f ? { nombre: f.nombre, velocidad: f.velocidad, url: f.url, ...f.estado() } : null;
}
export const nivelFuente = (e) => (!e ? 'tenue' : e.error ? 'critico' : e.conectado ? (e.nombre === 'demo' ? 'ok' : 'ok') : 'aviso');
export const textoFuente = (e) => (!e ? 'Demo · datos simulados' : e.nombre === 'demo' ? `Demo · ×${n(e.velocidad)} · ejemplo` : e.nombre === 'repeticion' ? `Repetición CSV · ×${n(e.velocidad)}${e.terminado ? ' · terminó' : ''}` : e.conectado ? `En vivo${e.latenciaMs != null ? ` · ${n(e.latenciaMs)} ms` : ''}` : 'Gateway · sin conexión');

// Columnas: id, título, unidad, valor para ordenar; `sec` = se oculta en móvil; `opcional` = solo si hay señal
const COLS = [
  { id: 'base', t: 'Base', ord: (f) => f.id },
  { id: 'horno', t: 'Horno', ord: (f) => f.horno, sec: true },
  { id: 'fase', t: 'Fase', ord: (f) => FASES[f.fase]?.orden ?? 9 },
  { id: 'tciclo', t: 't ciclo', u: 'h', ord: (f) => f.tCiclo, sec: true },
  { id: 'tgas', t: 'T gas', u: 'PV / SP °C', ord: (f) => f.pv },
  { id: 'tend', t: 'Tendencia', u: 'T gas 2 h', sec: true },
  { id: 'tcamp', t: 'T campana', u: '°C', ord: (f) => f.tcamp, sec: true, opcional: true },
  { id: 'atm', t: 'Atmósfera', u: 'H₂ % · rocío', ord: (f) => f.rocio, sec: true },
  { id: 'vent', t: 'Ventilador', tc: 'Vent.', u: 'rpm', ord: (f) => f.vent, sec: true },
  { id: 'tfrio', t: 'T frío est.', tc: 'T frío', u: '°C', ord: (f) => f.tFrio, sec: true },
  { id: 'dosis', t: 'Dosis', u: '/ requerida', ord: (f) => f.margen },
  { id: 'eta', t: 'ETA dosis', tc: 'ETA', u: 'hora', ord: (f) => f.eta, sec: true },
  { id: 'p', t: 'P(fuera)', u: 'media · P10–P90', ord: (f) => f.peor?.est.p90 },
  { id: 'accion', t: 'Acción', ord: (f) => f.accion.texto, sec: true },
  { id: 'alarmas', t: 'Alarmas', ord: (f) => (f.alarmas.length ? 10 * (SEV[f.alarmas[0].severidad] || 0) + f.alarmas.length : 0) },
];

// ---------- Piezas de celda ----------
function Tendencia({ pts, marca }) {
  if (pts.length < 2) return <span className="tenue">—</span>;
  const W = 64, H = 16, x0 = pts[0][0], x1 = pts.at(-1)[0] || x0 + 1;
  let lo = Infinity, hi = -Infinity;
  for (const [, y] of pts) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  if (hi - lo < 20) { const c = (hi + lo) / 2; lo = c - 10; hi = c + 10; }
  const paso = Math.max(1, Math.floor(pts.length / 48));
  const d = pts.filter((_, i) => i % paso === 0 || i === pts.length - 1).map(([x, y], i) => `${i ? 'L' : 'M'}${(((x - x0) / Math.max(1, x1 - x0)) * W).toFixed(1)},${(H - 1 - ((y - lo) / (hi - lo)) * (H - 2)).toFixed(1)}`).join('');
  return <svg className={`mini ${marca || ''}`} width={W} height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"><path d={d} vectorEffect="non-scaling-stroke" /></svg>;
}
export function Dosis({ m }) {
  if (m === null || m === undefined) return <span className="tenue">—</span>;
  return <span className={`dosis ${m >= 1 ? 'llega' : ''}`}><i><b style={{ width: `${Math.min(1, m) * 100}%` }} /></i><span className="mono">{n(m, 2)}</span></span>;
}
export function Riesgo({ est, umbral }) {
  if (!est) return <span className="tenue">—</span>;
  return (
    <span className="riesgo" title={`media ${pct(est.p)} · P10–P90 ${pct(est.p10)}–${pct(est.p90)}`}>
      <span className="mono">{pct(est.p)}</span>
      <i>{umbral != null && <em style={{ left: `${posLog(umbral)}%` }} />}<b style={{ left: `${posLog(est.p10)}%`, width: `${Math.max(2, posLog(est.p90) - posLog(est.p10))}%` }} /><u style={{ left: `${posLog(est.p)}%` }} /></i>
    </span>
  );
}
export const Fase = ({ f }) => (f ? <span className={`fase f-${f}`} title={FASES[f]?.nombre}><Corto l={FASES[f]?.nombre || f} c={FASE_CORTA[f]} /></span> : <span className="tenue">—</span>);
const Corto = ({ l, c }) => (c && c !== l ? <><span className="largo">{l}</span><span className="corto">{c}</span></> : l);
export const Accion = ({ a }) => <span className="accion" title={a.texto}>{a.nivel && <i className={`punto ${a.nivel}`} />}<Corto l={a.texto} c={a.corto} /></span>;
const Alarmas = ({ l }) => (l.length ? <span className="alarmas" title={l.map((a) => `${a.codigo}: ${a.mensaje}`).join('\n')}><b className="mono">{l.length}</b>{CORTO[l[0].codigo] || l[0].codigo}</span> : <span className="tenue">—</span>);

function celda(c, f, tRef) {
  switch (c) {
    case 'base': return <b className="mono">{f.id}</b>;
    case 'horno': return <span title={nombreHorno(f.horno)}>{HORNO_CORTO[f.horno] || f.horno || '—'}</span>;
    case 'fase': return <Fase f={f.fase} />;
    case 'tciclo': return <span className="mono">{num(f.tCiclo, 1)}</span>;
    case 'tgas': return <span className="mono">{num(f.pv, 1)}<em> / {num(f.sp, 0)}</em></span>;
    case 'tend': return <Tendencia pts={f.tendencia} marca={f.marcas.tgas} />;
    case 'tcamp': return <span className="mono">{num(f.tcamp, 0)}</span>;
    case 'atm': return <span className="mono">{num(f.h2, 1)}<em> · {num(f.rocio, 0)}</em></span>;
    case 'vent': return <span className="mono">{num(f.vent, 0)}</span>;
    case 'tfrio': return <span className="mono">{num(f.tFrio, 0)}</span>;
    case 'dosis': return <Dosis m={f.margen} />;
    case 'eta': return <span className="mono">{f.critico && f.margen >= 1 ? 'lograda' : hora(f.eta, tRef)}</span>;
    case 'p': return <span className={f.post ? '' : 'previo'} title={f.post ? undefined : 'Riesgo si se enfriara ahora (la decisión cuenta después de la saturación)'}><Riesgo est={f.peor?.est} umbral={f.peor?.umbral} /></span>;
    case 'accion': return <Accion a={f.accion} />;
    case 'alarmas': return <Alarmas l={f.alarmas} />;
    default: return null;
  }
}
function celdaRollo(c, r, f, tRef) {
  switch (c) {
    case 'tfrio': return <span className="mono">{num(r.est?.T_frio, 0)}</span>;
    case 'dosis': return <Dosis m={r.margen} />;
    case 'eta': return <span className="mono">{r.margen >= 1 ? 'lograda' : hora(r.est?.eta_dosis ? Date.parse(r.est.eta_dosis) : null, tRef)}</span>;
    case 'p': return <span className={f.post ? '' : 'previo'}><Riesgo est={r.est} umbral={r.umbral} /></span>;
    case 'accion': return r.dec && (f.fase === 'enfriamiento' || f.fase === 'descarga') ? <Accion a={{ texto: r.dec.texto, nivel: r.dec.nivel }} /> : <span className="tenue">—</span>;
    default: return null;
  }
}

// Alto disponible de un elemento (para calcular cuántas filas caben). Ref de función: el elemento puede montarse
// y desmontarse al cambiar de pestaña.
function useAlto() {
  const [h, setH] = useState(0), ro = useRef(null);
  const ref = useCallback((el) => {
    if (ro.current) { ro.current.disconnect(); ro.current = null; }
    if (!el) return;
    ro.current = new ResizeObserver(([e]) => setH(Math.floor(e.contentRect.height)));
    ro.current.observe(el);
  }, []);
  return [ref, h];
}
// Paginación compacta (anterior · n/N · siguiente)
function Paginas({ pag, total, poner }) {
  if (total <= 1) return null;
  return (
    <span className="pv-pag" aria-label="Páginas">
      <button className="icono" onClick={() => poner(Math.max(0, pag - 1))} disabled={pag === 0} aria-label="Página anterior"><Icono.abajo t={14} /></button>
      <span className="mono">{pag + 1}/{total}</span>
      <button className="icono" onClick={() => poner(Math.min(total - 1, pag + 1))} disabled={pag === total - 1} aria-label="Página siguiente"><Icono.abajo t={14} /></button>
    </span>
  );
}

// pestana: bases | alarmas | tendencias | eventos (la elige la navegación; ver src/navegacion.js)
export function PlantaEnVivo({ abrirEnSimulador, abrirVivo, foco, consumirFoco, avisar, movil, pestana, ir }) {
  useEffect(() => { asegurarFuente(); }, []);
  const foto = useSyncExternalStore(store.suscribir, store.foto);
  const fuente = useFuente();
  const d = useMemo(() => derivar(foto), [foto]);
  const [filtros, setFiltros] = useState({ nave: 'todas', horno: 'todos', fase: 'todas', alarma: false, riesgo: false, buscar: '' });
  const [orden, setOrden] = useState({ col: 'base', dir: 1 });
  const [abiertas, setAbiertas] = useState(() => new Set());
  const [sel, setSel] = useState(null);
  const [rolloSel, setRolloSel] = useState(null);   // posición del rollo marcado al volver del Horno 3D en vivo
  const buscarEn = useRef(null);                    // base cuya página hay que mostrar
  const [densidadPref, setDensidad] = useState(null);   // null = automática
  const [pagina, setPagina] = useState(0);
  const [refCuerpo, altoCuerpo] = useAlto();
  const filtrar = (k, v) => { setFiltros((f) => ({ ...f, [k]: v })); setPagina(0); };

  const cols = COLS.filter((c) => (!c.opcional || d.hayCampana) && (!movil || !c.sec));
  const naves = [...new Set(d.filas.map((f) => f.nave))].sort();
  const q = filtros.buscar.trim().toLowerCase();
  const visibles = d.filas.filter((f) => (filtros.nave === 'todas' || f.nave === filtros.nave) && (filtros.horno === 'todos' || f.horno === filtros.horno)
    && (filtros.fase === 'todas' || f.fase === filtros.fase) && (!filtros.alarma || f.alarmas.length) && (!filtros.riesgo || f.enRiesgo.length)
    && (!q || f.id.toLowerCase().includes(q) || f.rollos.some((r) => String(r.rollo).toLowerCase().includes(q) || r.familia.toLowerCase() === q)));
  const colOrd = COLS.find((c) => c.id === orden.col) || COLS[0];
  const ordenadas = [...visibles].sort((a, b) => {
    const x = colOrd.ord(a), y = colOrd.ord(b);
    if (x === y || (x == null && y == null)) return a.id.localeCompare(b.id);
    if (x == null) return 1; if (y == null) return -1;
    return (x < y ? -1 : 1) * orden.dir;
  });

  // Densidad y páginas: todo cabe en la pantalla (sin scroll); si no caben ni compactas, se pagina
  const grupos = ordenadas.map((f) => ({ f, n: 1 + (abiertas.has(f.id) ? f.rollos.length : 0) }));
  const total = grupos.reduce((s, g) => s + g.n, 0), libre = Math.max(0, altoCuerpo - 34);
  const densidad = densidadPref || (movil || total * FILA.normal <= libre ? 'normal' : 'compacta');
  const cap = movil ? Infinity : Math.max(3, Math.floor(libre / FILA[densidad]));
  const paginas = [[]];
  let usado = 0;
  for (const g of grupos) { if (usado + g.n > cap && paginas.at(-1).length) { paginas.push([]); usado = 0; } paginas.at(-1).push(g.f); usado += g.n; }
  const pag = Math.min(pagina, paginas.length - 1), enPagina = paginas[pag] || [];
  const elegida = sel ? d.filas.find((f) => f.id === sel) : null;

  // Lleva a la base en la pestaña Bases (desde Alarmas, Tendencias o Eventos) y abre su detalle
  const irA = (id) => { setSel(id); const k = paginas.findIndex((p) => p.some((f) => f.id === id)); if (k >= 0) setPagina(k); if (pestana !== 'bases') ir({ pestana: 'bases' }); };
  const alternarRollos = (id) => setAbiertas((s) => { const t = new Set(s); t.has(id) ? t.delete(id) : t.add(id); return t; });
  const teclas = (e) => {
    if (e.target.closest('input, select, button')) return;
    const i = ordenadas.findIndex((f) => f.id === sel);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = Math.max(0, Math.min(ordenadas.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1))); if (ordenadas[j]) irA(ordenadas[j].id); }
    else if (e.key === 'Enter' && sel) alternarRollos(sel);
    else if (e.key === 'Escape') setSel(null);
  };
  useEffect(() => { if (sel && !d.filas.some((f) => f.id === sel)) setSel(null); }, [d.filas.length]);
  // Volver desde el Horno 3D en vivo: la base (y su rollo) quedan elegidas, con sus rollos desplegados y a la vista
  useEffect(() => {
    if (!foco) return;
    setSel(foco.base); setRolloSel(foco.posicion); buscarEn.current = foco.base;
    if (foco.posicion != null) setAbiertas((s) => new Set(s).add(foco.base));
    consumirFoco();
  }, [foco]);
  useEffect(() => {
    if (!buscarEn.current) return;
    const k = paginas.findIndex((p) => p.some((f) => f.id === buscarEn.current));
    if (k >= 0) { setPagina(k); buscarEn.current = null; }
  }, [paginas.length, abiertas, d.filas.length, altoCuerpo]);
  useEffect(() => { if (!sel) setRolloSel(null); }, [sel]);

  const textoFiltros = [filtros.nave !== 'todas' && filtros.nave, filtros.horno !== 'todos' && nombreHorno(filtros.horno), filtros.fase !== 'todas' && FASES[filtros.fase].nombre,
    filtros.alarma && 'con alarma', filtros.riesgo && 'en riesgo', q && `búsqueda «${q}»`].filter(Boolean).join(' · ');
  const exportar = (tipo) => {
    const hojas = hojasExport(ordenadas, { hayCampana: d.hayCampana, fuente: fuente?.nombre || 'demo', tRef: d.tRef, filtros: textoFiltros });
    const nombre = `planta_en_vivo_${(fechaHora(d.tRef) || 'sin-datos').replace(/[: ]/g, '-')}`;
    if (tipo === 'xlsx') descargar(crearXlsx(hojas), `${nombre}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    else if (tipo === 'csv') descargar(crearCSV(tablaPlana(hojas)), `${nombre}.csv`, 'text/csv;charset=utf-8');
    else navigator.clipboard?.writeText(crearTSV(hojas[0].filas)).then(() => avisar('Tabla copiada: pégala en Excel'), () => avisar('El navegador no permitió copiar'));
  };
  const sinDatos = !d.filas.length;
  const alarma = foto.registro.find((r) => r.tipo === 'alarma' && /activa$/.test(r.texto));
  const nAlarmas = foto.alarmasActivas.length;

  return (
    <div className={`planta d-${densidad}`}>
      <Pestanas vista="en-vivo" pestana={pestana} ir={ir} resumenes={{ alarmas: nAlarmas ? n(nAlarmas) : '' }} />
      <Indicadores d={d} fuente={fuente} />
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{alarma ? `Alarma ${alarma.severidad === 'alta' ? 'alta' : 'de aviso'} en ${alarma.base}: ${alarma.mensaje}` : 'Sin alarmas activas recientes'}</p>
      {pestana === 'alarmas' && <PestanaAlarmas foto={foto} d={d} irA={irA} movil={movil} />}
      {pestana === 'tendencias' && <PestanaTendencias d={d} sel={sel} setSel={setSel} irA={irA} />}
      {pestana === 'eventos' && <PestanaEventos foto={foto} irA={irA} movil={movil} />}
      {pestana === 'bases' && (<div className="pv-panel pv-bases" {...panelDe('bases')} onKeyDown={teclas}>
      <div className="pv-filtros" role="toolbar" aria-label="Filtros de la tabla">
        <Selector etiqueta="Nave" valor={filtros.nave} cambiar={(v) => filtrar('nave', v)} opciones={[['todas', 'Todas las naves'], ...naves.map((x) => [x, x])]} />
        <Selector etiqueta="Horno" valor={filtros.horno} cambiar={(v) => filtrar('horno', v)} opciones={[['todos', 'Todos los hornos'], ...HORNOS_VIVO.map((k) => [k, HORNO_CORTO[k]])]} />
        <Selector etiqueta="Fase" valor={filtros.fase} cambiar={(v) => filtrar('fase', v)} opciones={[['todas', 'Todas las fases'], ...Object.entries(FASES).map(([k, v]) => [k, v.nombre])]} />
        <label className="pv-chk"><input type="checkbox" checked={filtros.alarma} onChange={(e) => filtrar('alarma', e.target.checked)} />Con alarma</label>
        <label className="pv-chk"><input type="checkbox" checked={filtros.riesgo} onChange={(e) => filtrar('riesgo', e.target.checked)} />En riesgo</label>
        <input className="pv-buscar" type="search" placeholder="Buscar base o rollo" value={filtros.buscar} onChange={(e) => filtrar('buscar', e.target.value)} aria-label="Buscar base o rollo" />
        <span className="espacio" />
        <Paginas pag={pag} total={paginas.length} poner={setPagina} />
        {!movil && <button className="icono" aria-pressed={densidad === 'compacta'} onClick={() => setDensidad(densidad === 'compacta' ? 'normal' : 'compacta')} title={`Filas ${densidad === 'compacta' ? 'normales' : 'compactas'}`} aria-label="Densidad de filas"><Icono.filas /></button>}
        <button className="icono" onClick={() => exportar('tsv')} title="Copiar la tabla (se pega en Excel)" aria-label="Copiar la tabla"><Icono.copiar /></button>
        <button className="boton chico" data-exportar="xlsx" onClick={() => exportar('xlsx')} disabled={sinDatos} title="Bases y rollos visibles, con unidades"><Icono.bajar t={14} />Excel</button>
        <button className="boton chico" data-exportar="csv" onClick={() => exportar('csv')} disabled={sinDatos} title="CSV UTF-8, una fila por rollo">CSV</button>
      </div>

      <div className="pv-cuerpo" ref={refCuerpo}>
        {sinDatos ? (
          <div className="pv-vacio">
            {fuente?.error ? <><b>Sin datos de la fuente</b><span>{fuente.error}</span></> : <><b>Conectando…</b><span>Esperando la foto inicial de las bases</span></>}
          </div>
        ) : (
          <div className="pv-tabla" tabIndex={0} aria-label="Tabla de bases (flechas para moverse, Enter despliega los rollos)">
            <table className="hoja">
              <thead>
                <tr>{cols.map((c) => (
                  <th key={c.id} className={`c-${c.id}`} aria-sort={orden.col === c.id ? (orden.dir > 0 ? 'ascending' : 'descending') : undefined}>
                    {c.ord ? <button onClick={() => setOrden((o) => ({ col: c.id, dir: o.col === c.id ? -o.dir : 1 }))} title={`Ordenar por ${c.t}`}><Corto l={c.t} c={c.tc} />{orden.col === c.id && <i>{orden.dir > 0 ? '▲' : '▼'}</i>}</button> : <span>{c.t}</span>}
                    {c.u && <small>{c.u}</small>}
                  </th>
                ))}</tr>
              </thead>
              <tbody>
                {enPagina.map((f) => [
                  <tr key={f.id} data-base={f.id} className={`pv-fila ${sel === f.id ? 'sel' : ''}`} onClick={() => setSel(sel === f.id ? null : f.id)} aria-selected={sel === f.id}>
                    {cols.map((c) => (
                      <td key={c.id} className={`c-${c.id} ${f.marcas[c.id] ? `m-${f.marcas[c.id]}` : ''}`} data-col={c.id}>
                        {c.id === 'base' ? (
                          <span className="pv-base">
                            <button className={`pv-expandir ${abiertas.has(f.id) ? 'abierta' : ''}`} onClick={(e) => { e.stopPropagation(); alternarRollos(f.id); }} aria-expanded={abiertas.has(f.id)} aria-label={`Rollos de ${f.id}`} disabled={!f.rollos.length}><Icono.abajo t={12} /></button>
                            <button className="pv-ver3d" onClick={(e) => { e.stopPropagation(); abrirVivo({ base: f.id, posicion: f.critico ? f.critico.posicion : null }); }} title={`Ver ${f.id} en el Horno 3D (modo en vivo)`} aria-label={`Ver la base ${f.id} en el Horno 3D`}>{celda(c.id, f, d.tRef)}</button>
                          </span>
                        ) : celda(c.id, f, d.tRef)}
                      </td>
                    ))}
                  </tr>,
                  ...(abiertas.has(f.id) ? f.rollos.map((r) => <FilaRollo key={`${f.id}-${r.posicion}`} r={r} f={f} cols={cols} tRef={d.tRef} sel={sel === f.id} foco={sel === f.id && rolloSel === r.posicion} abrir={() => abrirVivo({ base: f.id, posicion: r.posicion, pestana: 'rollo' })} />) : []),
                ])}
                {!enPagina.length && <tr><td colSpan={cols.length} className="tenue pv-ninguna">Ninguna base coincide con los filtros</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        {elegida && <Detalle f={elegida} tRef={d.tRef} cerrar={() => setSel(null)} abrir={() => abrirEnSimulador(elegida.b)} ver3d={() => abrirVivo({ base: elegida.id, posicion: elegida.critico ? elegida.critico.posicion : null })} demo={fuente?.nombre === 'demo'} avisar={avisar} />}
      </div>
      </div>)}
    </div>
  );
}

function FilaRollo({ r, f, cols, tRef, sel, foco, abrir }) {
  const k = Math.max(1, cols.findIndex((c) => ['tfrio', 'dosis'].includes(c.id)));
  return (
    <tr className={`pv-sub ${sel ? 'sel' : ''} ${foco ? 'foco' : ''}`} data-rollo={r.rollo} data-posicion={r.posicion} onClick={abrir} title={`Ver este rollo en el Horno 3D (modo en vivo)`}>
      <td colSpan={k} className="pv-sub-nom"><span><b className="mono">{r.posicion}</b><span className="mono">{r.rollo}</span><span>{r.familia} {n(r.espesor, 2)} × {n(r.ancho)}</span><em>{SECTORES[r.destino]?.nombre || r.destino}</em></span></td>
      {cols.slice(k).map((c) => <td key={c.id} className={`c-${c.id}`}>{celdaRollo(c.id, r, f, tRef)}</td>)}
    </tr>
  );
}

function Selector({ etiqueta, valor, cambiar, opciones }) {
  return (
    <label className="pv-sel" title={etiqueta}>
      <select aria-label={etiqueta} value={valor} onChange={(e) => cambiar(e.target.value)}>{opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </label>
  );
}

// ---------- Indicadores y fuente ----------
function Indicadores({ d, fuente }) {
  const k0 = d.kpi, vacio = !k0.total;
  const k = vacio ? Object.fromEntries(Object.keys(k0).map((x) => [x, null])) : k0;   // sin datos: «—» en vez de ceros
  const [url, setUrl] = useState(() => fuente?.url || urlGuardada());
  const tipo = fuente?.nombre === 'gateway' ? 'gateway' : fuente?.nombre === 'repeticion' ? 'repeticion' : 'demo';
  const restante = fuente?.reintentoEn ? Math.max(0, Math.ceil((fuente.reintentoEn - Date.now()) / 1000)) : null;
  const Kpi = ({ t, v, nivel, titulo }) => <div className={`kpi ${nivel || ''}`} title={titulo}><span>{t}</span><b className="mono">{v}</b></div>;
  return (
    <div className="pv-kpis">
      <Kpi t="Bases activas" v={<>{n(k.activas)}<small>/{n(k.total)}</small></>} titulo="Bases en calentamiento, saturación o enfriamiento" />
      <div className="kpi fases-kpi" title="Bases por fase">
        <span>Calent. · Satur. · Enfr.</span>
        <b className="mono"><i className="f-calentamiento">{n(k.calentamiento)}</i> · <i className="f-saturacion">{n(k.saturacion)}</i> · <i className="f-enfriamiento">{n(k.enfriamiento)}</i></b>
      </div>
      <Kpi t="Rollos en riesgo" v={n(k.riesgo)} nivel={k.riesgo ? 'aviso' : ''} titulo="Después de la saturación: P90 sobre el umbral de su destino; en saturación: dosis que no llega al fin planeado" />
      <Kpi t="Alarmas activas" v={<>{n(k.alarmas)}{k.altas > 0 && <small> · {n(k.altas)} altas</small>}</>} nivel={k.altas ? 'critico' : k.alarmas ? 'aviso' : ''} />
      <Kpi t="Sensores caídos" v={n(k.caidos)} nivel={k.caidos ? 'critico' : ''} titulo="Calidad mala, dato viejo o congelado" />
      <span className="espacio" />
      <div className="pv-fuente" data-estado={fuente?.error ? 'error' : fuente?.conectado ? 'conectado' : 'espera'}>
        <div className="pv-fuente-sup">
          <span className="etiqueta">Fuente</span>
          <Switch chico opciones={[['demo', 'Demo'], ['gateway', 'Gateway'], ...(tipo === 'repeticion' ? [['repeticion', 'CSV']] : [])]} valor={tipo} onChange={(v) => v !== tipo && (v === 'demo' ? conectar('demo') : conectar('gateway', { url }))} />
          {tipo !== 'gateway' ? (
            <Switch chico opciones={VELOCIDADES.map((v) => [v, `×${v}`])} valor={fuente?.velocidad} onChange={ponerVelocidad} />
          ) : (
            <form className="pv-url" onSubmit={(e) => { e.preventDefault(); conectar('gateway', { url }); }}>
              <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="wss://gateway.planta/ws" aria-label="URL del gateway" spellCheck={false} />
              <button className="boton chico" type="submit">Conectar</button>
            </form>
          )}
        </div>
        <div className="pv-fuente-estado">
          <i className={`punto ${nivelFuente(fuente)}`} />
          {fuente?.error
            ? <span className="pv-fuente-error">{fuente.error}{restante !== null && ` · reintento ${n(fuente.intentos || 1)} en ${n(restante)} s`}</span>
            : <span>{textoFuente(fuente)}{tipo === 'demo' && ' (datos simulados)'}</span>}
        </div>
      </div>
    </div>
  );
}

// ---------- Gráfica y listas de una base (las usan el cajón de detalle y la pestaña Tendencias) ----------
// Ciclo actual sobre las horas de las estimaciones del gemelo (sin tiempos repetidos); PV y SP se toman en esos instantes
function seriesBase(f, graf) {
  const b = f.b, plan = f.plan, ini = plan ? Date.parse(plan.inicio_ciclo) : null;
  const est = [];
  for (const p of b.serieEst || []) { const t = Date.parse(p[0]); if ((!ini || t >= ini) && (!est.length || t > est.at(-1).t)) est.push({ t, r: p[1] }); }
  const pv = b.serie?.T_gas_pv || [], sp = b.serie?.T_gas_sp || [];
  const en = (s, t) => { for (let i = s.length - 1; i >= 0; i--) if (Date.parse(s[i][0]) <= t) return s[i][1]; return s[0] ? s[0][1] : 0; };
  const origen = ini || est[0]?.t, xs = est.map((e) => (e.t - origen) / 3.6e6);
  const hay = est.length >= 2 && pv.length > 0;
  const kCrit = f.critico ? f.rollos.indexOf(f.critico) : 0, pos = (k) => f.rollos[k]?.posicion ?? k + 1;
  const xDom = hay ? [xs[0], Math.max(xs.at(-1), xs[0] + 0.05)] : [0, 1];
  const hP = (s) => (plan && ini ? (Date.parse(s) - ini) / 3.6e6 : null);
  const banda = (a, z, relleno, texto) => { const x0 = Math.max(a, xDom[0]), x1 = Math.min(z, xDom[1]); return a !== null && x1 > x0 ? [{ desde: x0, hasta: x1, relleno, texto }] : []; };
  const bandas = plan ? [...banda(hP(plan.inicio_saturacion), hP(plan.fin_saturacion), 'rgba(255,153,0,0.07)', 'Saturación'), ...banda(hP(plan.fin_saturacion), Infinity, 'rgba(35,148,196,0.06)', 'Enfriamiento')] : [];
  const serieRollo = (k, i) => est.map((e) => e.r[k]?.[i] ?? 0);
  let series = [], yDom = [0, 1];
  if (hay && graf === 'T') {
    series = [
      { nombre: 'SP', color: '#7d8487', guiones: '5 4', grosor: 1.5, y: est.map((e) => en(sp, e.t)) },
      ...f.rollos.map((r, k) => (k === kCrit ? null : { nombre: `Frío pos. ${pos(k)}`, leyenda: 'Frío, otros', color: GRIS, grosor: 1.2, sinLeyenda: k !== (kCrit === 0 ? 1 : 0), y: serieRollo(k, 0) })).filter(Boolean),
      { nombre: 'PV', color: CAL, y: est.map((e) => en(pv, e.t)) },
      { nombre: `Frío pos. ${pos(kCrit)}`, leyenda: 'Frío, rollo crítico', color: FRIO, y: serieRollo(kCrit, 0) },
    ];
    const todos = series.flatMap((s) => s.y);
    yDom = [Math.max(0, Math.floor(Math.min(...todos) / 100) * 100), Math.ceil((Math.max(...todos) + 10) / 100) * 100];
  } else if (hay) {
    series = [
      ...f.rollos.map((r, k) => (k === kCrit ? null : { nombre: `Pos. ${pos(k)}`, leyenda: 'Otros rollos', color: GRIS, grosor: 1.2, sinLeyenda: k !== (kCrit === 0 ? 1 : 0), y: serieRollo(k, 1) })).filter(Boolean),
      { nombre: `Pos. ${pos(kCrit)}`, leyenda: 'Rollo crítico', color: FRIO, y: serieRollo(kCrit, 1) },
    ];
    yDom = [0, Math.max(1.2, ...series.flatMap((s) => s.y)) * 1.05];
  }
  const rango = xDom[1] - xDom[0], xFmt = (v) => n(v, rango < 0.5 ? 2 : rango < 3 ? 1 : 0);
  return { hay, xs, series, xDom, yDom, bandas, xFmt };
}
function GraficaBase({ f, graf, min = 90, max = 260, xTitulo }) {
  const g = seriesBase(f, graf);
  if (!g.hay) return <p className="pv-espera tenue">{EN_PROCESO.includes(f.fase) ? 'Esperando estimaciones del gemelo…' : 'Sin proceso en curso: las tendencias empiezan con el calentamiento.'}</p>;
  return (
    <Relleno menos={38} min={min} max={max}>{(alto) => (
      <Grafica alto={alto} x={g.xs} series={g.series} xDom={g.xDom} yDom={g.yDom} xFmt={g.xFmt} xTitulo={xTitulo} yTitulo={graf === 'T' ? '°C' : '×'} yFmt={graf === 'T' ? undefined : (v) => n(v, 1)} bandas={g.bandas}
        reglas={graf === 'D' ? [{ y: 1, texto: 'requerida', lado: 'der' }] : []} descripcion={`${graf === 'T' ? 'Temperaturas' : 'Dosis sobre requerida'} de la base ${f.id}`} />
    )}</Relleno>
  );
}
function ListaRollos({ f }) {
  return (
    <ul className="pv-det-rollos">
      {f.rollos.map((r) => (
        <li key={r.posicion} data-rollo={r.rollo}>
          <span className="nom"><b className="mono">{r.posicion}</b><span className="mono">{r.rollo}</span>{r.familia} {n(r.espesor, 2)}<em>{SECTORES[r.destino]?.nombre || r.destino}</em></span>
          <span className={f.post ? '' : 'previo'}><Riesgo est={r.est} umbral={r.umbral} /></span>
          {f.post && r.dec ? <Accion a={{ texto: r.dec.texto, nivel: r.dec.nivel }} /> : <Dosis m={r.margen} />}
        </li>
      ))}
    </ul>
  );
}
function ListaSenales({ f, tRef }) {
  const b = f.b, vars = Object.keys(VARIABLES).filter((k) => b.valores[k]);
  const calidad = (k) => { const v = b.valores[k]; if (f.caidos.includes(k) && v.q === 'good') return ['tenue', 'dato viejo o congelado']; return { good: ['ok', 'buena'], uncertain: ['aviso', 'dudosa'], bad: ['critico', 'mala'] }[v.q] || ['aviso', v.q]; };
  return (
    <ul className="pv-det-senales" style={{ '--n': Math.ceil(vars.length / 2) }}>
      {vars.map((k) => { const v = b.valores[k], [nv, txt] = calidad(k); return (
        <li key={k} title={`${VARIABLES[k][0]}: calidad ${txt}`}><span>{VARIABLES[k][0]}</span><b className="mono">{num(v.v, k === 'vent_rpm' ? 0 : 1)}<em>{VARIABLES[k][1]}</em></b><span className="mono tenue">{hora(Date.parse(v.t), tRef)}</span><i className={`punto ${nv}`} aria-label={`calidad ${txt}`} /></li>
      ); })}
    </ul>
  );
}
const subtitulo = (f, tRef) => <>{f.nave} · {nombreHorno(f.horno)}{f.b.receta && <> · receta {n(f.b.receta.Tsat)} °C · {n(f.b.receta.tSat)} h</>}{f.finSat && <> · fin de saturación {hora(f.finSat, tRef)}</>}</>;

// ---------- Cajón de detalle ----------
function Detalle({ f, tRef, cerrar, abrir, ver3d, demo, avisar }) {
  const b = f.b;
  const [falla, setFalla] = useState(FALLAS_DEMO[0][0]);
  const [graf, setGraf] = useState('T');
  useEffect(() => { const k = (e) => e.key === 'Escape' && cerrar(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  return (
    <aside className="pv-detalle" aria-label={`Detalle de la base ${f.id}`}>
      <div className="pv-det-cab">
        <h2><span className="mono">{f.id}</span><Fase f={f.fase} /></h2>
        <button className="boton chico" onClick={ver3d} disabled={!b.carga?.length || !b.receta} title="Carga, receta y tiempo medidos de esta base, en el Horno 3D (sin tocar el simulador)">Ver en 3D</button>
        <button className="boton primario chico" onClick={abrir} disabled={!b.carga?.length || !b.receta} title="Carga y receta de esta base en la vista Horno 3D"><Icono.horno t={14} />Abrir en el simulador</button>
        <button className="icono" onClick={cerrar} aria-label="Cerrar detalle" title="Cerrar (Esc)"><Icono.cerrar t={14} /></button>
      </div>
      <p className="pv-det-sub tenue">{subtitulo(f, tRef)}</p>
      {f.alarmas.length > 0 && <ul className="pv-det-alarmas">{f.alarmas.slice(0, 3).map((a) => <li key={a.codigo}><i className={`punto ${a.severidad === 'alta' ? 'critico' : 'aviso'}`} /><b>{a.codigo}</b><span>{a.mensaje}</span></li>)}</ul>}

      <div className="pv-det-graf">
        <h3>Tendencias <small>t ciclo (h)</small></h3>
        <Switch chico opciones={[['T', 'Temperatura'], ['D', 'Dosis / req.']]} valor={graf} onChange={setGraf} />
      </div>
      <GraficaBase f={f} graf={graf} />

      <h3>Rollos <small>P(fuera) media y P10–P90, escala log · {f.post ? 'decisión' : 'dosis / requerida'}</small></h3>
      <ListaRollos f={f} />
      <h3>Señales <small>valor · última llegada · calidad</small></h3>
      <ListaSenales f={f} tRef={tRef} />
      {demo && (
        <form className="pv-falla" onSubmit={(e) => { e.preventDefault(); inyectarFalla(f.id, falla); avisar(`Falla simulada en ${f.id}: ${FALLAS_DEMO.find((x) => x[0] === falla)[1].toLowerCase()}`); }}>
          <span className="tenue">Demo</span>
          <select value={falla} onChange={(e) => setFalla(e.target.value)} aria-label="Falla a simular">{FALLAS_DEMO.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          <button className="boton chico" type="submit" disabled={!EN_PROCESO.includes(f.fase)} title={EN_PROCESO.includes(f.fase) ? 'Inyecta la falla en la simulación' : 'Solo con el proceso en curso'}>Simular falla</button>
        </form>
      )}
    </aside>
  );
}

// ---------- Pestaña Alarmas: las activas de todas las bases, de la más severa a la menos ----------
const SEV_TXT = { alta: 'Alta', media: 'Media', baja: 'Baja' };
function PestanaAlarmas({ foto, d, irA, movil }) {
  const [ref, alto] = useAlto(), [pag, setPag] = useState(0);
  const lista = [...foto.alarmasActivas].sort((a, b) => (SEV[b.severidad] || 0) - (SEV[a.severidad] || 0) || (Date.parse(b.t) || 0) - (Date.parse(a.t) || 0));
  const cap = movil ? Infinity : Math.max(1, Math.floor((alto - 34) / FILA.normal));
  const total = Math.max(1, Math.ceil(lista.length / cap)), p = Math.min(pag, total - 1);
  const fila = (id) => d.filas.find((f) => f.id === id);
  const altas = lista.filter((a) => a.severidad === 'alta').length;
  return (
    <div className="pv-panel pv-alarmas" {...panelDe('alarmas')}>
      <div className="pv-filtros">
        <span className="tenue">{lista.length ? `${n(lista.length)} ${lista.length === 1 ? 'alarma activa' : 'alarmas activas'}${altas ? ` · ${n(altas)} ${altas === 1 ? 'alta' : 'altas'}` : ''} · toca una base para ver su detalle` : 'Sin alarmas activas'}</span>
        <span className="espacio" />
        <Paginas pag={p} total={total} poner={setPag} />
      </div>
      <div className="pv-cuerpo" ref={ref}>
        {lista.length ? (
          <div className="pv-tabla">
            <table className="hoja hoja-alarmas">
              <thead><tr><th>Severidad</th><th>Base</th><th>Fase</th><th>Código</th><th>Mensaje</th><th>Desde</th></tr></thead>
              <tbody>
                {lista.slice(p * cap, (p + 1) * cap).map((a) => (
                  <tr key={`${a.base}-${a.codigo}`} className="pv-fila" data-base={a.base} onClick={() => irA(a.base)}>
                    <td><span className="accion"><i className={`punto ${a.severidad === 'alta' ? 'critico' : 'aviso'}`} />{SEV_TXT[a.severidad] || a.severidad}</span></td>
                    <td><button className="mono pv-reg-base" onClick={(e) => { e.stopPropagation(); irA(a.base); }}>{a.base}</button></td>
                    <td><Fase f={fila(a.base)?.fase} /></td>
                    <td className="mono">{a.codigo}</td>
                    <td className="pv-msg">{a.mensaje}</td>
                    <td className="mono">{hora(Date.parse(a.t), d.tRef)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="pv-vacio"><b>Sin alarmas activas</b><span>Aparecen aquí en cuanto la fuente las reporta.</span></div>}
      </div>
    </div>
  );
}

// ---------- Pestaña Tendencias: gráfica grande de una base, con sus rollos y señales al lado ----------
function PestanaTendencias({ d, sel, setSel, irA }) {
  const [graf, setGraf] = useState('T');
  const activa = d.filas.find((f) => EN_PROCESO.includes(f.fase)) || d.filas[0];
  const f = (sel && d.filas.find((x) => x.id === sel)) || activa;
  return (
    <div className="pv-panel pv-tend" {...panelDe('tendencias')}>
      <div className="pv-filtros">
        {f && <Selector etiqueta="Base" valor={f.id} cambiar={setSel} opciones={d.filas.map((x) => [x.id, `${x.id} · ${FASES[x.fase]?.nombre || 'sin fase'}`])} />}
        <Switch chico opciones={[['T', 'Temperatura'], ['D', 'Dosis / req.']]} valor={graf} onChange={setGraf} />
        {f && <span className="tenue pv-tend-sub">{subtitulo(f, d.tRef)}</span>}
        <span className="espacio" />
        {f && <button className="boton chico" onClick={() => irA(f.id)}>Ver en Bases</button>}
      </div>
      {f ? (
        <div className="pv-tend-cuerpo">
          <div className="pv-tend-graf"><GraficaBase f={f} graf={graf} min={160} max={2000} xTitulo="t ciclo (h)" /></div>
          <div className="pv-tend-lado">
            <h3>Rollos <small>P(fuera) · {f.post ? 'decisión' : 'dosis / requerida'}</small></h3>
            <ListaRollos f={f} />
            <h3>Señales <small>valor · última llegada · calidad</small></h3>
            <ListaSenales f={f} tRef={d.tRef} />
          </div>
        </div>
      ) : <div className="pv-vacio"><b>Conectando…</b><span>Esperando la foto inicial de las bases</span></div>}
    </div>
  );
}

// ---------- Pestaña Eventos: registro de eventos del ciclo y de alarmas, lo más reciente arriba ----------
function PestanaEventos({ foto, irA, movil }) {
  const [ref, alto] = useAlto(), [pag, setPag] = useState(0), [tipo, setTipo] = useState('todos');
  const lista = foto.registro.filter((r) => tipo === 'todos' || r.tipo === tipo);
  const cap = movil ? 60 : Math.max(1, Math.floor((alto - 4) / 24));
  const total = Math.max(1, Math.ceil(lista.length / cap)), p = Math.min(pag, total - 1);
  const linea = (r, i) => {
    const [cod, est] = r.tipo === 'alarma' ? r.texto.split(' ') : [r.texto];
    return (
      <li key={i} className={r.tipo === 'alarma' ? `al ${est === 'activa' ? r.severidad : 'normal'}` : 'ev'}>
        <span className="mono tenue">{hora(Date.parse(r.t))}</span>
        <button className="mono pv-reg-base" onClick={() => irA(r.base)}>{r.base}</button>
        {r.tipo === 'alarma'
          ? <span><i className={`punto ${est === 'activa' ? (r.severidad === 'alta' ? 'critico' : 'aviso') : 'ok'}`} /><b>{cod}</b> {est === 'activa' ? r.mensaje : 'normalizada'}</span>
          : <span className="tenue">{EVENTOS[r.texto] || r.texto}</span>}
      </li>
    );
  };
  return (
    <div className="pv-panel pv-eventos" {...panelDe('eventos')}>
      <div className="pv-filtros">
        <Switch chico opciones={[['todos', 'Todos'], ['alarma', 'Alarmas'], ['evento', 'Ciclo']]} valor={tipo} onChange={(v) => { setTipo(v); setPag(0); }} />
        <span className="tenue">{n(lista.length)} {lista.length === 1 ? 'registro' : 'registros'} · lo más reciente arriba</span>
        <span className="espacio" />
        <Paginas pag={p} total={total} poner={setPag} />
      </div>
      <div className="pv-cuerpo" ref={ref}>
        <ol className="pv-registro" aria-live="polite">{lista.slice(p * cap, (p + 1) * cap).map(linea)}{!lista.length && <li className="tenue">Sin eventos todavía</li>}</ol>
      </div>
    </div>
  );
}
