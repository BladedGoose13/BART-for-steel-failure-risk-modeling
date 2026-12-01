// Vista «Modelo» (pedido de Paulina, docs/14_pestana_modelo.md): sus mapas de calor animados, antiguo vs nuevo acomodo,
// antigua vs nueva curva y lo del BART. Todo sale de su código: los campos se recalculan con la traducción JS con paridad
// (src/fisica/, en el worker) y las curvas de la optimización vienen de su notebook ejecutado tal cual
// (src/datos_modelo/optimizacion_referencia.json). Colormap inferno; déficit con RdBu_r.
import { Pestanas, panelDe } from './lateral.jsx';
import { INFERNO, RDBU_R, colorLUT, paradasCSS } from './colormap.js';
import { E_BASE, E_PLACA, T_SAT_MAX } from './fisica/constantes.js';
import REF from './datos_modelo/optimizacion_referencia.json';
import { evaluar, umbral, esBartReal, modeloActual, HISTORIAL } from './model.js';
import { IntervalosProp, Relleno, VerTabla } from './charts.jsx';
import { n, hrs, Icono, Spinner } from './ui.jsx';

const { useState, useEffect, useRef, useMemo, useLayoutEffect } = React;
const CREDITO = 'Modelo térmico y optimización: Paulina · Yang et al. 2025';
const rgb = (lut) => lut.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
const LUT_T = rgb(INFERNO), LUT_D = rgb(RDBU_R);
const ids = REF.carga.map((c) => c.id);
const textoOrden = (orden) => orden.map((i) => ids[i]).join(' · ');

// ── datos: cálculo en el worker (con caché por fuente) ────────────────────────────────────────────────────
const cache = new Map();
function useDatosModelo(fuente, params) {
  const clave = fuente === 'referencia' ? 'referencia' : JSON.stringify(params);
  const [datos, setDatos] = useState(() => cache.get(clave) || null);
  useEffect(() => {
    if (cache.has(clave)) { setDatos(cache.get(clave)); return; }
    setDatos(null);
    if (fuente !== 'referencia' && !params.length) return;
    let w = null, vivo = true;
    const listo = (res) => { cache.set(clave, res); if (vivo) setDatos(res); };
    try {
      w = new Worker(URL.createObjectURL(new Blob([document.getElementById('motor').textContent], { type: 'text/javascript' })));
      w.onmessage = (e) => { if (e.data.tipo === 'modelo') { listo(e.data.res); w.terminate(); } };
      w.postMessage({ tipo: 'modelo', id: 1, fuente, ref: REF, params });
    } catch (err) { console.warn('vista Modelo sin worker', err); }
    return () => { vivo = false; w && w.terminate(); };
  }, [clave]);
  return datos;
}

// ── reloj de la animación: horas de ciclo por segundo ─────────────────────────────────────────────────────
function useReloj(tFin) {
  const [t, setT] = useState(0), [play, setPlay] = useState(false), [vel, setVel] = useState(4);
  const st = useRef({ t: 0, play: false, vel: 4, tFin });
  st.current.tFin = tFin; st.current.vel = vel; st.current.play = play;
  useEffect(() => {
    let raf, ult = performance.now();
    const lazo = (ahora) => {
      const dt = Math.min(0.1, (ahora - ult) / 1000); ult = ahora;
      const s = st.current;
      if (s.play && s.tFin) {
        s.t = Math.min(s.tFin, s.t + dt * s.vel);
        setT(s.t);
        if (s.t >= s.tFin) setPlay(false);
      }
      raf = requestAnimationFrame(lazo);
    };
    raf = requestAnimationFrame(lazo);
    return () => cancelAnimationFrame(raf);
  }, []);
  const ir = (v) => { st.current.t = Math.max(0, Math.min(tFin || 0, v)); setT(st.current.t); };
  const alternar = () => { if (!play && st.current.t >= (tFin || 0) - 0.01) ir(0); setPlay((p) => !p); };
  return { t, play, vel, setVel, ir, alternar };
}

function Reproductor({ reloj, tFin, hitos = [] }) {
  return (
    <div className="mod-repro">
      <button className="icono" onClick={reloj.alternar} aria-label={reloj.play ? 'Pausa' : 'Reproducir'} title={reloj.play ? 'Pausa' : 'Reproducir'}>{reloj.play ? <Icono.pausa /> : <Icono.play />}</button>
      <span className="mono mod-t"><b>{n(reloj.t, 1)}</b> h</span>
      <div className="mod-pista">
        <input type="range" min="0" max={tFin} step="0.05" value={reloj.t} onChange={(e) => reloj.ir(+e.target.value)} aria-label="Tiempo del ciclo (h)" style={{ '--pct': `${(100 * reloj.t) / tFin}%` }} />
        {hitos.map((h) => <i key={h} className="mod-hito" style={{ left: `${(100 * h) / tFin}%` }} title={`${n(h, 1)} h`} onClick={() => reloj.ir(h)} />)}
      </div>
      <div className="switch mini" style={{ '--n': 3, '--i': [1, 4, 16].indexOf(reloj.vel) }} role="radiogroup" aria-label="Velocidad">
        {[1, 4, 16].map((v) => <button key={v} aria-pressed={reloj.vel === v} onClick={() => reloj.setVel(v)} title={`${v} h de ciclo por segundo`}>×{v}</button>)}
      </div>
    </div>
  );
}

