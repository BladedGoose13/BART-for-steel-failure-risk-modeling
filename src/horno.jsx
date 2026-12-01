// Vista principal: el horno en 3D, la carga (arrastrar y soltar) y la animación del recocido.
import { HORNOS, PATIO, MAX_ROLLOS, OD_MAX, pila, pesoMax, pesoMin, nombreRollo } from './furnace.js';
import { FAMILIAS, SECTORES } from './model.js';
import { geometria, erroresRollo } from './fisica/simulacion.js';
import { crearEscena } from './scene3d.js';
import { PARADAS_T, PARADAS_D, posicion, paradasCSS } from './colormap.js';
import { cubre, valorVivo, avisoCampo } from './campovivo.js';
import { n, hrs, Deslizador, Switch, Icono, Spinner } from './ui.jsx';

const { useState, useEffect, useRef, useLayoutEffect } = React;

export const FASES = (p) => [['Calentamiento', 0, p.tR], ['Saturación', p.tR, p.tR + p.tS], ['Enfriamiento', p.tR + p.tS, p.tEnd]];
const NIVEL = { ok: 'Enviar', aviso: 'A laboratorio', critico: 'Riesgo alto' };
const SECTOR_CORTO = { general: 'General', automotriz: 'Automotriz', construccion: 'Construcción' };

// ---------- Paneles del menú lateral: horno, receta, carga y rollo seleccionado ----------
export function PanelHorno({ horno, cambiarHorno }) {
  return (
    <div className="opciones" role="radiogroup" aria-label="Tipo de horno">
      {Object.entries(HORNOS).map(([k, h]) => (
        <button key={k} className="opcion" role="radio" aria-checked={horno === k} onClick={() => cambiarHorno(k)}>
          <i className="radio" /><span><b>{h.nombre}{h.fuente === 'ejemplo' && <em className="tenue"> · ejemplo</em>}</b><span>{h.descripcion}{h.notaFisica && horno === k ? ` ${h.notaFisica}` : ''}</span></span>
        </button>
      ))}
    </div>
  );
}

export function PanelReceta({ receta, setReceta, tOpt }) {
  return (
    <>
      <Deslizador etiqueta="Temperatura de saturación" valor={receta.Tsat} min={640} max={740} paso={5} unidad="°C" onChange={(v) => setReceta((r) => ({ ...r, Tsat: v }))} />
      <Deslizador etiqueta="Tiempo de saturación" valor={receta.tSat} min={4} max={40} paso={0.5} dec={1} unidad="h" onChange={(v) => setReceta((r) => ({ ...r, tSat: v }))}
        marca={tOpt !== null && tOpt !== undefined ? { valor: tOpt, texto: 't*', titulo: `Tiempo óptimo: ${hrs(tOpt)} h` } : null} />
      {tOpt !== null && tOpt !== undefined && Math.abs(tOpt - receta.tSat) >= 0.25 && (
        <button className="enlace" onClick={() => setReceta((r) => ({ ...r, tSat: tOpt }))}><Icono.aplicar t={14} />Usar t* = {hrs(tOpt)} h</button>
      )}
    </>
  );
}

