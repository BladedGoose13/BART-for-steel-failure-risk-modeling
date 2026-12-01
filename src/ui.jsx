// Piezas de interfaz compartidas: formato, controles e iconos (trazo de 1.5 px, esquinas redondeadas).
const { useState, useEffect, useRef } = React;

export const n = (v, d = 0) => (v === null || v === undefined ? '—' : v.toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const hrs = (v) => n(v, Number.isInteger(v) ? 0 : 1);
export const pct = (v) => (v < 0.001 ? '<0.1 %' : `${n(100 * v, v < 0.1 ? 1 : 0)} %`);
export const rangoPct = (a, b) => `${a < 0.001 ? '<0.1' : n(100 * a, a < 0.1 ? 1 : 0)}–${n(100 * b, b < 0.1 ? 1 : 0)} %`;

// Número que se desliza hacia su nuevo valor
export function useNumero(valor, ms = 550) {
  const [v, setV] = useState(valor), desde = useRef(valor), raf = useRef(0);
  useEffect(() => {
    const a = desde.current, t0 = performance.now();
    cancelAnimationFrame(raf.current);
    const paso = (t) => {
      const u = Math.min(1, (t - t0) / ms), x = a + (valor - a) * (1 - Math.pow(1 - u, 3));
      setV(x); desde.current = x;
      if (u < 1) raf.current = requestAnimationFrame(paso);
    };
    raf.current = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf.current);
  }, [valor]);
  return v;
}

export const Spinner = () => <span className="spinner" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ transform: `rotate(${i * 30}deg)`, animationDelay: `${-1.2 + i * 0.1}s` }} />)}</span>;

export function Deslizador({ etiqueta, valor, min, max, paso, unidad, dec = 0, onChange, marca }) {
  const pos = (v) => `${((Math.min(max, Math.max(min, v)) - min) / (max - min)) * 100}%`;
  return (
    <label className="ctrl">
      <div className="ctrl-cab">{etiqueta}<span className="valor">{n(valor, dec)}<em>{unidad}</em></span></div>
      <div className="pista-ctrl">
        <input type="range" min={min} max={max} step={paso} value={valor} style={{ '--pct': pos(valor) }} onChange={(e) => onChange(+e.target.value)} aria-label={etiqueta} />
        {marca && <span className="marca-ctrl" style={{ left: pos(marca.valor) }} title={marca.titulo}><i />{marca.texto}</span>}
      </div>
    </label>
  );
}

export function Switch({ etiqueta, opciones, valor, onChange, chico, bloqueado }) {
  const i = Math.max(0, opciones.findIndex(([v]) => v === valor));
  return (
    <div className="ctrl">
      {etiqueta && <div className="ctrl-cab">{etiqueta}</div>}
      <div className={`switch ${chico ? 'chico' : ''} ${bloqueado ? 'bloqueado' : ''}`} role="group" aria-label={etiqueta} style={{ '--n': opciones.length, '--i': i }}
        title={bloqueado ? 'Fijo: el BART real es de acero general, sin familia ni destino' : undefined}>
        {opciones.map(([v, t]) => <button key={v} aria-pressed={v === valor} disabled={bloqueado} onClick={() => onChange(v)}>{t}</button>)}
      </div>
    </div>
  );
}