// ── el campo de un cuadro (interpolado entre cuadros) ─────────────────────────────────────────────────────
function campoEn(s, pila, t) {
  const N = s.Nr * s.Nz, x = Math.max(0, Math.min(pila.nF - 1, t / pila.dtCuadro)), a = Math.floor(x), b = Math.min(pila.nF - 1, a + 1), w = x - a;
  const out = new Float32Array(N), A = a * N, B = b * N;
  for (let k = 0; k < N; k++) out[k] = s.T[A + k] * (1 - w) + s.T[B + k] * w;
  return out;
}
const gasEn = (pila, t) => { const x = Math.max(0, Math.min(pila.nF - 1, t / pila.dtCuadro)), a = Math.floor(x), b = Math.min(pila.nF - 1, a + 1); return pila.Tg[a] + (x - a) * (pila.Tg[b] - pila.Tg[a]); };

/** Escala común (todos los cuadros de una o varias pilas); con déficit, simétrica en múltiplos de 50 como Paulina. */
function escalaDe(pilas, modo) {
  let lo = Infinity, hi = -Infinity;
  for (const p of pilas) for (const s of p.rollos) {
    const N = s.Nr * s.Nz;
    for (let f = 0; f < p.nF; f++) {
      const g = p.Tg[f];
      for (let k = 0; k < N; k++) { const v = modo === 'deficit' ? g - s.T[f * N + k] : s.T[f * N + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (modo === 'diametral') { lo = Math.min(lo, g); hi = Math.max(hi, g); }
    }
  }
  if (modo === 'deficit') { const m = Math.ceil(Math.max(Math.abs(lo), Math.abs(hi)) / 50) * 50; return [-m, m]; }
  return [lo, hi];
}

// ── la pila dibujada a escala real (canvas 2D) ────────────────────────────────────────────────────────────
const SUB = 4;   // nodos interpolados entre nodos (aproxima el shading «gouraud» de Paulina)
function PilaCanvas({ pila, t, modo, escala, alto, titulo, termino = null }) {
  const ref = useRef(null), caja = useRef(null), [W, setW] = useState(200);
  useLayoutEffect(() => { const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width))); ro.observe(caja.current); return () => ro.disconnect(); }, []);
  const te = termino != null ? Math.min(t, termino) : t;
  const Tg = gasEn(pila, te);
  const campos = pila.rollos.map((s) => campoEn(s, pila, te));
  let [vmin, vmax] = escala || [0, 1];
  if (modo === 'propia') {
    vmin = Infinity; vmax = -Infinity;
    for (const c of campos) for (const v of c) { if (v < vmin) vmin = v; if (v > vmax) vmax = v; }
    if (vmax - vmin < 2) { vmin -= 1; vmax += 1; }
  }
  const lut = modo === 'deficit' ? LUT_D : LUT_T;
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const dpr = window.devicePixelRatio || 1, H = Math.max(80, titulo ? alto - 26 : alto), BAR = 58;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = `${W}px`; cv.style.height = `${H}px`;
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const z0 = []; let z = E_BASE;
    for (const s of pila.rollos) { z0.push(z); z += s.ancho + E_PLACA; }
    const zTope = z - E_PLACA, rMax = Math.max(...pila.rollos.map((s) => s.r2)), rMin = Math.min(...pila.rollos.map((s) => s.r1)), diam = modo === 'diametral', rCanal = rMax + 0.11;
    const xa = diam ? -rCanal : rMin - 0.05, xb = diam ? rCanal : rMax + 0.05, ya = 0, yb = zTope + 0.05;
    const esc = Math.min((W - BAR - 8) / (xb - xa), (H - 16) / (yb - ya));
    const ox = (W - BAR - (xb - xa) * esc) / 2, oy = H - 8;
    const X = (x) => ox + (x - xa) * esc, Y = (y) => oy - (y - ya) * esc;
    const color = (v) => { const u = Math.max(0, Math.min(1, (v - vmin) / (vmax - vmin))); return lut[Math.round(u * 255)]; };
    if (diam) { const c = color(Tg); ctx.fillStyle = `rgb(${c})`; ctx.fillRect(X(-rCanal), Y(zTope), 2 * rCanal * esc, zTope * esc); }
    pila.rollos.forEach((s, k) => {
      const Nr = s.Nr, Nz = s.Nz, w = (Nr - 1) * SUB + 1, h = (Nz - 1) * SUB + 1, c = campos[k];
      const off = document.createElement('canvas'); off.width = w; off.height = h;
      const oc = off.getContext('2d'), img = oc.createImageData(w, h);
      for (let py = 0; py < h; py++) {
        const zj = (h - 1 - py) / SUB, j0 = Math.min(Nz - 2, Math.floor(zj)), fz = zj - j0;
        for (let px = 0; px < w; px++) {
          const ri = px / SUB, i0 = Math.min(Nr - 2, Math.floor(ri)), fr = ri - i0;
          const v00 = c[i0 * Nz + j0], v01 = c[i0 * Nz + j0 + 1], v10 = c[(i0 + 1) * Nz + j0], v11 = c[(i0 + 1) * Nz + j0 + 1];
          let v = (v00 * (1 - fz) + v01 * fz) * (1 - fr) + (v10 * (1 - fz) + v11 * fz) * fr;
          if (modo === 'deficit') v = Tg - v;
          const col = color(v), o = (py * w + px) * 4;
          img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
        }
      }
      oc.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, X(s.r1), Y(z0[k] + s.ancho), (s.r2 - s.r1) * esc, s.ancho * esc);
      if (diam) { ctx.save(); ctx.translate(X(0), 0); ctx.scale(-1, 1); ctx.drawImage(off, (s.r1) * esc, Y(z0[k] + s.ancho), (s.r2 - s.r1) * esc, s.ancho * esc); ctx.restore(); }
      // borde del rollo: con inferno el acero frío es casi negro sobre el fondo oscuro
      ctx.strokeStyle = 'rgba(163,163,163,0.35)'; ctx.lineWidth = 1;
      ctx.strokeRect(X(s.r1) + 0.5, Y(z0[k] + s.ancho) + 0.5, (s.r2 - s.r1) * esc - 1, s.ancho * esc - 1);
      // punto frío (nodo con menos dosis al final), separado del borde como en figura_pila
      const rr = Math.max(s.r1 + 0.015, Math.min(s.r2 - 0.015, s.r1 + (s.iFrio[0] / (Nr - 1)) * (s.r2 - s.r1)));
      const zz = Math.max(0.055, Math.min(s.ancho - 0.055, (s.iFrio[1] / (Nz - 1)) * s.ancho));
      const px = X(rr), py = Y(z0[k] + zz);
      ctx.beginPath(); ctx.moveTo(px - 5, py - 4); ctx.lineTo(px + 5, py - 4); ctx.lineTo(px, py + 5); ctx.closePath();
      ctx.fillStyle = '#d4d4d4'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
      ctx.font = '600 11px Geist Mono, monospace'; ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.fillStyle = '#d4d4d4';
      const lx = diam ? X(-s.r2) + 4 : X(s.r1) + 4, ly = Y(z0[k] + s.ancho) + 14;
      ctx.strokeText(s.id, lx, ly); ctx.fillText(s.id, lx, ly);
    });
    // placas y difusor en negro (con un filo gris para que se vean sobre el fondo oscuro)
    const placa = (y0, e) => { const a = diam ? -rCanal : rMin - 0.025, b = diam ? rCanal : rMax + 0.05; ctx.fillStyle = '#000'; ctx.fillRect(X(a), Y(y0 + e), (b - a) * esc, Math.max(1.5, e * esc)); ctx.strokeStyle = '#3a4246'; ctx.lineWidth = 1; ctx.strokeRect(X(a) + 0.5, Y(y0 + e) + 0.5, (b - a) * esc - 1, Math.max(1.5, e * esc) - 1); };
    placa(0, E_BASE);
    z0.slice(1).forEach((zb) => placa(zb - E_PLACA, E_PLACA));
    // barra de color
    const bx = W - BAR + 10, by0 = 14, by1 = H - 24;
    for (let y = by0; y <= by1; y++) { const u = 1 - (y - by0) / (by1 - by0), c = lut[Math.round(u * 255)]; ctx.fillStyle = `rgb(${c})`; ctx.fillRect(bx, y, 10, 1); }
    ctx.strokeStyle = '#2a3236'; ctx.strokeRect(bx + 0.5, by0 + 0.5, 9, by1 - by0);
    ctx.font = '10.5px Geist Mono, monospace'; ctx.fillStyle = '#a3a3a3'; ctx.textBaseline = 'middle';
    for (let q = 0; q <= 4; q++) { const v = vmin + ((vmax - vmin) * q) / 4, y = by1 - ((by1 - by0) * q) / 4; ctx.fillText(n(v, vmax - vmin < 10 ? 1 : 0), bx + 14, y); }
    ctx.fillStyle = '#7d8487'; ctx.textBaseline = 'alphabetic'; ctx.fillText(modo === 'deficit' ? 'Tgas−T °C' : '°C', bx - 4, H - 6);
  });
  return (
    <div className="mod-pila" ref={caja}>
      {titulo && <div className="mod-pila-tit">{titulo}<span className="mono tenue">gas {n(Tg)} °C</span>{termino != null && t > termino && <em className="badge naranja">terminó · {n(termino, 1)} h</em>}</div>}
      <canvas ref={ref} role="img" data-modo={modo} data-escala={`${vmin.toFixed(1)}|${vmax.toFixed(1)}`} aria-label={`Campo de temperatura de la pila a las ${n(te, 1)} h (${modo})`} />
    </div>
  );
}