// ---------- La carga: arrastrar y soltar hasta 4 rollos ----------
// El marco de la pila ocupa el alto libre del panel; la escala (px por metro) se ajusta a ese alto.
const PIE = 16;
export function Pila({ rollos, setRollos, horno, seleccion, setSeleccion, critico, niveles, avisar, nuevoId }) {
  const H = HORNOS[horno], marco = useRef(null), ref = useRef(null);
  const [arr, setArr] = useState(null), [altoMarco, setAltoMarco] = useState(220);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setAltoMarco(e.contentRect.height));
    ro.observe(marco.current);
    return () => ro.disconnect();
  }, []);
  const escala = Math.max(1, (altoMarco - PIE - 20) / H.alturaMax);
  const sinArrastrado = (a) => (a.origen === 'pila' ? rollos.filter((r) => r.id !== a.id) : rollos);
  const delArrastre = (a) => (a.origen === 'pila' ? rollos.find((r) => r.id === a.id) : { ...PATIO.find((m) => m.modelo === a.modelo), id: 'nuevo' });

  const indiceSobre = (x, y, a) => {
    const rc = marco.current.getBoundingClientRect();
    if (x < rc.left - 30 || x > rc.right + 30 || y < rc.top - 40 || y > rc.bottom + 20) return null;
    const base = sinArrastrado(a), { ys } = pila(base), yM = (rc.bottom - PIE - y) / escala;
    return base.filter((r, k) => ys[k] + r.ancho / 2000 < yM).length;
  };
  const listaCon = (a) => {
    const base = sinArrastrado(a);
    if (a.sobre === null) return base;
    const l = [...base]; l.splice(a.sobre, 0, delArrastre(a)); return l;
  };
  const cabe = (l) => l.length <= MAX_ROLLOS && pila(l).altura <= H.alturaMax + 1e-6;

  const terminar = (a) => {
    if (!a.activo) {   // un toque: selecciona el rollo o agrega el del patio arriba de la pila
      if (a.origen === 'pila') return setSeleccion(a.id === seleccion ? null : a.id);
      const l = [...rollos, { ...PATIO.find((m) => m.modelo === a.modelo), id: nuevoId() }];
      if (!cabe(l)) return avisar(l.length > MAX_ROLLOS ? `Caben hasta ${MAX_ROLLOS} rollos por carga` : `No cabe: la carga pasaría de ${n(H.alturaMax, 1)} m`);
      return setRollos(l);
    }
    if (a.sobre === null) {
      if (a.origen === 'pila') { setRollos(rollos.filter((r) => r.id !== a.id)); if (seleccion === a.id) setSeleccion(null); avisar('Rollo retirado de la carga'); }
      return;
    }
    const l = listaCon(a);
    if (!cabe(l)) return avisar(l.length > MAX_ROLLOS ? `Caben hasta ${MAX_ROLLOS} rollos por carga` : `No cabe: la carga pasaría de ${n(H.alturaMax, 1)} m`);
    setRollos(a.origen === 'patio' ? l.map((r) => (r.id === 'nuevo' ? { ...r, id: nuevoId() } : r)) : l);
  };
  const empezar = (e, origen, dato) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const a = { origen, ...dato, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, activo: false, sobre: null };
    ref.current = a; setArr({ ...a });
    const mover = (ev) => {
      const s = ref.current;
      s.x = ev.clientX; s.y = ev.clientY;
      if (!s.activo && Math.hypot(s.x - s.x0, s.y - s.y0) > 5) s.activo = true;
      if (s.activo) s.sobre = indiceSobre(s.x, s.y, s);
      setArr({ ...s });
    };
    const soltar = () => {
      removeEventListener('pointermove', mover); removeEventListener('pointerup', soltar); removeEventListener('pointercancel', soltar);
      const s = ref.current; ref.current = null; setArr(null); terminar(s);
    };
    addEventListener('pointermove', mover); addEventListener('pointerup', soltar); addEventListener('pointercancel', soltar);
  };

  // Teclado: Enter/espacio selecciona; ↑/↓ mueven el foco; Alt+↑/↓ (o Mayús) cambian la posición; Supr/Retroceso quitan
  const teclaBarra = (e, r, k) => {
    const barras = () => [...e.currentTarget.parentElement.querySelectorAll('.barra:not(.fantasma)')];
    const enfocar = (id) => requestAnimationFrame(() => { const b = marco.current && marco.current.querySelector(`.barra[data-id="${id}"]`); if (b) b.focus(); });
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSeleccion(r.id === seleccion ? null : r.id); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = e.key === 'ArrowUp' ? 1 : -1, j = k + d;
      if (e.altKey || e.shiftKey) {
        if (j < 0 || j >= rollos.length) return;
        const l = rollos.slice(); [l[k], l[j]] = [l[j], l[k]];
        if (!cabe(l)) return avisar('No cabe en esa posición');
        setRollos(l); avisar(`Rollo movido a la posición ${j + 1}`); enfocar(r.id);
      } else { const b = barras()[j]; if (b) b.focus(); }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      setRollos(rollos.filter((q) => q.id !== r.id)); if (seleccion === r.id) setSeleccion(null); avisar('Rollo retirado de la carga');
      const v = rollos[k + 1] || rollos[k - 1]; if (v) enfocar(v.id);
    }
  };
  const activo = arr && arr.activo;
  const lista = activo ? listaCon(arr) : rollos;
  const { ys, altura } = pila(lista);
  const noCabe = activo && arr.sobre !== null && !cabe(lista);
  const retirar = activo && arr.origen === 'pila' && arr.sobre === null;
  const fantasma = activo ? delArrastre(arr) : null;
  return (
    <div className="panel-carga">
      <div ref={marco} className={`marco-pila ${activo ? 'arrastrando' : ''} ${noCabe ? 'no-cabe' : ''} ${retirar ? 'retirar' : ''}`}>
        <div className="techo" style={{ bottom: PIE + H.alturaMax * escala }}><span>{noCabe ? 'No cabe' : retirar ? 'Suelta afuera para retirar' : `altura máx. ${n(H.alturaMax, 1)} m`}</span></div>
        <div className="difusora" style={{ height: PIE }} />
        {!lista.length && <div className="vacia">Arrastra rollos del patio</div>}
        {lista.map((r, k) => {
          const esFantasma = activo && (r.id === 'nuevo' || (arr.origen === 'pila' && r.id === arr.id));
          const od = 2 * geometria(r).Ro, nivel = niveles && niveles[r.id];
          return (
            <div key={r.id} className={`barra ${esFantasma ? 'fantasma' : ''} ${seleccion === r.id ? 'sel' : ''} ${critico === r.id ? 'critico' : ''}`}
              style={{ bottom: PIE + ys[k] * escala, height: Math.max(14, (r.ancho / 1000) * escala - 3), width: `${Math.min(100, (od / OD_MAX) * 100)}%` }}
              onPointerDown={(e) => !esFantasma && empezar(e, 'pila', { id: r.id })} role="button" tabIndex={0} data-id={r.id} aria-pressed={seleccion === r.id} aria-keyshortcuts="ArrowUp ArrowDown Alt+ArrowUp Alt+ArrowDown Delete" aria-label={`Posición ${k + 1} de ${rollos.length}: ${nombreRollo(r)}. Flechas para moverte, Alt y flechas para subir o bajar, Supr para quitar`}
              onKeyDown={(e) => teclaBarra(e, r, k)}>
              <b>{k + 1}</b><span className="nom">{nombreRollo(r)}</span>
              {!esFantasma && erroresRollo(r).length > 0 && <i className="fuera-rango" title={`Fuera de los rangos de Ternium (Rollo.validar): ${erroresRollo(r).join('; ')}`} aria-label="Fuera de rango">!</i>}
              {nivel && !esFantasma && <i className={`punto ${nivel}`} title={NIVEL[nivel]} />}
            </div>
          );
        })}
      </div>
      <div className="patio">
        <div className="cab-grupo"><span className="etiqueta">Patio</span><span className="tenue">arrastra o toca para agregar</span></div>
        <div className="fichas">
          {PATIO.map((m) => (
            <button key={m.modelo} className="ficha" onPointerDown={(e) => empezar(e, 'patio', { modelo: m.modelo })}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); terminar({ origen: 'patio', modelo: m.modelo, activo: false }); } }}
              title={`Acero general · ${m.peso} t`}>
              {m.espesor.toFixed(2)}×{m.ancho}
            </button>
          ))}
        </div>
      </div>
      {activo && <div className="arrastre" style={{ transform: `translate(${arr.x + 12}px, ${arr.y + 10}px)` }}>{fantasma.espesor.toFixed(2)}×{fantasma.ancho}</div>}
    </div>
  );
}