// Iconos propios, de línea
const I = ({ children, t = 16 }) => <svg width={t} height={t} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
export const Icono = {
  horno: (p) => <I {...p}><path d="M3 14.5V6a5 5 0 0 1 10 0v8.5M1.5 14.5h13" /><path d="M6 14.5V8.5h4v6" /></I>,
  tablero: (p) => <I {...p}><rect x="1.75" y="1.75" width="5.5" height="7" rx="1" /><rect x="8.75" y="1.75" width="5.5" height="4" rx="1" /><rect x="8.75" y="7.25" width="5.5" height="7" rx="1" /><rect x="1.75" y="10.25" width="5.5" height="4" rx="1" /></I>,
  campana: (p) => <I {...p}><path d="M3.5 14V6.5a4.5 4.5 0 0 1 9 0V14M2 14h12" /></I>,
  gas: (p) => <I {...p}><path d="M2 5.5h7.5a2 2 0 1 0-2-2M2 8.5h11a2 2 0 1 1-2 2M2 11.5h5" /></I>,
  corte: (p) => <I {...p}><path d="M8 2v6h6" /><path d="M14 8a6 6 0 1 1-6-6" /></I>,
  girar: (p) => <I {...p}><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" /><path d="M12.5 1.5v3h-3" /></I>,
  centrar: (p) => <I {...p}><path d="M2 5.5V2h3.5M10.5 2H14v3.5M14 10.5V14h-3.5M5.5 14H2v-3.5" /><circle cx="8" cy="8" r="2" /></I>,
  play: (p) => <I {...p}><path d="M4.5 2.8v10.4L13 8z" fill="currentColor" /></I>,
  pausa: (p) => <I {...p}><path d="M5 2.5v11M11 2.5v11" strokeWidth="2.2" /></I>,
  inicio: (p) => <I {...p}><path d="M3 2.5v11M13 3L6 8l7 5z" fill="currentColor" /></I>,
  cerrar: (p) => <I {...p}><path d="M4 4l8 8M12 4l-8 8" /></I>,
  bajar: (p) => <I {...p}><path d="M8 2v8.5M4.5 7.5L8 11l3.5-3.5M2.5 14h11" /></I>,
  mas: (p) => <I {...p}><path d="M8 3v10M3 8h10" /></I>,
  aplicar: (p) => <I {...p}><path d="M2.5 8.5l3.5 3.5 7.5-8" /></I>,
  info: (p) => <I {...p}><circle cx="8" cy="8" r="6.25" /><path d="M8 7.2v4M8 4.9v.1" /></I>,
  planta: (p) => <I {...p}><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1" /><path d="M1.75 6h12.5M1.75 9.75h12.5M6 2.25v11.5" /></I>,
  datos: (p) => <I {...p}><path d="M6 10l4-4" /><path d="M7.5 4.5l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7L11.2 8.2M8.5 11.5l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7l1.2-1.2" /></I>,
  receta: (p) => <I {...p}><path d="M6.5 9.6V3a1.5 1.5 0 0 1 3 0v6.6a3 3 0 1 1-3 0z" /><path d="M8 7v4.2M11.5 3.5h2M11.5 6h2" /></I>,
  pila: (p) => <I {...p}><rect x="3" y="1.75" width="10" height="3.5" rx="1" /><rect x="3" y="6.5" width="10" height="3.5" rx="1" /><path d="M1.5 14.25h13M4 11.25h8" /></I>,
  rollo: (p) => <I {...p}><ellipse cx="8" cy="4" rx="5.25" ry="2" /><path d="M2.75 4v8c0 1.1 2.35 2 5.25 2s5.25-.9 5.25-2V4" /><ellipse cx="8" cy="4" rx="1.6" ry=".6" /></I>,
  barra: (p) => <I {...p}><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1.5" /><path d="M6 2.25v11.5" /></I>,
  abajo: (p) => <I {...p}><path d="M4 6l4 4 4-4" /></I>,
  filas: (p) => <I {...p}><path d="M2 3.5h12M2 6.5h12M2 9.5h12M2 12.5h12" /></I>,
  copiar: (p) => <I {...p}><rect x="5.25" y="5.25" width="8.5" height="8.5" rx="1.25" /><path d="M10.75 5.25V3.5a1.25 1.25 0 0 0-1.25-1.25H3.5A1.25 1.25 0 0 0 2.25 3.5v6a1.25 1.25 0 0 0 1.25 1.25h1.75" /></I>,
};

// Coincidencia de una media query (se actualiza al cambiar el tamaño)
export function useMedia(q) {
  const [si, setSi] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q), f = () => setSi(m.matches);
    m.addEventListener('change', f); f();
    return () => m.removeEventListener('change', f);
  }, [q]);
  return si;
}
