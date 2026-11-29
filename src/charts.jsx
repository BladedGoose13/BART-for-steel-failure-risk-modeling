// Gráficas en SVG: líneas de 2 px, rejilla de un pixel, leyenda, cursor que busca la X y tooltip con todas las series.
const { useState, useRef, useEffect, useLayoutEffect, useId } = React;

export function useAncho() {
  const ref = useRef(null), [ancho, setAncho] = useState(600);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setAncho(Math.max(240, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, ancho];
}

// Contenedor que ocupa el alto libre de su tarjeta (flex: 1) y se lo pasa a la gráfica: las vistas caben
// en la pantalla sin scroll. `menos` descuenta lo que la gráfica agrega arriba del SVG (leyenda, margen).
export function Relleno({ menos = 0, min = 60, max = Infinity, className = '', children }) {
  const ref = useRef(null), [h, setH] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setH(Math.floor(e.contentRect.height)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return <div ref={ref} className={`relleno ${className}`}>{h > 0 && children(Math.max(min, Math.min(max, h - menos)))}</div>;
}

// Interpola las series cuando cambian (misma longitud): las líneas se deslizan en vez de saltar
function useSeriesSuaves(series, ms = 420) {
  const [vista, setVista] = useState(series), previa = useRef(series), raf = useRef(0);
  useEffect(() => {
    const desde = previa.current, compatibles = desde.length === series.length && desde.every((s, k) => s.y.length === series[k].y.length);
    cancelAnimationFrame(raf.current);
    if (!compatibles || matchMedia('(prefers-reduced-motion: reduce)').matches) { setVista(series); previa.current = series; return; }
    const t0 = performance.now();
    const cuadro = (t) => {
      const u = Math.min(1, (t - t0) / ms), w = 1 - Math.pow(1 - u, 3);
      const mezcla = series.map((s, k) => ({ ...s, y: s.y.map((v, i) => desde[k].y[i] + (v - desde[k].y[i]) * w) }));
      setVista(mezcla); previa.current = mezcla;
      if (u < 1) raf.current = requestAnimationFrame(cuadro);
    };
    raf.current = requestAnimationFrame(cuadro);
    return () => cancelAnimationFrame(raf.current);
  }, [series]);
  return vista;
}

function ticks(a, b, n = 5) {
  const paso0 = (b - a) / n, mag = Math.pow(10, Math.floor(Math.log10(paso0)));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= paso0);
  const out = [];
  for (let v = Math.ceil(a / paso) * paso; v <= b + 1e-9; v += paso) out.push(+v.toFixed(6));
  return out;
}

// Curva monótona (Fritsch–Carlson) para que la interpolación no invente picos
function trazo(xs, ys) {
  const n = xs.length;
  if (n < 3) return xs.map((x, i) => `${i ? 'L' : 'M'}${x},${ys[i]}`).join('');
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { const v = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]); d.push(Number.isFinite(v) ? v : 0); }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const h0 = xs[i] - xs[i - 1], h1 = xs[i + 1] - xs[i];
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i]);
  }
  for (let i = 0; i < n; i++) if (!Number.isFinite(m[i])) m[i] = 0;   // tramos degenerados: sin pendiente
  let s = `M${xs[0]},${ys[0]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1] - xs[i]) / 3;
    s += `C${xs[i] + h},${ys[i] + m[i] * h} ${xs[i + 1] - h},${ys[i + 1] - m[i + 1] * h} ${xs[i + 1]},${ys[i + 1]}`;
  }
  return s;
}

const fmt = (v, dec = 0) => v.toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec });

// Alternativa accesible a una gráfica: botón "Ver como tabla" que abre un diálogo (no agrega alto a la vista).
// tabla = { columnas: [...], filas: [[...]] }; se muestra con a lo más ~60 filas (muestreo uniforme).
export function VerTabla({ titulo, tabla }) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef(null), dlg = useRef(null);
  useEffect(() => {
    if (!abierto) return;
    dlg.current && dlg.current.focus();
    const tecla = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); setAbierto(false); }
      if (e.key === 'Tab' && dlg.current) {
        const f = [...dlg.current.querySelectorAll('button, [tabindex="0"]')];
        if (!f.length) return;
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === a || document.activeElement === dlg.current)) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    addEventListener('keydown', tecla, true);
    return () => { removeEventListener('keydown', tecla, true); boton.current && boton.current.focus(); };
  }, [abierto]);
  if (!tabla) return null;
  const paso = Math.max(1, Math.ceil(tabla.filas.length / 60)), filas = tabla.filas.filter((_, i) => i % paso === 0 || i === tabla.filas.length - 1);
  return (
    <>
      <button ref={boton} type="button" className="ver-tabla" onClick={() => setAbierto(true)} aria-haspopup="dialog" title="Ver los datos de la gráfica como tabla">Ver como tabla</button>
      {abierto && (
        <div className="tabla-fondo" onClick={() => setAbierto(false)}>
          <div ref={dlg} className="tabla-dlg" role="dialog" aria-modal="true" aria-label={`Tabla: ${titulo}`} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
            <div className="tabla-cab"><b>{titulo}</b><button type="button" className="boton" onClick={() => setAbierto(false)}>Cerrar</button></div>
            <div className="tabla-cuerpo" tabIndex={0}>
              <table><caption className="sr-only">{titulo}</caption>
                <thead><tr>{tabla.columnas.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
                <tbody>{filas.map((f, i) => <tr key={i}>{f.map((v, j) => j === 0 ? <th key={j} scope="row">{v}</th> : <td key={j} className="mono">{v}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function Grafica({
  alto = 230, x, series, xDom, yDom, xFmt = (v) => fmt(v), yFmt = (v) => fmt(v), xTitulo, yTitulo,
  bandas = [], reglas = [], marcas = [], cotas = [], cursorX = null, leyenda = true, extra = null, cargando = false, descripcion, yLog = false, rango = null,
}) {
  const [ref, W] = useAncho();
  const [hover, setHover] = useState(null);
  const suaves = useSeriesSuaves(series);
  // Si los datos crecen (series en vivo), la versión suavizada va un cuadro atrás: se usan las series nuevas
  const vista = suaves.length === series.length && suaves.every((s) => s.y.length === x.length) ? suaves : series;
  const m = { l: 46, r: 18, t: 24, b: 34 };
  const X = (v) => m.l + ((v - xDom[0]) / (xDom[1] - xDom[0])) * (W - m.l - m.r);
  const tr = yLog ? (v) => Math.log10(Math.max(v, yDom[0])) : (v) => v, ya = tr(yDom[0]), yb = tr(yDom[1]);
  const Y = (v) => m.t + (1 - (Math.min(Math.max(tr(v), ya), yb) - ya) / (yb - ya)) * (alto - m.t - m.b);
  const xs = x.map(X);
  const yt = yLog ? Array.from({ length: Math.round(yb - ya) + 1 }, (_, i) => Math.pow(10, Math.round(ya) + i)) : ticks(yDom[0], yDom[1], 4);
  const xt = ticks(xDom[0], xDom[1], Math.max(3, Math.floor(W / 90)));

  const mover = (ev) => {
    const r = ev.currentTarget.getBoundingClientRect(), px = ev.clientX - r.left;
    if (px < m.l - 6 || px > W - m.r + 6) return setHover(null);
    let k = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - px) < Math.abs(xs[k] - px)) k = i;
    setHover(k);
  };
  const enX = (s, xv) => {   // valor de una serie en una x cualquiera (para el cabezal de reproducción)
    let i = x.findIndex((v) => v >= xv);
    if (i <= 0) return s.y[Math.max(0, i)];
    const w = (xv - x[i - 1]) / (x[i] - x[i - 1]);
    return s.y[i - 1] * (1 - w) + s.y[i] * w;
  };

  return (
    <div className="grafica" ref={ref} style={{ opacity: cargando ? 0.55 : 1 }}>
      <VerTabla titulo={descripcion} tabla={{ columnas: [xTitulo || 'x', ...vista.map((q) => q.leyenda || q.nombre)], filas: x.map((xv, i) => [xFmt(xv), ...vista.map((q) => (Number.isFinite(q.y[i]) ? yFmt(q.y[i]) : '—'))]) }} />
      {leyenda && (
        <div className="leyenda">
          {vista.filter((s) => !s.sinLeyenda).map((s) => (
            <span key={s.nombre}><svg width="16" height="8"><line x1="1" y1="4" x2="15" y2="4" stroke={s.color} strokeWidth={s.grosor || 2} strokeDasharray={s.guiones || 'none'} strokeLinecap="round" /></svg>{s.leyenda || s.nombre}</span>
          ))}
        </div>
      )}
      <svg width={W} height={alto} role="img" aria-label={descripcion} onPointerMove={mover} onPointerLeave={() => setHover(null)}>
        {bandas.map((b, i) => (
          <g key={i}>
            <rect x={X(b.desde)} y={m.t} width={Math.max(0, X(b.hasta) - X(b.desde))} height={alto - m.t - m.b} fill={b.relleno || 'rgba(212,212,212,0.025)'} />
            {b.texto && (b.forzar || X(b.hasta) - X(b.desde) > b.texto.length * 6.4 + 12) && <text className="eje halo" x={X(b.desde) + 6} y={alto - m.b - 8}>{b.texto}</text>}
          </g>
        ))}
        {yt.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} className="rejilla" />
            <text className="eje" x={m.l - 8} y={Y(v)} textAnchor="end" dominantBaseline="middle">{yFmt(v)}</text>
          </g>
        ))}
        {xt.map((v) => <text key={v} className="eje" x={X(v)} y={alto - m.b + 16} textAnchor="middle">{xFmt(v)}</text>)}
        <line x1={m.l} x2={W - m.r} y1={alto - m.b} y2={alto - m.b} className="base" />
        {xTitulo && <text className="eje" x={W - m.r} y={alto - 4} textAnchor="end">{xTitulo}</text>}
        {yTitulo && <text className="eje" x={m.l - 8} y={m.t - 10} textAnchor="end">{yTitulo}</text>}
        {reglas.map((r, i) => r.y !== undefined ? (
          <g key={i}>
            <line x1={m.l} x2={W - m.r} y1={Y(r.y)} y2={Y(r.y)} stroke="rgba(212,212,212,0.45)" strokeDasharray="4 4" />
            <text className="eje halo" x={r.lado === 'der' ? W - m.r - 6 : m.l + 6} y={Y(r.y) - 6} textAnchor={r.lado === 'der' ? 'end' : 'start'}>{r.texto}</text>
          </g>
        ) : (
          <g key={i}>
            <line x1={X(r.x)} x2={X(r.x)} y1={m.t} y2={alto - m.b} stroke="rgba(212,212,212,0.4)" strokeDasharray="3 4" />
            {r.texto && <text className="eje halo" x={X(r.x) + 5} y={alto - m.b - 6}>{r.texto}</text>}
          </g>
        ))}
        {rango && <path d={`${trazo(xs, rango.y1.map(Y))}L${[...xs].reverse().map((x0, i) => `${x0},${Y(rango.y0[rango.y0.length - 1 - i])}`).join('L')}Z`} fill={rango.color} opacity={rango.opacidad || 0.18} />}
        {rango && rango.borde && <path d={trazo(xs, rango.y1.map(Y))} fill="none" stroke={rango.color} strokeWidth="1.2" strokeDasharray="4 3" />}
        {vista.map((s) => (
          <g key={s.nombre}>
            {s.area && <path d={`${trazo(xs, s.y.map(Y))}L${xs[xs.length - 1]},${Y(yDom[0])}L${xs[0]},${Y(yDom[0])}Z`} fill={s.color} opacity="0.1" />}
            <path d={trazo(xs, s.y.map(Y))} fill="none" stroke={s.color} strokeWidth={s.grosor || 2} strokeDasharray={s.guiones || 'none'} strokeLinecap="round" strokeLinejoin="round" />
          </g>
        ))}
        {cursorX !== null && (
          <g>
            <line x1={X(cursorX)} x2={X(cursorX)} y1={m.t} y2={alto - m.b} stroke="rgba(212,212,212,0.55)" />
            {vista.filter((s) => !s.guiones).map((s) => <circle key={s.nombre} cx={X(cursorX)} cy={Y(enX(s, cursorX))} r="4.5" fill={s.color} stroke="#040506" strokeWidth="2" />)}
          </g>
        )}
        {cotas.map((c, i) => {   // cota vertical entre dos valores (p. ej. la brecha caliente–frío)
          const cx = X(c.x), a = Y(c.y0), b = Y(c.y1), izq = cx > W * 0.62;
          return (
            <g key={i}>
              <line x1={cx} x2={cx} y1={a} y2={b} stroke="var(--texto)" strokeWidth="1.2" />
              <line x1={cx - 4} x2={cx + 4} y1={a} y2={a} stroke="var(--texto)" strokeWidth="1.2" />
              <line x1={cx - 4} x2={cx + 4} y1={b} y2={b} stroke="var(--texto)" strokeWidth="1.2" />
              <text className="marca halo" x={cx + (izq ? -8 : 8)} y={(a + b) / 2} dominantBaseline="middle" textAnchor={izq ? 'end' : 'start'}>{c.texto}</text>
            </g>
          );
        })}
        {marcas.map((mk, i) => {
          const izq = mk.izq ?? X(mk.x) > W * 0.72, dy = mk.dy ?? (mk.abajo ? 17 : mk.texto2 ? -24 : -9), guia = Math.abs(dy) > 30;
          return (
            <g key={i}>
              {guia && <line x1={X(mk.x)} x2={X(mk.x)} y1={Y(mk.y) + Math.sign(dy) * 7} y2={Y(mk.y) + dy + (dy < 0 ? 4 : -12)} stroke="var(--texto-3)" />}
              <circle cx={X(mk.x)} cy={Y(mk.y)} r={mk.r || 5} fill={mk.color} stroke="#040506" strokeWidth="2" />
              {mk.texto && <text className="marca halo" x={X(mk.x) + (izq ? -9 : 9) * (guia ? 0.6 : 1)} y={Y(mk.y) + dy} textAnchor={izq ? 'end' : 'start'}>{mk.texto}
                {[].concat(mk.texto2 || []).map((l, k) => <tspan key={k} className="marca-2" x={X(mk.x) + (izq ? -9 : 9) * (guia ? 0.6 : 1)} dy="15">{l}</tspan>)}</text>}
            </g>
          );
        })}
        {hover !== null && <line x1={xs[hover]} x2={xs[hover]} y1={m.t} y2={alto - m.b} stroke="rgba(212,212,212,0.28)" />}
        {hover !== null && vista.map((s) => <circle key={s.nombre} cx={xs[hover]} cy={Y(s.y[hover])} r="4" fill={s.color} stroke="#040506" strokeWidth="2" />)}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: Math.min(W - 190, Math.max(0, xs[hover] + 12)), top: m.t }}>
          <div className="tt-titulo">{xTitulo ? `${xFmt(x[hover])} ${xTitulo.split(' ').pop()}` : xFmt(x[hover])}</div>
          {vista.map((s) => (
            <div className="tt-fila" key={s.nombre}>
              <svg width="12" height="6"><line x1="1" y1="3" x2="11" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.guiones || 'none'} /></svg>
              <b>{yFmt(s.y[hover])}</b><span>{s.nombre}</span>
            </div>
          ))}
          {extra && extra(hover).map(([k, v]) => <div className="tt-fila" key={k}><span className="tt-sin" /><b>{v}</b><span>{k}</span></div>)}
        </div>
      )}
    </div>
  );
}

// Globo de información compartido por las gráficas propias (se queda dentro del ancho de la gráfica)
function Globo({ x, y, W, titulo, filas }) {
  return (
    <div className="tooltip" style={{ left: Math.min(W - 200, Math.max(0, x + 14)), top: Math.max(0, y) }}>
      <div className="tt-titulo">{titulo}</div>
      {filas.map(([k, v]) => <div className="tt-fila" key={k}><span className="tt-sin" /><b>{v}</b><span>{k}</span></div>)}
    </div>
  );
}

// Rampa secuencial de un solo tono (gris acero → naranja Ternium) para probabilidades en escala log (0.01 %–100 %)
const PARADAS = [[0, [22, 27, 29]], [0.3, [54, 40, 30]], [0.55, [126, 62, 12]], [0.8, [224, 106, 0]], [1, [255, 170, 51]]];
export const uRiesgo = (p) => Math.min(1, Math.max(0, (Math.log10(Math.max(p, 1e-4)) + 4) / 4));
export function rampaRiesgo(p) {
  const u = uRiesgo(p);
  let k = 1; while (k < PARADAS.length - 1 && u > PARADAS[k][0]) k++;
  const [a, ca] = PARADAS[k - 1], [b, cb] = PARADAS[k], w = (u - a) / (b - a);
  return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * w)).join(',')})`;
}
export const GRADIENTE_RIESGO = `linear-gradient(90deg, ${PARADAS.map(([u, c]) => `rgb(${c.join(',')}) ${u * 100}%`).join(', ')})`;
const pctLog = (v) => (v >= 0.01 ? `${fmt(100 * v)} %` : v >= 0.001 ? `${fmt(100 * v, 1)} %` : '<0.1 %');