// ---------- Rollo seleccionado (el nombre y la posición van en la cabecera del panel) ----------
export function PanelRollo({ r, k, set, quitar, alturaLibre }) {
  const max = pesoMax(r.ancho, r.diamInt), min = pesoMin(r.ancho, r.diamInt), anchoMax = Math.min(1320, Math.floor((alturaLibre * 1000 + r.ancho) / 10) * 10);
  const errores = erroresRollo(r);
  return (
    <div className="ajustes-rollo" aria-label={`Rollo de la posición ${k + 1}`}>
      {errores.length > 0 && <p className="aviso-rango" role="status"><b>Fuera de los rangos de Ternium</b> (se simula igual): {errores.join('; ')}</p>}
      <div className="en-linea">
        <Switch etiqueta="Familia" chico bloqueado valor="general" onChange={() => {}} opciones={[['general', 'Acero general']]} />
        <Switch etiqueta="Destino" chico bloqueado valor="general" onChange={() => {}} opciones={[['general', 'ASTM A1008 (provisional)']]} />
      </div>
      <div className="rejilla-2">
        <Deslizador etiqueta="Espesor" valor={r.espesor} min={0.3} max={3.45} paso={0.05} dec={2} unidad="mm" onChange={(v) => set({ espesor: v })} />
        <Deslizador etiqueta="Ancho" valor={r.ancho} min={720} max={Math.max(720, anchoMax)} paso={10} unidad="mm" onChange={(v) => set({ ancho: v, peso: Math.min(Math.max(r.peso, pesoMin(v, r.diamInt)), pesoMax(v, r.diamInt)) })} />
        <Deslizador etiqueta="Peso" valor={Math.min(Math.max(r.peso, min), max)} min={min} max={Math.max(min + 0.1, max)} paso={0.1} dec={1} unidad="t" onChange={(v) => set({ peso: v })} />
        <Deslizador etiqueta="Reducción" valor={r.reduccion} min={40} max={81} paso={1} unidad="%" onChange={(v) => set({ reduccion: v })} />
      </div>
      <button className="boton fantasma-btn" onClick={quitar}>Quitar de la carga</button>
    </div>
  );
}

