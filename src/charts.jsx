// Gráficas en SVG: líneas de 2 px, rejilla de un pixel, leyenda, cursor que busca la X y tooltip con todas las series.
const { useState, useRef, useEffect, useLayoutEffect } = React;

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

export function Grafica({
  alto = 230, x, series, xDom, yDom, xFmt = (v) => fmt(v), yFmt = (v) => fmt(v), xTitulo, yTitulo,
  bandas = [], reglas = [], marcas = [], cursorX = null, leyenda = true, extra = null, cargando = false, descripcion, yLog = false, rango = null,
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
            {b.texto && (b.forzar || X(b.hasta) - X(b.desde) > b.texto.length * 6.4 + 12) && <text className="eje halo" x={X(b.desde) + 6} y={m.t + 13}>{b.texto}</text>}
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
        {marcas.map((mk, i) => (
          <g key={i}>
            <circle cx={X(mk.x)} cy={Y(mk.y)} r="5" fill={mk.color} stroke="#040506" strokeWidth="2" />
            {mk.texto && <text className="marca halo" x={X(mk.x) + (mk.izq ? -9 : 9)} y={Y(mk.y) + (mk.abajo ? 17 : -9)} textAnchor={mk.izq ? 'end' : 'start'}>{mk.texto}</text>}
          </g>
        ))}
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

// Histograma de draws del posterior. Las barras dentro del rango P10–P90 van llenas; las de afuera, tenues.
export function Histograma({ valores, dom, paso, bins = 24, color = '#ff9900', rango, marcas = [], fmt = (v) => fmt0(v), alto = 96, descripcion }) {
  const [ref, W] = useAncho();
  const m = { l: 8, r: 8, t: 22, b: 22 };
  const ancho = paso || (dom[1] - dom[0]) / bins, n = Math.max(1, Math.round((dom[1] - dom[0]) / ancho));
  const cuentas = new Array(n).fill(0);
  for (const v of valores) { const i = Math.min(n - 1, Math.max(0, Math.floor((v - dom[0]) / ancho + (paso ? 0.5 : 0)))); cuentas[i]++; }
  const max = Math.max(...cuentas, 1);
  const X = (v) => m.l + ((v - dom[0]) / (dom[1] - dom[0] + (paso || 0))) * (W - m.l - m.r);
  const ranura = (W - m.l - m.r) / n, bw = Math.min(24, ranura - 2);
  const Yb = (k) => (k / max) * (alto - m.t - m.b);
  const centro = (i) => dom[0] + (i + (paso ? 0 : 0.5)) * ancho;
  return (
    <div ref={ref} className="histo">
      <svg width={W} height={alto} role="img" aria-label={descripcion}>
        <line x1={m.l} x2={W - m.r} y1={alto - m.b} y2={alto - m.b} className="base" />
        {cuentas.map((k, i) => {
          const x = m.l + i * ranura + (ranura - bw) / 2, h = Yb(k), cv = centro(i), dentro = !rango || (cv >= rango[0] - 1e-9 && cv <= rango[1] + 1e-9);
          return k > 0 && <path key={i} d={`M${x},${alto - m.b}V${alto - m.b - h + 2}Q${x},${alto - m.b - h} ${x + 2},${alto - m.b - h}H${x + bw - 2}Q${x + bw},${alto - m.b - h} ${x + bw},${alto - m.b - h + 2}V${alto - m.b}Z`} fill={color} opacity={dentro ? 0.95 : 0.3} />;
        })}
        {rango && <g>
          <line x1={X(rango[0]) + (paso ? ranura / 2 : 0)} x2={X(rango[1]) + (paso ? ranura / 2 : 0)} y1={m.t - 8} y2={m.t - 8} stroke="var(--texto-3)" />
          <line x1={X(rango[0]) + (paso ? ranura / 2 : 0)} x2={X(rango[0]) + (paso ? ranura / 2 : 0)} y1={m.t - 11} y2={m.t - 5} stroke="var(--texto-3)" />
          <line x1={X(rango[1]) + (paso ? ranura / 2 : 0)} x2={X(rango[1]) + (paso ? ranura / 2 : 0)} y1={m.t - 11} y2={m.t - 5} stroke="var(--texto-3)" />
        </g>}
        {marcas.map((mk, i) => {
          const x = X(mk.x) + (paso ? ranura / 2 : 0);
          return <g key={i}><line x1={x} x2={x} y1={m.t - 2} y2={alto - m.b} stroke={mk.color || 'var(--texto-2)'} strokeDasharray={mk.guiones ? '3 3' : 'none'} strokeWidth="1.5" />
            {mk.texto && <text className="eje halo" x={x + (mk.izq ? -5 : 5)} y={m.t + 8} textAnchor={mk.izq ? 'end' : 'start'}>{mk.texto}</text>}</g>;
        })}
        <text className="eje" x={m.l} y={alto - 6}>{fmt(dom[0])}</text>
        <text className="eje" x={W - m.r} y={alto - 6} textAnchor="end">{fmt(dom[1])}</text>
      </svg>
    </div>
  );
}
const fmt0 = (v) => v.toLocaleString('es-MX', { maximumFractionDigits: 1 });

// Densidad predictiva de una propiedad: la cola fuera de especificación se pinta y su área es la probabilidad.
export function Densidad({ pr, alto = 70 }) {
  const [ref, W] = useAncho();
  const m = { l: 4, r: 4, t: 14, b: 16 }, [a, b] = pr.dominio, N = pr.curva.length;
  const X = (v) => m.l + ((Math.min(Math.max(v, a), b) - a) / (b - a)) * (W - m.l - m.r);
  const max = Math.max(...pr.curva) || 1, Y = (d) => alto - m.b - (d / max) * (alto - m.t - m.b);
  const xs = Array.from({ length: N }, (_, i) => a + ((b - a) * i) / (N - 1));
  const area = (desde, hasta) => {
    const pts = xs.map((x, i) => [x, pr.curva[i]]).filter(([x]) => x >= desde && x <= hasta);
    if (pts.length < 2) return '';
    return `M${X(pts[0][0])},${alto - m.b}` + pts.map(([x, d]) => `L${X(x)},${Y(d)}`).join('') + `L${X(pts[pts.length - 1][0])},${alto - m.b}Z`;
  };
  const lo = Number.isFinite(pr.lo) ? pr.lo : a, hi = Number.isFinite(pr.hi) ? pr.hi : b;
  const linea = xs.map((x, i) => `${i ? 'L' : 'M'}${X(x)},${Y(pr.curva[i])}`).join('');
  return (
    <div ref={ref}>
      <svg width={W} height={alto} role="img" aria-label={`Distribución predicha de ${pr.nombre}`}>
        <path d={area(lo, hi)} fill="var(--texto)" opacity="0.1" />
        <path d={area(a, lo)} fill="var(--critico)" opacity="0.55" />
        <path d={area(hi, b)} fill="var(--critico)" opacity="0.55" />
        <path d={linea} fill="none" stroke="var(--texto-2)" strokeWidth="1.5" />
        <line x1={m.l} x2={W - m.r} y1={alto - m.b} y2={alto - m.b} className="base" />
        <line x1={X(pr.media)} x2={X(pr.media)} y1={m.t - 2} y2={alto - m.b} stroke="var(--acento)" strokeWidth="1.5" />
        {Number.isFinite(pr.lo) && <g><line x1={X(pr.lo)} x2={X(pr.lo)} y1={m.t - 6} y2={alto - m.b} stroke="var(--texto-3)" strokeDasharray="3 3" /><text className="eje halo" x={X(pr.lo) + 4} y={m.t - 4}>≥ {pr.lo}</text></g>}
        {Number.isFinite(pr.hi) && <g><line x1={X(pr.hi)} x2={X(pr.hi)} y1={m.t - 6} y2={alto - m.b} stroke="var(--texto-3)" strokeDasharray="3 3" /><text className="eje halo" x={X(pr.hi) - 4} y={m.t - 4} textAnchor="end">≤ {pr.hi}</text></g>}
        <text className="eje" x={m.l} y={alto - 3}>{a}</text>
        <text className="eje" x={W - m.r} y={alto - 3} textAnchor="end">{b} {pr.unidad}</text>
      </svg>
    </div>
  );
}