// Mapa de riesgo rollo × tiempo de saturación: color = P90 de salir de spec. Anillo = desde cuándo el rollo
// queda bajo su umbral de prueba; columna derecha = esa hora (la mayor es la que limita la carga).
// filas (de arriba abajo): [{ etiqueta, sub, critico, p90: [], p: [], umbral }]
export function MapaRiesgo({ alto, t, filas, reglas = [], ventana = null, fmtT = (v) => fmt(v, 1), descripcion }) {
  const [ref, W] = useAncho();
  const [hover, setHover] = useState(null);
  const id = 'rayas' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const m = W < 520 ? { l: 58, r: 46, t: 22, b: 30 } : { l: 108, r: 76, t: 22, b: 30 };
  const paso = t[1] - t[0], a = t[0] - paso / 2, b = t[t.length - 1] + paso / 2;
  const X = (v) => m.l + ((v - a) / (b - a)) * (W - m.l - m.r), cw = X(t[1]) - X(t[0]);
  const nR = filas.length, rh = (alto - m.t - m.b) / nR;
  const iSeg = filas.map((f) => f.p90.findIndex((v) => v <= f.umbral));
  const tSeg = iSeg.map((i) => (i < 0 ? Infinity : t[i])), limita = tSeg.indexOf(Math.max(...tSeg));
  const xt = ticks(Math.ceil(a), Math.floor(b), Math.max(3, Math.floor((W - m.l - m.r) / 80)));
  const mover = (ev) => {
    const r = ev.currentTarget.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
    const i = Math.round((px - X(t[0])) / cw), f = Math.floor((py - m.t) / rh);
    setHover(i >= 0 && i < t.length && f >= 0 && f < nR ? { i, f } : null);
  };
  const fuera = ventana ? [[a, ventana[0] - paso / 2], [ventana[1] + paso / 2, b]].filter(([u, v]) => v > u + 1e-9) : [[a, b]];
  // Etiquetas de las reglas verticales: la de la izquierda se alinea a la izquierda para que no se encimen
  const orden = reglas.map((r, k) => [r.x, k]).sort((p, q) => p[0] - q[0]).map(([, k]) => k);
  const h = hover && filas[hover.f];
  return (
    <div className="grafica mapa" ref={ref}>
      <VerTabla titulo={descripcion} tabla={{ columnas: ['Saturación (h)', ...filas.map((f) => `${f.etiqueta} · P90`)], filas: t.map((tv, i) => [fmtT(tv), ...filas.map((f) => pctLog(f.p90[i]))]) }} />
      <div className="leyenda">
        <span><span className="mono tenue">0.01 %</span><i className="rampa" style={{ background: GRADIENTE_RIESGO }} /><span className="mono tenue">100 %</span>&nbsp;P90 de salir de spec</span>
        <span><svg width="12" height="12"><circle cx="6" cy="6" r="4" fill="var(--fondo)" stroke="var(--texto)" strokeWidth="1.5" /></svg>bajo el umbral de prueba desde aquí</span>
        {fuera.length > 0 && <span><i className="rayas" />fuera del historial</span>}
      </div>
      <svg width={W} height={alto} role="img" aria-label={descripcion} onPointerMove={mover} onPointerLeave={() => setHover(null)}>
        <defs><pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="rgba(4,5,6,.2)" /><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(4,5,6,.85)" strokeWidth="2" /></pattern></defs>
        {filas.map((f, r) => {
          const y = m.t + r * rh;
          return (
            <g key={r}>
              {f.p90.map((v, i) => <rect key={i} x={X(t[i]) - cw / 2 + 0.5} y={y + 1} width={Math.max(0.5, cw - 1)} height={rh - 2} fill={rampaRiesgo(v)} />)}
              <text className={`mapa-nom ${f.critico ? 'critico' : ''}`} x={m.l - 12} y={y + rh / 2 + (rh >= 34 && W >= 520 ? -7 : 0)} textAnchor="end" dominantBaseline="middle">{f.etiqueta}</text>
              {rh >= 34 && W >= 520 && <text className="eje" x={m.l - 12} y={y + rh / 2 + 9} textAnchor="end" dominantBaseline="middle">{f.sub}</text>}
              <text className={`mapa-seg ${r === limita ? 'limita' : ''}`} x={W - 4} y={y + rh / 2} textAnchor="end" dominantBaseline="middle">{iSeg[r] < 0 ? 'nunca' : `${fmtT(tSeg[r])} h`}</text>
            </g>
          );
        })}
        {fuera.map(([u, v], k) => <rect key={k} x={X(u)} y={m.t} width={X(v) - X(u)} height={alto - m.t - m.b} fill={`url(#${id})`} />)}
        {filas.map((f, r) => iSeg[r] >= 0 && <circle key={r} cx={X(t[iSeg[r]]) - cw / 2} cy={m.t + (r + 0.5) * rh} r="4.5" fill="var(--fondo)" stroke="var(--texto)" strokeWidth="1.5" />)}
        {reglas.map((rg, k) => {
          const izq = reglas.length > 1 && orden[0] === k, x0 = X(rg.x);
          return (
            <g key={k}>
              <line x1={x0} x2={x0} y1={m.t - 6} y2={alto - m.b} stroke={rg.color || 'var(--texto)'} strokeWidth={rg.grosor || 1.5} strokeDasharray={rg.guiones || 'none'} />
              <text className="marca halo" x={x0 + (izq ? -6 : 6)} y={m.t - 8} textAnchor={izq ? 'end' : 'start'}>{rg.texto}</text>
            </g>
          );
        })}
        <text className="eje" x={W - 4} y={m.t - 8} textAnchor="end">{W < 520 ? 'seguro' : 'seguro desde'}</text>
        {xt.map((v) => <text key={v} className="eje" x={X(v)} y={alto - m.b + 16} textAnchor="middle">{fmt(v)}</text>)}
        <text className="eje" x={W - m.r} y={alto - 2} textAnchor="end">saturación (h)</text>
        {hover && <rect x={X(t[hover.i]) - cw / 2} y={m.t + hover.f * rh} width={cw} height={rh} fill="none" stroke="var(--texto)" strokeWidth="1.5" />}
      </svg>
      {hover && (
        <Globo x={X(t[hover.i])} y={m.t + (hover.f + 0.5) * rh - 30} W={W} titulo={`${h.etiqueta} · ${fmtT(t[hover.i])} h`} filas={[
          ['P90 de salir de spec', pctLog(h.p90[hover.i])], ['media', pctLog(h.p[hover.i])], ['umbral de prueba', pctLog(h.umbral)],
          ...(fuera.some(([u, v]) => t[hover.i] > u && t[hover.i] < v) ? [['fuera del historial', '⚠']] : []),
        ]} />
      )}
    </div>
  );
}