// ---------- Visor 3D ----------
const DESC_PARTE = {
  interior: ['Campana interior', 'Encierra la atmósfera protectora; el ventilador la recircula.'],
  calentamiento: ['Campana de calentamiento', 'Sus quemadores calientan la campana interior desde afuera.'],
  enfriamiento: ['Campana de enfriamiento', 'Sopla aire sobre la campana interior para enfriar la carga.'],
  placa: ['Placa convectora', 'Separa los rollos y deja pasar el gas entre ellos.'],
  base: ['Base y ventilador', 'El ventilador empuja el gas por la placa difusora y lo succiona por los ojos de los rollos.'],
};
// De dónde sale el campo 3D en vivo (gemelo con la T medida o modelo con la receta planeada) y si está degradado o viejo.
// Se recalcula cada 2 s para notar los datos viejos aunque no lleguen mensajes.
function AvisoCampo({ campo, fuente, fase }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setAhora(Date.now()), 2000); return () => clearInterval(i); }, []);
  const a = avisoCampo({ campo, fuente, fase, ahora });
  return (
    <p className={`aviso-campo ${a.nivel}`} data-fuente-campo={a.fuente} data-nivel={a.nivel} title={a.detalle} role="status">
      <i className={`punto ${a.nivel === 'ok' ? 'ok' : a.nivel === 'aviso' ? 'aviso' : 'tenue'}`} /><span><b>{a.texto}</b><small>{a.detalle}</small></span>
    </p>
  );
}

// Extremos de la escala de temperatura del 3D: mínimo y máximo de toda la carga en el instante que se dibuja (la escena
// los escribe en estado.escalaT en cada cuadro). Se leen a ~4 Hz y se escriben al DOM, sin re-render de React.
function MarcasInstante({ escenaRef }) {
  const lo = useRef(null), hi = useRef(null);
  useEffect(() => {
    const leer = () => {
      const s = escenaRef.current && escenaRef.current.estado.escalaT, d = s && s.max - s.min < 10 ? 1 : 0;
      if (lo.current) lo.current.textContent = s ? n(s.min, d) : '—';
      if (hi.current) hi.current.textContent = `${s ? n(s.max, d) : '—'} °C`;
    };
    leer();
    const id = setInterval(leer, 250);
    return () => clearInterval(id);
  }, [escenaRef]);
  return <div className="marcas" title="Escala del instante: mínimo y máximo de toda la carga"><span ref={lo} style={{ left: 0 }}>—</span><span ref={hi} style={{ left: '100%' }}>— °C</span></div>;
}