// ── gráfica de líneas con su propia x por serie ───────────────────────────────────────────────────────────
function ticks(a, b, k = 5) {
  const p0 = (b - a) / k, mag = Math.pow(10, Math.floor(Math.log10(p0))), paso = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= p0), out = [];
  for (let v = Math.ceil(a / paso) * paso; v <= b + 1e-9; v += paso) out.push(+v.toFixed(6));
  return out;
}
function GraficaLibre({ alto, series, xDom, yDom, xTitulo = 'tiempo (h)', yTitulo = '°C', cursor = null, descripcion, verticales = [] }) {
  const caja = useRef(null), [W, setW] = useState(400);
  useLayoutEffect(() => { const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width)))); ro.observe(caja.current); return () => ro.disconnect(); }, []);
  const m = { l: 44, r: 12, t: 8, b: 30 };
  const X = (v) => m.l + ((v - xDom[0]) / (xDom[1] - xDom[0])) * (W - m.l - m.r), Y = (v) => m.t + (1 - (v - yDom[0]) / (yDom[1] - yDom[0])) * (alto - m.t - m.b);
  const ley = series.filter((s) => !s.sinLeyenda);
  return (
    <div className="grafica mod-graf" ref={caja}>
      <div className="leyenda">{ley.map((s) => <span key={s.nombre}><svg width="18" height="8"><line x1="1" y1="4" x2="17" y2="4" stroke={s.color} strokeWidth={s.grosor || 2} strokeDasharray={s.guiones || 'none'} opacity={s.opacidad || 1} /></svg>{s.leyenda || s.nombre}</span>)}</div>
      <svg width={W} height={alto} role="img" aria-label={descripcion}>
        {ticks(yDom[0], yDom[1], 4).map((v) => <g key={v}><line x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} stroke="var(--linea)" /><text className="eje" x={m.l - 6} y={Y(v)} textAnchor="end" dominantBaseline="middle">{n(v)}</text></g>)}
        {ticks(xDom[0], xDom[1], Math.max(3, Math.floor(W / 80))).map((v) => <text key={v} className="eje" x={X(v)} y={alto - m.b + 16} textAnchor="middle">{n(v)}</text>)}
        <text className="eje" x={W - m.r} y={alto - m.b - 5} textAnchor="end">{xTitulo}</text>
        <text className="eje" x={4} y={m.t + 8}>{yTitulo}</text>
        {verticales.map((v, i) => <g key={i}><line x1={X(v.x)} x2={X(v.x)} y1={m.t} y2={alto - m.b} stroke={v.color || 'var(--texto-4)'} strokeDasharray="3 3" /><text className="eje halo" x={X(v.x) + 4} y={m.t + 10 + 12 * (v.fila || 0)} fill={v.color}>{v.texto}</text></g>)}
        {series.map((s) => {
          const d = Array.from(s.x, (x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(s.y[i]).toFixed(1)}`).join('');
          return <path key={s.nombre} d={d} fill="none" stroke={s.color} strokeWidth={s.grosor || 2} strokeDasharray={s.guiones || 'none'} opacity={s.opacidad || 1} strokeLinejoin="round" />;
        })}
        {cursor != null && <line x1={X(cursor)} x2={X(cursor)} y1={m.t} y2={alto - m.b} stroke="var(--acento)" strokeWidth="1.5" />}
      </svg>
    </div>
  );
}
// colores por rollo: inferno entre 0.4 y 0.95 (el tramo 0.15–0.85 de Paulina es para fondo blanco; aquí el fondo es oscuro)
const colorRollo = (k, nR) => colorLUT(INFERNO, 0.4 + (0.55 * k) / Math.max(1, nR - 1));

// ── pestañas ──────────────────────────────────────────────────────────────────────────────────────────────
const MODOS = [['propia', 'Propia'], ['comun', 'Común'], ['deficit', 'Déficit'], ['diametral', 'Corte diametral']];
const AYUDA_MODO = {
  propia: 'Una escala por instante para toda la pila: se ve el gradiente dentro de cada rollo.',
  comun: 'Una sola escala para todo el ciclo: se ve el calentamiento global.',
  deficit: 'T del gas − T del acero, centrado en cero: rojo = va por detrás del gas, azul = por delante.',
  diametral: 'La pila reflejada en r = 0 con el gas pintado a su temperatura, misma escala que el acero. El ancho del canal de gas es esquemático: Ternium no tiene el área de paso.',
};

function Mapas({ datos, fuente }) {
  const pila = datos.antes, tFin = pila.tFin;
  const [modo, setModo] = useState('propia');
  const reloj = useReloj(tFin);
  const escala = useMemo(() => (modo === 'propia' ? null : escalaDe([pila], modo)), [pila, modo]);
  const hitos = fuente === 'referencia' ? REF.instantes : [];
  const nR = pila.rollos.length;
  const series = [
    { nombre: 'Gas', x: pila.gas.t, y: pila.gas.Tg, color: '#7d8487', grosor: 2.2 },
    ...pila.rollos.flatMap((s, k) => [
      { nombre: `${s.id} punto frío`, leyenda: `${s.id} frío`, x: s.hist.t, y: s.hist.frio, color: colorRollo(k, nR), grosor: 1.6 },
      { nombre: `${s.id} punto caliente`, x: s.hist.t, y: s.hist.caliente, color: colorRollo(k, nR), grosor: 1, guiones: '2 3', sinLeyenda: true },
    ]),
  ];
  return (
    <div className="sub sub-mapas" {...panelDe('mapas')}>
      <section className="tarjeta mod-col-pila">
        <h3>Campo de temperatura de la pila</h3>
        <Relleno>{(alto) => <PilaCanvas pila={pila} t={reloj.t} modo={modo} escala={escala} alto={alto} />}</Relleno>
      </section>
      <section className="tarjeta">
        <div className="mod-ctrl">
          <div className="switch" style={{ '--n': 4, '--i': MODOS.findIndex(([k]) => k === modo) }} role="radiogroup" aria-label="Escala de color">
            {MODOS.map(([k, t]) => <button key={k} data-modo={k} aria-pressed={modo === k} onClick={() => setModo(k)}>{t}</button>)}
          </div>
          <p className="desc">{AYUDA_MODO[modo]} ▼ punto frío (menos dosis al final); placas y difusor en negro.</p>
          <Reproductor reloj={reloj} tFin={tFin} hitos={hitos} />
        </div>
        <h3 className="mod-sub">Punto frío (línea) y punto caliente (punteada) de cada rollo, con el gas</h3>
        <Relleno menos={26}>{(alto) => <GraficaLibre alto={alto} series={series} xDom={[0, tFin]} yDom={[0, 760]} cursor={reloj.t} descripcion="Historias del punto frío y del punto caliente por rollo con la curva del gas" />}</Relleno>
      </section>
    </div>
  );
}

function SoloReferencia() {
  return <div className="sub sub-vacia"><section className="tarjeta"><h3>Solo disponible para la carga de referencia</h3><p className="desc">Esta comparación necesita el optimizador de Paulina (cota, receta por tramos y orden óptimo). Por ahora sus resultados vienen de su notebook para la carga de referencia; el optimizador en JS para cualquier carga es la tarjeta N12.</p></section></div>;
}

function Acomodo({ datos }) {
  const { antes, despues } = datos;
  const tFin = Math.max(antes.tFin, despues.tFin);
  const reloj = useReloj(tFin);
  const escala = useMemo(() => escalaDe([antes, despues], 'comun'), [antes, despues]);
  const dA = REF.practica.dosis, dD = REF.dosis_opt;
  const peorA = Math.min(...dA), peorD = Math.min(...dD);
  return (
    <div className="sub sub-acomodo" {...panelDe('acomodo')}>
      <section className="tarjeta mod-col-pila">
        <Relleno>{(alto) => <PilaCanvas pila={antes} t={reloj.t} modo="comun" escala={escala} alto={alto} titulo={<b>Antes · {textoOrden(REF.carga.map((_, i) => i))}</b>} termino={antes.tFin} />}</Relleno>
      </section>
      <section className="tarjeta mod-col-pila">
        <Relleno>{(alto) => <PilaCanvas pila={despues} t={reloj.t} modo="comun" escala={escala} alto={alto} titulo={<b>Después · {textoOrden(REF.orden_opt)}</b>} termino={despues.tFin} />}</Relleno>
      </section>
      <section className="tarjeta mod-lado">
        <h3>Antiguo vs nuevo acomodo</h3>
        <p className="desc">Abajo hacia arriba. Antes: acomodo de partida con la práctica actual. Después: orden óptimo (maximin) con la receta ejecutada con potencia real. <b>Misma escala de color</b> en las dos ({n(escala[0])}–{n(escala[1])} °C) y mismo instante.</p>
        <div className="mod-kpis">
          <div><span>Dosis del peor rollo</span><b className="mono">{n(peorA, 3)} → {n(peorD, 3)}</b><small>h-eq</small></div>
          <div><span>Margen del peor rollo</span><b className="mono">×{n(REF.peor_opt / REF.peor_conv, 2)}</b><small>orden óptimo contra el convencional (peso ↓)</small></div>
          <div><span>Ciclo</span><b className="mono">{n(REF.practica.ciclo_h, 2)} → {n(REF.receta_potencia.ciclo_h, 2)}</b><small>h</small></div>
        </div>
        <Reproductor reloj={reloj} tFin={tFin} hitos={[antes.tFin, despues.tFin]} />
        <h4 className="mod-sub">Qué mirar</h4>
        <ul className="mod-lista">
          <li>El rollo que antes salía más frío ahora está en otra posición.</li>
          <li>El ciclo es más corto: la pila de la derecha termina antes y se queda congelada.</li>
          <li>La dosis del <b>peor</b> rollo es lo que decide; subirla es el objetivo, no que la pila se vea pareja.</li>
        </ul>
        <p className="desc">Con el orden convencional (peso ↓: {textoOrden(REF.orden_conv)}) el peor rollo recibiría {n(REF.peor_conv, 3)} h-eq; con el óptimo, {n(REF.peor_opt, 3)}.</p>
      </section>
    </div>
  );
}

function Curva({ datos }) {
  const [rollo, setRollo] = useState(REF.carga.findIndex((_, i) => REF.practica.dosis[i] === Math.min(...REF.practica.dosis)));
  const P = REF.practica.curva, C = REF.cota.curva, R = REF.receta_potencia.curva;
  const tFin = Math.max(P.t[P.t.length - 1], R.t[R.t.length - 1]);
  const a = REF.ahorro_min;
  const fr = datos.curvaFrio;
  return (
    <div className="sub sub-curva" {...panelDe('curva')}>
      <section className="tarjeta mod-ahorro">
        <div><span>Ahorro por control, a la misma temperatura ({n(REF.T_sat_hoy, 1)} °C)</span><b className="mono">{n(a.control)} min</b></div>
        <div><span>Si Ternium confirma {n(T_SAT_MAX)} °C</span><b className="mono">{n(a.total)} min</b></div>
        <p className="mod-alerta" role="note"><b>{n(a.temperatura)} min ({n(a.pct_temperatura)} %) dependen de calentar {n(T_SAT_MAX - REF.T_sat_hoy)} °C más.</b> {n(T_SAT_MAX)} °C es un tope metalúrgico supuesto (ejemplo) que Ternium no ha confirmado para SAE 1006/1010. Lo defendible hoy son {n(a.control)} min.</p>
      </section>
      <section className="tarjeta">
        <h3>Antigua vs nueva curva del gas</h3>
        <p className="desc">Receta: {REF.receta.texto} · se pega a la cota con {n(REF.receta.err_rms, 1)} °C RMS; con potencia real va {n(REF.receta_potencia.horas_al_tope, 1)} h al tope de {n(REF.potencia_W / 1000)} kW.</p>
        <Relleno menos={26}>{(alto) => <GraficaLibre alto={alto} xDom={[0, tFin]} yDom={[0, 760]}
          series={[
            { nombre: 'Cota teórica (no programable)', x: C.t, y: C.Tg, color: '#a3a3a3', grosor: 1.2, guiones: '2 3', opacidad: 0.6 },
            { nombre: `Práctica actual · ${n(REF.practica.ciclo_h, 2)} h`, x: P.t, y: P.Tg, color: '#7d8487', grosor: 2.2 },
            { nombre: `Receta con potencia real · ${n(REF.receta_potencia.ciclo_h, 2)} h`, x: R.t, y: R.Tg, color: 'var(--acento)', grosor: 2.2 },
          ]}
          verticales={[{ x: REF.receta_potencia.apagado_h, texto: `apagado ${n(REF.receta_potencia.apagado_h, 2)} h`, color: 'var(--acento)' }]}
          descripcion="Curva del gas: práctica actual, receta con potencia real y cota teórica" />}</Relleno>
      </section>
      <section className="tarjeta">
        <h3>Punto frío del rollo con cada curva</h3>
        <div className="switch mini" style={{ '--n': ids.length, '--i': rollo }} role="radiogroup" aria-label="Rollo">
          {ids.map((id, k) => <button key={id} aria-pressed={rollo === k} onClick={() => setRollo(k)}>{id}</button>)}
        </div>
        <Relleno menos={26}>{(alto) => <GraficaLibre alto={alto} xDom={[0, tFin]} yDom={[0, 760]}
          series={[
            { nombre: 'Gas · práctica', x: P.t, y: P.Tg, color: '#7d8487', grosor: 1, opacidad: 0.5, sinLeyenda: true },
            { nombre: 'Gas · receta', x: R.t, y: R.Tg, color: 'var(--acento)', grosor: 1, opacidad: 0.4, sinLeyenda: true },
            { nombre: `${ids[rollo]} con la práctica`, x: fr.practica[rollo].t, y: fr.practica[rollo].frio, color: '#a3a3a3', grosor: 2 },
            { nombre: `${ids[rollo]} con la receta`, x: fr.receta[rollo].t, y: fr.receta[rollo].frio, color: 'var(--acento)', grosor: 2 },
          ]}
          descripcion={`Punto frío del rollo ${ids[rollo]} con la práctica actual y con la receta`} />}</Relleno>
      </section>
    </div>
  );
}

// BART: con la tabla de ejemplo (o la real si existe) y la dosis de cada rollo antes y después
function Bart() {
  const rollos = REF.carga.map((c) => ({ familia: 'CS', espesor: c.espesor_mm, reduccion: c.reduccion_pct, sector: 'general' }));
  const dosisDespues = REF.carga.map((_, i) => REF.dosis_opt[REF.orden_opt.indexOf(i)]);
  const evA = rollos.map((r, i) => evaluar(r, REF.practica.dosis[i], 'general', { curvas: true }));
  const evD = rollos.map((r, i) => evaluar(r, dosisDespues[i], 'general', { curvas: true }));
  const sel = (ev) => [ev.props[0], ev.props[2]];   // cedencia y elongación: lo mecánico primero
  const filas = ids.flatMap((id, i) => [
    { etiqueta: `${id} antes`, critico: false, props: sel(evA[i]) },
    { etiqueta: `${id} desp.`, critico: true, props: sel(evD[i]) },
  ]).reverse();
  const um = umbral('general');
  // El modelo se lee al render: si build.mjs incrustó la tabla real, configurarModelo (app.jsx) ya la activó
  const real = esBartReal(), tipo = modeloActual();
  const dA = REF.practica.dosis;
  const riesgo = useMemo(() => curvasRiesgo(rollos, [...dA, ...dosisDespues]), [tipo, real, HISTORIAL.dMin, HISTORIAL.dMax]);
  const nR = ids.length;
  const marcas = ids.flatMap((id, i) => [
    { k: i, id, x: dA[i], p: evA[i].p, nueva: false },
    { k: i, id, x: dosisDespues[i], p: evD[i].p, nueva: true },
  ]);
  return (
    <div className="sub sub-bart" {...panelDe('bart')}>
      <section className="tarjeta">
        <h3>Riesgo contra dosis del punto frío <em className={`badge ${real ? 'verde' : 'naranja'}`}>{real ? 'BART real' : 'ejemplo'}</em></h3>
        <p className="desc">Física de Paulina → dosis del punto frío → {real ? 'BART de Max' : 'tabla de ejemplo (el BART real se construye en local)'} → P(fuera de especificación). Línea = media y banda = P10–P90 de los modelos plausibles. Rayado = fuera del historial ({n(riesgo.hist.dMin, 2)}–{n(riesgo.hist.dMax, 2)} h-eq): el BART no extrapola.</p>
        <div className="leyenda riesgo-dosis-ley">
          {ids.map((id, k) => <span key={id}><svg width="18" height="10"><rect x="1" y="1" width="16" height="8" fill={colorRollo(k, nR)} opacity="0.22" /><line x1="1" y1="5" x2="17" y2="5" stroke={colorRollo(k, nR)} strokeWidth="2" /></svg>{id}</span>)}
          <span><svg width="12" height="12"><circle cx="6" cy="6" r="4" fill="var(--fondo)" stroke="var(--texto-2)" strokeWidth="2" /></svg>práctica actual</span>
          <span><svg width="12" height="12"><circle cx="6" cy="6" r="4.5" fill="var(--texto-2)" /></svg>receta nueva</span>
          <span><i className="rayas" />fuera del historial</span>
        </div>
        <Relleno menos={6}>{(alto) => <RiesgoDosis alto={alto} datos={riesgo} marcas={marcas} um={um} nR={nR}
          descripcion="P(fuera de especificación) contra la dosis del punto frío por rollo, con la práctica actual y la receta nueva" />}</Relleno>
      </section>
      <section className="tarjeta">
        <h3>Cedencia y elongación por rollo, antes vs después {!real && <em className="badge naranja">ejemplo</em>}</h3>
        <p className="desc">Límites de Paulina/PCA: cedencia ≤ 40 ksi, elongación ≥ 30 %. Barra naranja = después de optimizar. {real ? 'BART de Max.' : 'Tabla de ejemplo: el BART real se construye en local (datos de Ternium).'}</p>
        <Relleno menos={40}>{(alto) => <IntervalosProp alto={alto} filas={filas} textoCritico="después de optimizar" descripcion="Cedencia y elongación por rollo antes y después de la optimización" />}</Relleno>
      </section>
    </div>
  );
}

// ── riesgo contra dosis: el modelo conjunto (física → dosis del punto frío → BART → P(fuera)) ──────────────────
// Rejilla log de la dosis sobre el dominio del historial (HISTORIAL, que configurarModelo toma de tabla.dominio) con
// margen a cada lado para que se vea dónde el BART ya no tiene datos. En cada dosis, evaluar() da la media y los
// cuantiles P10/P90 de P(fuera) entre los draws del posterior (los mismos draws para todos los rollos).
const pct = (p) => `${(100 * p).toLocaleString('es-MX', { maximumFractionDigits: p < 0.001 ? 3 : p < 0.01 ? 2 : 1 })} %`;
function curvasRiesgo(rollos, dosisMarcadas, N = 40) {
  const hist = { dMin: HISTORIAL.dMin, dMax: HISTORIAL.dMax };
  const lo = Math.min(hist.dMin / 2, ...dosisMarcadas.map((d) => d / 1.3)), hi = Math.max(hist.dMax * 1.5, ...dosisMarcadas.map((d) => d * 1.3));
  const la = Math.log(lo), lb = Math.log(hi);
  const x = Array.from({ length: N }, (_, i) => Math.exp(la + ((lb - la) * i) / (N - 1)));
  const curvas = rollos.map((r) => {
    const ev = x.map((d) => evaluar(r, d, r.sector));
    return { media: ev.map((e) => e.p), p10: ev.map((e) => e.p10), p90: ev.map((e) => e.p90) };
  });
  return { x, dom: [lo, hi], hist, curvas };
}

function RiesgoDosis({ alto, datos, marcas, um, nR, descripcion }) {
  const caja = useRef(null), [W, setW] = useState(400), [hover, setHover] = useState(null);
  useLayoutEffect(() => { const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width)))); ro.observe(caja.current); return () => ro.disconnect(); }, []);
  const m = { l: 50, r: 14, t: 22, b: 30 };
  const { x, dom, hist, curvas } = datos;
  const la = Math.log10(dom[0]), lb = Math.log10(dom[1]);
  const X = (d) => m.l + ((Math.log10(d) - la) / (lb - la)) * (W - m.l - m.r);
  const Y = (p) => m.t + (1 - (Math.min(0, Math.max(-4, Math.log10(Math.max(p, 1e-4)))) + 4) / 4) * (alto - m.t - m.b);   // 0.01 %–100 %, log
  const xt = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].filter((v) => v >= dom[0] && v <= dom[1]);
  const yt = [1e-4, 1e-3, 1e-2, 1e-1, 1];
  const xs = x.map((d) => X(d).toFixed(1));
  const linea = (ys) => xs.map((px, i) => `${i ? 'L' : 'M'}${px},${Y(ys[i]).toFixed(1)}`).join('');
  const banda = (c) => `${linea(c.p90)}L${xs.map((px, i) => `${px},${Y(c.p10[i]).toFixed(1)}`).reverse().join('L')}Z`;
  const y0 = m.t, y1 = alto - m.b, xa = X(hist.dMin), xb = X(hist.dMax);
  const mover = (ev) => {
    const px = ev.clientX - ev.currentTarget.getBoundingClientRect().left;
    if (px < m.l - 6 || px > W - m.r + 6) return setHover(null);
    let k = 0;
    for (let i = 1; i < x.length; i++) if (Math.abs(X(x[i]) - px) < Math.abs(X(x[k]) - px)) k = i;
    setHover(k);
  };
  const tabla = { columnas: ['Dosis (h-eq)', ...ids.map((id) => `${id} · media (P10–P90)`)], filas: x.map((d, i) => [n(d, 3), ...curvas.map((c) => `${pct(c.media[i])} (${pct(c.p10[i])}–${pct(c.p90[i])})`)]) };
  return (
    <div className="grafica mod-graf riesgo-dosis" ref={caja}>
      <VerTabla titulo={descripcion} tabla={tabla} />
      <svg width={W} height={alto} role="img" aria-label={descripcion} onPointerMove={mover} onPointerLeave={() => setHover(null)}>
        <defs><pattern id="rayado-historial" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="var(--gris-400)" strokeWidth="1.2" /></pattern></defs>
        {xa > m.l && <rect x={m.l} y={y0} width={xa - m.l} height={y1 - y0} fill="url(#rayado-historial)" opacity="0.7" />}
        {xb < W - m.r && <rect x={xb} y={y0} width={W - m.r - xb} height={y1 - y0} fill="url(#rayado-historial)" opacity="0.7" />}
        {yt.map((v) => <g key={v}><line x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} className="rejilla" /><text className="eje" x={m.l - 8} y={Y(v)} textAnchor="end" dominantBaseline="middle">{pct(v)}</text></g>)}
        {xt.map((v) => <text key={v} className="eje" x={X(v)} y={y1 + 16} textAnchor="middle">{n(v, v < 0.1 ? 2 : v < 1 ? 1 : 0)}</text>)}
        <line x1={m.l} x2={W - m.r} y1={y1} y2={y1} className="base" />
        <text className="eje" x={W - m.r} y={alto - 2} textAnchor="end">dosis del punto frío (h-eq, log)</text>
        <text className="eje" x={m.l - 8} y={m.t - 10} textAnchor="end">P(fuera)</text>
        {curvas.map((c, k) => <path key={`b${k}`} d={banda(c)} fill={colorRollo(k, nR)} opacity="0.14" />)}
        {curvas.map((c, k) => <path key={`l${k}`} d={linea(c.media)} fill="none" stroke={colorRollo(k, nR)} strokeWidth="2" strokeLinejoin="round" />)}
        <line x1={m.l} x2={W - m.r} y1={Y(um)} y2={Y(um)} stroke="rgba(212,212,212,0.45)" strokeDasharray="4 4" />
        <text className="eje halo" x={m.l + 6} y={Y(um) - 6}>umbral de laboratorio · {pct(um)}</text>
        {marcas.map((mk) => mk.nueva
          ? <circle key={`${mk.id}n`} cx={X(mk.x)} cy={Y(mk.p)} r="5" fill={colorRollo(mk.k, nR)} stroke="#040506" strokeWidth="2"><title>{`${mk.id} · receta nueva: ${n(mk.x, 3)} h-eq, P(fuera) ${pct(mk.p)}`}</title></circle>
          : <circle key={`${mk.id}a`} cx={X(mk.x)} cy={Y(mk.p)} r="4.5" fill="var(--fondo)" stroke={colorRollo(mk.k, nR)} strokeWidth="2"><title>{`${mk.id} · práctica actual: ${n(mk.x, 3)} h-eq, P(fuera) ${pct(mk.p)}`}</title></circle>)}
        {hover !== null && <line x1={xs[hover]} x2={xs[hover]} y1={y0} y2={y1} stroke="rgba(212,212,212,0.28)" />}
        {hover !== null && curvas.map((c, k) => <circle key={k} cx={xs[hover]} cy={Y(c.media[hover])} r="3.5" fill={colorRollo(k, nR)} stroke="#040506" strokeWidth="1.5" />)}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: Math.min(W - 230, Math.max(0, +xs[hover] + 12)), top: m.t }}>
          <div className="tt-titulo">{n(x[hover], 3)} h-eq{x[hover] < hist.dMin || x[hover] > hist.dMax ? ' · fuera del historial' : ''}</div>
          {curvas.map((c, k) => (
            <div className="tt-fila" key={k}>
              <svg width="12" height="6"><line x1="1" y1="3" x2="11" y2="3" stroke={colorRollo(k, nR)} strokeWidth="2" /></svg>
              <b>{pct(c.media[hover])}</b><span>{ids[k]} · P10–P90 {pct(c.p10[hover])}–{pct(c.p90[hover])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function VistaModelo({ pestana, ir, paramsSim }) {
  const [fuente, setFuente] = useState('referencia');
  const datos = useDatosModelo(fuente, fuente === 'referencia' ? [] : paramsSim);
  const extra = (<>
    {fuente === 'referencia' && <span className="nota-ref">Ø interior 0.508 m, como en el notebook</span>}
    <div className="switch" style={{ '--n': 2, '--i': fuente === 'referencia' ? 0 : 1 }} role="radiogroup" aria-label="Carga">
      <button aria-pressed={fuente === 'referencia'} onClick={() => setFuente('referencia')} title="La carga de 4 rollos del notebook de Paulina">Referencia (notebook)</button>
      <button aria-pressed={fuente === 'simulador'} onClick={() => setFuente('simulador')} title="La carga armada en Horno 3D">Carga del simulador</button>
    </div>
  </>);
  const necesitaRef = pestana !== 'mapas' && fuente !== 'referencia';
  return (
    <div className="tablero modelo">
      <Pestanas vista="modelo" pestana={pestana} ir={ir} extra={extra} />
      {pestana === 'bart' ? (fuente === 'referencia' ? <Bart /> : <SoloReferencia />)
        : necesitaRef ? <SoloReferencia />
        : !datos ? <div className="sub sub-vacia"><p className="tenue"><Spinner /> Calculando los campos con la física de Paulina…</p></div>
        : pestana === 'mapas' ? <Mapas datos={datos} fuente={fuente} />
        : pestana === 'acomodo' ? <Acomodo datos={datos} />
        : <Curva datos={datos} />}
      <p className="pie-tablero">{CREDITO}. Campos recalculados con la traducción JS de su código (paridad &lt; 0.01 %); curvas de la optimización: su notebook ejecutado tal cual.</p>
    </div>
  );
}