// Cinta del tiempo óptimo: distribución de t* entre los modelos plausibles, su rango del 80 %, t* y la receta
export function CintaT({ alto, draws, dom, rango, opt, receta, fmtT = (v) => `${fmt(v, 1)} h`, descripcion }) {
  const [ref, W] = useAncho();
  const [hover, setHover] = useState(null);
  const m = { l: 12, r: 12, t: 30, b: 18 }, paso = 0.5;
  const X = (v) => m.l + ((v - dom[0]) / (dom[1] - dom[0])) * (W - m.l - m.r);
  const nB = Math.round((dom[1] - dom[0]) / paso) + 1, cuentas = new Array(nB).fill(0);
  for (const v of draws) { const i = Math.round((v - dom[0]) / paso); if (i >= 0 && i < nB) cuentas[i]++; }
  const max = Math.max(...cuentas, 1), ranura = X(dom[0] + paso) - X(dom[0]), bw = Math.max(2, Math.min(18, ranura - 2));
  const yC = alto - m.b - 12, piso = yC - 12, Hb = Math.max(8, piso - m.t);
  const xo = X(opt), xr = X(receta), dif = Math.abs(opt - receta) >= 0.25;
  const mover = (ev) => {
    const px = ev.clientX - ev.currentTarget.getBoundingClientRect().left, i = Math.round((px - X(dom[0])) / ranura);
    setHover(i >= 0 && i < nB && cuentas[i] > 0 ? i : null);
  };
  return (
    <div className="grafica cinta" ref={ref}>
      <VerTabla titulo={descripcion} tabla={{ columnas: ['t* (h)', 'Modelos plausibles'], filas: cuentas.map((c, i) => [fmt(dom[0] + i * paso, 1), fmt(c)]).filter((f) => f[1] !== '0') }} />
      <svg width={W} height={alto} role="img" aria-label={descripcion} onPointerMove={mover} onPointerLeave={() => setHover(null)}>
        {cuentas.map((k, i) => {
          if (!k) return null;
          const c = dom[0] + i * paso, x = X(c) - bw / 2, hh = (k / max) * Hb, dentro = c >= rango[0] - 1e-9 && c <= rango[1] + 1e-9;
          return <path key={i} d={`M${x},${piso}V${piso - hh + 2}Q${x},${piso - hh} ${x + 2},${piso - hh}H${x + bw - 2}Q${x + bw},${piso - hh} ${x + bw},${piso - hh + 2}V${piso}Z`} fill="var(--caliente)" opacity={hover === i ? 1 : dentro ? 0.8 : 0.28} />;
        })}
        <line x1={m.l} x2={W - m.r} y1={yC} y2={yC} className="base" />
        <rect x={X(rango[0]) - 4} y={yC - 4} width={X(rango[1]) - X(rango[0]) + 8} height="8" rx="4" fill="var(--caliente)" opacity="0.55" />
        <text className="eje" x={Math.min(W - 110, Math.max(110, (X(rango[0]) + X(rango[1])) / 2))} y={alto - 3} textAnchor="middle">80 % de los modelos: {rango[0] === rango[1] ? fmtT(rango[0]) : `${fmtT(rango[0]).replace(' h', '')}–${fmtT(rango[1])}`}</text>
        {dif && <line x1={xr} x2={xr} y1={m.t - 12} y2={yC} stroke="var(--texto-3)" strokeWidth="1.5" strokeDasharray="4 3" />}
        <line x1={xo} x2={xo} y1={m.t - 12} y2={yC} stroke="var(--acento)" strokeWidth="2" />
        {dif && <g stroke="var(--texto-2)" strokeWidth="1.5" fill="none">
          <line x1={xr} x2={xo + (xo < xr ? 3 : -3)} y1={m.t - 6} y2={m.t - 6} />
          <path d={`M${xo + (xo < xr ? 8 : -8)},${m.t - 10}L${xo + (xo < xr ? 2 : -2)},${m.t - 6}L${xo + (xo < xr ? 8 : -8)},${m.t - 2}`} />
        </g>}
        <text className="marca halo" x={xo + (dif && xo > xr ? 6 : -6)} y={m.t - 18} textAnchor={dif && xo > xr ? 'start' : 'end'}>t*</text>
        {dif && <text className="eje halo" x={xr + (xo < xr ? 6 : -6)} y={m.t - 18} textAnchor={xo < xr ? 'start' : 'end'}>receta</text>}
        {!dif && <text className="eje halo" x={xo + 6} y={m.t - 18}>= receta</text>}
        <circle cx={xo} cy={yC} r="5.5" fill="var(--acento)" stroke="var(--fondo)" strokeWidth="2" />
      </svg>
      {hover !== null && <Globo x={X(dom[0] + hover * paso)} y={m.t} W={W} titulo={fmtT(dom[0] + hover * paso)} filas={[['de los modelos lo eligen', `${fmt((100 * cuentas[hover]) / draws.length)} %`]]} />}
    </div>
  );
}