export function Visor({ escenaRef, rollos, sims, horno, receta, vista, setVista, seleccion, setSeleccion, critico, proceso, tAnim, reproduciendo, alternar, buscar, vel, setVel, ocupado, vivo = null, campoVivo = null, proyVivo = null }) {
  // vivo: { tAhora, seguir, irAhora, campo: { campo, fuente, fase } } cuando se ve una base de la planta (solo lectura); null en el simulador
  // campoVivo: { [id del rollo]: campo del gemelo } (src/campovivo.js); donde cubre el instante, la escena lo dibuja en vez del modelo
  // proyVivo: { [id del rollo]: simulación del motor que arranca del último cuadro del gemelo }; después de «ahora» va en vez del modelo
  const lienzo = useRef(null), capa = useRef(null), vivoR = useRef(vivo), eligeR = useRef(setSeleccion);
  vivoR.current = vivo; eligeR.current = setSeleccion;   // la escena se crea una vez: el elegir de cada modo (simulador o en vivo) va por ref
  const [pase, setPase] = useState(null), [sinGL, setSinGL] = useState(false), [, setLista] = useState(false);
  const lecturaT = useRef(null), lecturaF = useRef(null), avance = useRef(null), rango = useRef(null);
  const H = HORNOS[horno];

  useEffect(() => {
    let e = null;
    try { e = crearEscena(lienzo.current, capa.current, { alPasar: setPase, alElegir: (id) => eligeR.current(id) }); } catch (err) { console.error(err); }
    if (!e) { setSinGL(true); return; }
    escenaRef.current = e; setLista(true);
    lienzo.current.__escena = e;   // para las pruebas (Playwright leen escena.lectura())
    return () => { e.destruir(); escenaRef.current = null; };
  }, []);

  // Estado de React → escena (asignaciones baratas en cada render)
  const e = escenaRef.current;
  if (e) {
    const { ys } = pila(rollos);
    e.estado.rollos = rollos.map((r, k) => ({ id: r.id, ...geometria(r), y0: ys[k], sim: sims[r.id] || null, vivo: (campoVivo && campoVivo[r.id]) || null, proy: (proyVivo && proyVivo[r.id]) || null }));
    e.estado.alturaMax = H.alturaMax; e.estado.h = H.h;
    e.estado.critico = rollos.findIndex((r) => r.id === critico);
    e.estado.seleccion = seleccion; e.estado.modo = vista.modo;
    e.estado.capas = { campanas: vista.campanas, gas: vista.gas, corte: vista.corte }; e.estado.autoGiro = vista.giro;
    e.estado.proceso = proceso; e.estado.tiempo = () => tAnim.current;
    e.estado.foco = vivo ? seleccion : null;   // en vivo, la cámara se acerca al rollo elegido
    e.estado.proyeccion = vivo ? () => tAnim.current > vivo.tAhora + 0.02 : null;   // lo que pasa de «ahora» es proyección: se dibuja atenuado
  }

  // Lectura de tiempo y fase sin re-render de React
  useEffect(() => {
    let raf;
    const f = () => {
      const t = tAnim.current, fase = FASES(proceso).find(([, , b]) => t <= b + 1e-6) || FASES(proceso)[2];
      if (lecturaT.current) lecturaT.current.textContent = n(t, 1);
      const v = vivoR.current, previo = v && t > 0.001 && t < proceso.tEnd - 0.01 ? (t > v.tAhora + 0.02 ? 'Proyección · ' : 'Medido · ') : '';
      if (lecturaF.current) lecturaF.current.textContent = e && e.estado.cerrado === false && t === 0 ? 'Cerrando campanas' : t <= 0 && !reproduciendo ? 'Carga abierta' : t >= proceso.tEnd - 0.01 ? 'Ciclo terminado' : previo + fase[0];
      if (avance.current) avance.current.style.width = `${(Math.min(t, proceso.tEnd) / proceso.tEnd) * 100}%`;
      if (rango.current && document.activeElement !== rango.current) rango.current.value = t;
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [proceso, reproduciendo]);

  // Valor del campo bajo el puntero
  const valorEn = (sim, rn, zn) => {
    const f = Math.min(sim.nCuadros - 1, Math.max(0, (tAnim.current - (sim.t0 || 0)) / sim.dtCuadro)), a = Math.floor(f), b = Math.min(sim.nCuadros - 1, a + 1), w = f - a;
    const x = Math.max(0, Math.min(sim.Nr - 1, rn * (sim.Nr - 1))), y = Math.max(0, Math.min(sim.Nz - 1, zn * (sim.Nz - 1)));
    const i0 = Math.floor(x), j0 = Math.floor(y), i1 = Math.min(sim.Nr - 1, i0 + 1), j1 = Math.min(sim.Nz - 1, j0 + 1), u = x - i0, v = y - j0;
    const src = vista.modo === 'T' ? sim.cuadrosT : sim.cuadrosD;
    const c = (fr, i, j) => src[fr * sim.N + j * sim.Nr + i];
    const bil = (fr) => (c(fr, i0, j0) * (1 - u) + c(fr, i1, j0) * u) * (1 - v) + (c(fr, i0, j1) * (1 - u) + c(fr, i1, j1) * u) * v;
    return bil(a) * (1 - w) + bil(b) * w;
  };
  let tip = null;
  if (pase) {
    if (pase.tipo === 'rollo') {
      const k = rollos.findIndex((r) => r.id === pase.id), r = rollos[k], s = r && sims[r.id], rv = r && campoVivo && campoVivo[r.id];
      const t = tAnim.current, gem = !!rv && cubre(rv, t), pr = !gem && rv && proyVivo && proyVivo[r.id], usaPr = !!pr && t > rv.tFin && t >= pr.t0 - 1e-6;
      const x = gem ? valorVivo(rv, t, pase.rn, pase.zn, vista.modo) : usaPr ? valorEn(pr, pase.rn, pase.zn) : s ? valorEn(s, pase.rn, pase.zn) : null;
      if (r) tip = { titulo: `Posición ${k + 1} · ${nombreRollo(r)}`, valor: x === null ? null : vista.modo === 'T' ? `${n(x)} °C` : `${n(x, 2)} h-eq`,
        nota: vivo ? `${gem ? 'Gemelo con la T medida' : usaPr ? 'Proyección desde el gemelo' : 'Modelo con la receta'} · clic para enfocar` : 'Clic para editar' };
    } else {
      const [titulo, nota] = DESC_PARTE[pase.tipo === 'campana' ? pase.cual : pase.tipo];
      tip = { titulo, nota };
    }
  }

  const paradas = vista.modo === 'T' ? paradasCSS(PARADAS_T, 16) : PARADAS_D;
  const marcas = [[0.01, '0.01'], [0.1, '0.1'], [1, '1'], [10, '10 h-eq']];   // dosis (escala fija); la temperatura usa MarcasInstante
  const t = tAnim.current, finSat = proceso.tR + proceso.tS;
  const gases = [['gas', 'Atmósfera protectora', vista.gas]];
  if (vista.campanas && t > 0 && t < proceso.tR + 0.01) gases.push(['comb', 'Combustión', vista.gas]);
  if (vista.campanas && t > proceso.tR && t < finSat) gases.push(['comb', 'Quemadores en mantenimiento', vista.gas]);
  if (vista.campanas && t >= finSat && t < proceso.tEnd) gases.push(proceso.cambiaCampana === false ? ['comb', 'Quemadores apagados (misma campana)', vista.gas] : ['aire', 'Aire de enfriamiento', vista.gas]);
  const herramientas = [
    ['campanas', 'Campanas', Icono.campana], ['gas', 'Gases', Icono.gas], ['corte', 'Corte', Icono.corte], ['giro', 'Girar solo', Icono.girar],
  ];
  return (
    <section className="visor" aria-label="Horno de campana en 3D">
      <canvas ref={lienzo} className="lienzo" role="img" aria-label={`Horno ${H.nombre} con ${rollos.length} rollos. Arrastra para girar.`} />
      <div className="vineta" />
      <div ref={capa} className="capa-3d" />
      <div className={`haz ${ocupado ? 'si' : ''}`} />
      {sinGL && <div className="sin-gl">Este navegador no tiene WebGL2. Prueba con Chrome, Edge, Firefox o Safari recientes.</div>}

      <div className="v-sup">
        <div>
          <div className="tabs" role="tablist" aria-label="Campo que se muestra">
            <button role="tab" aria-selected={vista.modo === 'T'} onClick={() => setVista((v) => ({ ...v, modo: 'T' }))}>Temperatura</button>
            <button role="tab" aria-selected={vista.modo === 'D'} onClick={() => setVista((v) => ({ ...v, modo: 'D' }))}>Dosis</button>
          </div>
          <div className="escala">
            <div className="grad" style={{ background: `linear-gradient(90deg, ${paradas.join(',')})` }} />
            {vista.modo === 'T' ? <MarcasInstante escenaRef={escenaRef} />
              : <div className="marcas">{marcas.map(([v, txt, c]) => <span key={txt} className={c} style={{ left: `${100 * posicion(vista.modo, Math.log10(v))}%` }}>{txt}</span>)}</div>}
          </div>
          {vivo && vivo.campo && <AvisoCampo {...vivo.campo} />}
        </div>
        <div className="herramientas" role="toolbar" aria-label="Vista">
          {herramientas.map(([k, txt, Ic]) => (
            <button key={k} className="icono" aria-pressed={!!vista[k]} title={txt} aria-label={txt} onClick={() => setVista((v) => ({ ...v, [k]: !v[k] }))}><Ic /></button>
          ))}
          <button className="icono" title="Reiniciar vista" aria-label="Reiniciar vista" onClick={() => escenaRef.current && escenaRef.current.reiniciarVista()}><Icono.centrar /></button>
        </div>
      </div>

      {vista.gas && t > 0 && t < proceso.tEnd && (
        <div className="leyenda-gas">{gases.map(([c, txt]) => <span key={txt}><i className={c} />{txt}</span>)}</div>
      )}
      {!rollos.length && <div className="aviso-vacio">{vivo ? 'Esta base no tiene carga registrada' : 'Arrastra rollos del patio a la carga'}</div>}
      {tip && (
        <div className="tip-3d" style={{ transform: `translate(${Math.min(pase.x + 14, (lienzo.current ? lienzo.current.clientWidth : 9999) - 250)}px, ${pase.y + 14}px)` }}>
          <b>{tip.titulo}</b>{tip.valor && <span className="v">{tip.valor}</span>}<span>{tip.nota}</span>
        </div>
      )}
      {e && !e.estado.cerrado && reproduciendo && <div className="estado-campanas"><Spinner />Bajando campanas</div>}

      <div className="reproductor">
        <button className="icono" onClick={alternar} aria-label={reproduciendo ? 'Pausar' : 'Reproducir el recocido'}>{reproduciendo ? <Icono.pausa /> : <Icono.play />}</button>
        <button className="icono" onClick={() => buscar(0)} aria-label="Volver al inicio"><Icono.inicio /></button>
        <div className="lectura-t"><b ref={lecturaT}>0.0</b><small>h</small><span ref={lecturaF} /></div>
        <div className="pista">
          <div className="fases">{FASES(proceso).map(([f, a, b]) => <i key={f} className={f === 'Saturación' ? 'sat' : f === 'Enfriamiento' ? 'enf' : ''} style={{ width: `${((b - a) / proceso.tEnd) * 100}%` }} title={f} />)}</div>
          {vivo && <div className="proyeccion" style={{ left: `${Math.min(100, (vivo.tAhora / proceso.tEnd) * 100)}%` }} title={proyVivo ? 'Proyección: el motor sigue con la receta desde el estado del gemelo en «ahora»' : 'Proyección del modelo con la receta de la base'} />}
          <div className="avance" ref={avance} />
          {vivo && <div className="marca-ahora" style={{ left: `${Math.min(100, (vivo.tAhora / proceso.tEnd) * 100)}%` }}><span>ahora</span><i /></div>}
          <input ref={rango} type="range" min={0} max={proceso.tEnd} step={0.05} defaultValue={0} onChange={(ev) => buscar(+ev.target.value)} aria-label="Tiempo del ciclo" />
        </div>
        {vivo && <button className="icono ahora" aria-pressed={vivo.seguir} onClick={vivo.irAhora} aria-label="Seguir el instante actual de la planta" title="Ir al instante actual y seguir lo medido">Ahora</button>}
        <button className="icono vel" onClick={() => setVel(vel === 1 ? 2 : vel === 2 ? 4 : 1)} aria-label="Velocidad de reproducción">{vel}×</button>
      </div>
    </section>
  );
}