// Ridgeline de propiedades: una fila por rollo (la posición de arriba del horno arriba), un panel por propiedad.
// Cola fuera de spec en rojo (su área es la probabilidad), límites del destino de cada rollo, media.
// filas: [{ etiqueta, sub, critico, props: [{ nombre, unidad, curva, dominio, lo, hi, media, p10, p90, pFuera }] }]
export function Ridgeline({ alto, filas, columnas, descripcion }) {
  const [ref, W] = useAncho();
  const [hover, setHover] = useState(null);
  const nP = filas[0].props.length, cols = columnas || (W < 620 ? 1 : nP), filasP = Math.ceil(nP / cols);
  const lab = 66, gap = 22, pw = (W - lab - gap * (cols - 1)) / cols, ph = alto / filasP;
  const m = { t: 22, b: 22 }, nR = filas.length, rh = (ph - m.t - m.b) / (nR + 0.6), pico = 1.6 * rh;
  const paneles = filas[0].props.map((p0, k) => {
    const [a, b] = p0.dominio, N = p0.curva.length, xv = (i) => a + ((b - a) * i) / (N - 1);
    let lo = Infinity, hi = -Infinity;
    for (const f of filas) {
      const c = f.props[k].curva, mx = Math.max(...c);
      c.forEach((v, i) => { if (v >= 0.004 * mx) { lo = Math.min(lo, xv(i)); hi = Math.max(hi, xv(i)); } });
      for (const l of [f.props[k].lo, f.props[k].hi]) if (Number.isFinite(l)) { lo = Math.min(lo, l); hi = Math.max(hi, l); }
    }
    const pad = 0.05 * (hi - lo || 1), d0 = Math.max(a, lo - pad), d1 = Math.min(b, hi + pad);
    const x0 = lab + (k % cols) * (pw + gap), y0 = Math.floor(k / cols) * ph;
    return { k, d0, d1, x0, y0, xv, N, nombre: p0.nombre, unidad: p0.unidad, X: (v) => x0 + ((v - d0) / (d1 - d0)) * pw };
  });
  const base = (P, r) => P.y0 + m.t + 0.6 * rh + (r + 1) * rh;
  const mover = (ev) => {
    const q = ev.currentTarget.getBoundingClientRect(), px = ev.clientX - q.left, py = ev.clientY - q.top;
    const P = paneles.find((P) => px >= P.x0 && px <= P.x0 + pw && py >= P.y0 && py < P.y0 + ph);
    if (!P) return setHover(null);
    const r = Math.min(nR - 1, Math.max(0, Math.ceil((py - P.y0 - m.t - 0.6 * rh) / rh) - 1));
    setHover({ k: P.k, r, px });
  };
  const limite = (pr) => [Number.isFinite(pr.lo) && `≥ ${fmt(pr.lo)}`, Number.isFinite(pr.hi) && `≤ ${fmt(pr.hi)}`].filter(Boolean).join(' y ') || 'sin límite';
  return (
    <div className="grafica ridge" ref={ref}>
      <VerTabla titulo={descripcion} tabla={{ columnas: ['Rollo · propiedad', 'Media', 'P10', 'P90', 'Spec del destino', 'P(fuera de spec)'], filas: filas.flatMap((f) => f.props.map((pr) => [`${f.etiqueta} · ${pr.nombre} (${pr.unidad})`, fmt(pr.media, 1), fmt(pr.p10, 0), fmt(pr.p90, 0), limite(pr), pctLog(pr.pFuera)])) }} />
      <div className="leyenda">
        <span><svg width="16" height="8"><line x1="1" y1="4" x2="15" y2="4" stroke="var(--caliente)" strokeWidth="2" /></svg>Rollo crítico</span>
        <span><svg width="16" height="8"><line x1="1" y1="4" x2="15" y2="4" stroke="var(--texto-3)" strokeWidth="1.5" /></svg>Otros rollos</span>
        <span><i className="muestra-roja" />fuera de spec (área = probabilidad)</span>
        <span><svg width="10" height="12"><line x1="5" y1="0" x2="5" y2="12" stroke="var(--texto-2)" strokeDasharray="3 2" /></svg>límite del destino</span>
        <span><svg width="10" height="12"><line x1="5" y1="0" x2="5" y2="12" stroke="var(--texto)" /></svg>media</span>
      </div>
      <svg width={W} height={alto} role="img" aria-label={descripcion} onPointerMove={mover} onPointerLeave={() => setHover(null)}>
        {paneles.map((P) => (
          <g key={P.k}>
            <text className="ridge-tit" x={P.x0} y={P.y0 + 12}>{P.nombre}<tspan className="eje" dx="6">{P.unidad}</tspan></text>
            {(P.k % cols === 0) && filas.map((f, r) => (
              <text key={r} className={`mapa-nom ${f.critico ? 'critico' : ''}`} x={0} y={base(P, r) - 4}>{f.etiqueta}</text>
            ))}
            {filas.map((f, r) => {
              const pr = f.props[P.k], y = base(P, r), mx = Math.max(...pr.curva) || 1;
              const pts = [];
              for (let i = 0; i < P.N; i++) { const v = P.xv(i); if (v >= P.d0 && v <= P.d1) pts.push([v, y - (pr.curva[i] / mx) * pico]); }
              const linea = pts.map(([v, yy], i) => `${i ? 'L' : 'M'}${P.X(v).toFixed(1)},${yy.toFixed(1)}`).join('');
              const area = (u, w) => {
                const s = pts.filter(([v]) => v >= u && v <= w);
                return s.length < 2 ? '' : `M${P.X(s[0][0])},${y}` + s.map(([v, yy]) => `L${P.X(v).toFixed(1)},${yy.toFixed(1)}`).join('') + `L${P.X(s[s.length - 1][0])},${y}Z`;
              };
              const lo = Number.isFinite(pr.lo) ? pr.lo : -Infinity, hi = Number.isFinite(pr.hi) ? pr.hi : Infinity;
              const iMed = Math.round(((pr.media - P.xv(0)) / (P.xv(P.N - 1) - P.xv(0))) * (P.N - 1)), yMed = y - (pr.curva[Math.min(P.N - 1, Math.max(0, iMed))] / mx) * pico;
              const activo = hover && hover.r === r;
              return (
                <g key={r}>
                  <path d={area(-Infinity, Infinity)} fill="var(--fondo)" />
                  <path d={area(lo, hi)} fill="var(--texto)" opacity={activo ? 0.14 : 0.07} />
                  <path d={area(-Infinity, lo)} fill="var(--critico)" opacity="0.7" />
                  <path d={area(hi, Infinity)} fill="var(--critico)" opacity="0.7" />
                  <line x1={P.x0} x2={P.x0 + pw} y1={y} y2={y} stroke="var(--gris-400)" />
                  <path d={linea} fill="none" stroke={f.critico ? 'var(--caliente)' : 'var(--texto-3)'} strokeWidth={f.critico ? 1.8 : 1.2} strokeLinejoin="round" />
                  {pr.media >= P.d0 && pr.media <= P.d1 && <line x1={P.X(pr.media)} x2={P.X(pr.media)} y1={y} y2={yMed} stroke="var(--texto)" />}
                  {[pr.lo, pr.hi].filter((l) => Number.isFinite(l) && l >= P.d0 && l <= P.d1).map((l) => <line key={l} x1={P.X(l)} x2={P.X(l)} y1={y + 2} y2={y - 1.25 * rh} stroke="var(--texto-2)" strokeDasharray="3 2" />)}
                </g>
              );
            })}
            {ticks(P.d0, P.d1, Math.max(2, Math.floor(pw / 70))).map((v) => <text key={v} className="eje" x={P.X(v)} y={P.y0 + ph - 6} textAnchor="middle">{fmt(v)}</text>)}
          </g>
        ))}
        {hover && <line x1={hover.px} x2={hover.px} y1={paneles[hover.k].y0 + m.t} y2={paneles[hover.k].y0 + ph - m.b} stroke="rgba(212,212,212,0.3)" />}
      </svg>
      {hover && (() => {
        const f = filas[hover.r], pr = f.props[hover.k], P = paneles[hover.k], u = ` ${pr.unidad}`;
        return <Globo x={hover.px} y={base(P, hover.r) - pico} W={W} titulo={`${f.etiqueta} · ${pr.nombre}`} filas={[
          ['media', `${fmt(pr.media, 1)}${u}`], ['rango del 80 %', `${fmt(pr.p10, 0)}–${fmt(pr.p90, 0)}${u}`],
          ['spec del destino', limite(pr)], ['P(fuera de spec)', pctLog(pr.pFuera)],
        ]} />;
      })()}
    </div>
  );
}
