// Simulador de recocido en campana: vista del horno (3D) y dashboard del modelo de riesgo.
import { COSTOS, cargarTablaModelo, evaluar, optimizarCarga, rolloCritico, decision } from './model.js';
import { gas, T_ENFRIAMIENTO } from './engine.js';
import { calcular, CANDIDATOS } from './worker.js';
import { HORNOS, PATIO, MAX_ROLLOS, pila, paraMotor } from './furnace.js';
import { PanelHorno, PanelReceta, Pila, PanelRollo, Visor } from './horno.jsx';
import { Tablero, lineasTermo } from './tablero.jsx';
import { Lateral, SECCIONES } from './lateral.jsx';
import { PlantaEnVivo } from './planta.jsx';
import { DatosConexion } from './datos.jsx';
import { cargarConfig, guardarConfig, configActual } from './datos/config.js';
import { SECTORES } from './model.js';

// Modelo de propiedades: demo por defecto; con ?tabla=<url del JSON> se usa la tabla de consulta del BART (docs/02)
try { const u = new URLSearchParams(location.search).get('tabla'); if (u) cargarTablaModelo(u).catch((e) => console.warn(e.message)); } catch { /* sin URL */ }
import { n, hrs, Spinner, Icono, useMedia } from './ui.jsx';

const { useState, useEffect, useRef, useMemo } = React;
const Q = 250;
let contador = 0;
const nuevoId = () => `r${++contador}`;
const CARGA_INICIAL = ['cs08', 'if07', 'cs10', 'cs15'].map((m) => ({ ...PATIO.find((p) => p.modelo === m), id: nuevoId() }));

// Motor en un Web Worker; si el navegador no lo permite, corre en el hilo principal
function useMotor(rollos, horno, receta) {
  const params = paraMotor(rollos, horno, receta, Q), clave = JSON.stringify(params);
  const [sims, setSims] = useState({}), [completo, setCompleto] = useState(null), [ocupado, setOcupado] = useState(true), [progreso, setProgreso] = useState(0);
  const w = useRef(null), id = useRef(0), pedido = useRef(null), primera = useRef(true);
  const recibir = (m) => {
    if (m.id !== id.current) return;
    const p = pedido.current;
    if (m.tipo === 'progreso') setProgreso(m.hecho / m.total);
    if (m.tipo === 'sims') { p.sims = m.sims; setSims(Object.fromEntries(p.ids.map((i, k) => [i, m.sims[k]]))); }
    if (m.tipo === 'barridos') { setCompleto({ ...p, barridos: m.barridos, candidatos: m.candidatos }); setOcupado(false); }
  };
  useEffect(() => {
    try {
      w.current = new Worker(URL.createObjectURL(new Blob([document.getElementById('motor').textContent], { type: 'text/javascript' })));
      w.current.onmessage = (e) => recibir(e.data);
    } catch { w.current = null; }
    return () => w.current && w.current.terminate();
  }, []);
  useEffect(() => {
    const lanzar = () => {
      const miId = ++id.current;
      pedido.current = { id: miId, ids: rollos.map((r) => r.id), rollos: rollos.map((r) => ({ ...r })), horno, receta: { ...receta }, params };
      if (!rollos.length) { setCompleto(null); setOcupado(false); return; }
      setOcupado(true);
      if (w.current) w.current.postMessage({ id: miId, rollos: params });
      else setTimeout(() => calcular(params, (m) => recibir({ id: miId, ...m })), 20);
    };
    if (primera.current) { primera.current = false; lanzar(); return; }
    const t = setTimeout(lanzar, 120);
    return () => clearTimeout(t);
  }, [clave]);
  return { sims, completo, ocupado, progreso };
}

function App() {
  const [horno, setHorno] = useState('h2');
  const [receta, setReceta] = useState({ Tsat: 680, tSat: 14 });
  const [rollos, setRollos] = useState(CARGA_INICIAL);
  const [seleccion, setSeleccion] = useState(null);
  const [costos, setCostos] = useState(() => ({ ...cargarConfig().costos }));
  const [seccion, setSeccion] = useState('horno');
  const [sub, setSub] = useState('optimizacion');
  const [panelAbierto, setPanelAbierto] = useState(typeof window !== 'undefined' && window.matchMedia('(max-width: 860px)').matches ? null : 'carga');
  const [colapsadaPref, setColapsadaPref] = useState(() => { try { return localStorage.getItem('recocido.menu') === 'colapsado'; } catch { return false; } });
  const movil = useMedia('(max-width: 860px)'), colapsada = colapsadaPref && !movil;
  const alternarMenu = () => setColapsadaPref((c) => { try { localStorage.setItem('recocido.menu', c ? 'expandido' : 'colapsado'); } catch {} return !c; });
  const [vista, setVista] = useState({ modo: 'T', campanas: true, gas: true, corte: true, giro: false });
  const [aviso, setAviso] = useState(null);
  const escenaRef = useRef(null);
  const avisar = (txt) => { setAviso(txt); clearTimeout(avisar.t); avisar.t = setTimeout(() => setAviso(null), 2600); };
  useEffect(() => { Object.assign(COSTOS, costos); guardarConfig(configActual()); }, [costos]);   // costos y especificaciones persisten en localStorage
  const { sims, completo, ocupado, progreso } = useMotor(rollos, horno, receta);
  const H = HORNOS[horno];

  // Modelo de riesgo sobre la carga calculada (familia, reducción y destino se toman de la carga actual)
  const res = useMemo(() => {
    if (!completo || !rollos.length) return null;
    const rs = completo.ids.map((id, k) => { const a = rollos.find((r) => r.id === id); return a ? { ...completo.rollos[k], familia: a.familia, reduccion: a.reduccion, sector: a.sector } : completo.rollos[k]; });
    const r = optimizarCarga(rs, completo.candidatos, completo.barridos, costos);
    const iRec = Math.max(0, completo.candidatos.findIndex((t) => t >= receta.tSat - 1e-6));
    const evs = rs.map((ro, k) => evaluar(ro, completo.barridos[k][iRec], ro.sector, { curvas: true }));
    return { ...r, evs, critico: rolloCritico(evs), rollos: rs, ids: completo.ids, sims: completo.sims, iRec, hCaras: completo.params.map((p) => p.hCaras), gas: HORNOS[completo.horno].gas };
  }, [completo, rollos, costos, receta.tSat]);
  const criticoId = res ? res.ids[res.critico] : null;
  const niveles = res ? Object.fromEntries(res.ids.map((id, k) => [id, decision(res.evs[k], res.rollos[k].sector, costos).nivel])) : null;

  // Reproducción del ciclo: primero bajan las campanas, luego corre el tiempo del proceso
  const proceso = useMemo(() => {
    const p = { Tsat: receta.Tsat, tSat: receta.tSat, tRampa: H.tRampa, tauEnf: H.tauEnf };
    return { tR: H.tRampa, tS: receta.tSat, tEnd: H.tRampa + receta.tSat + T_ENFRIAMIENTO, Tsat: receta.Tsat, gasT: (t) => gas(t, p), abierto: () => (!repR.current && tAnim.current <= 0.001) || tAnim.current >= p.tRampa + p.tSat + T_ENFRIAMIENTO - 0.01 };
  }, [horno, receta.Tsat, receta.tSat]);
  const tAnim = useRef(0), repR = useRef(false), meta = useRef(Infinity), procR = useRef(proceso), velR = useRef(1);
  const [rep, setRepEstado] = useState(false), [vel, setVel] = useState(1), [tVista, setTVista] = useState(0);
  const setRep = (v) => { repR.current = v; setRepEstado(v); };
  procR.current = proceso; velR.current = vel;
  useEffect(() => {
    let raf, ult = performance.now(), ultUI = 0;
    const lazo = (ahora) => {
      const dt = Math.min(0.1, (ahora - ult) / 1000); ult = ahora;
      const e = escenaRef.current, p = procR.current;
      if (repR.current && (!e || e.estado.cerrado !== false)) {
        const fin = Math.min(meta.current, p.tEnd);
        tAnim.current = Math.min(fin, tAnim.current + dt * 1.5 * velR.current);
        if (tAnim.current >= fin - 1e-6) setRep(false);
      }
      if (ahora - ultUI > 120) { ultUI = ahora; setTVista((v) => (Math.abs(v - tAnim.current) > 1e-3 ? tAnim.current : v)); }
      raf = requestAnimationFrame(lazo);
    };
    raf = requestAnimationFrame(lazo);
    return () => cancelAnimationFrame(raf);
  }, []);
  const buscar = (v) => { tAnim.current = Math.max(0, Math.min(proceso.tEnd, v)); meta.current = Infinity; setRep(false); setTVista(tAnim.current); };
  const alternar = () => {
    if (repR.current) return setRep(false);
    if (tAnim.current >= proceso.tEnd - 0.05) tAnim.current = 0;
    meta.current = Infinity; setRep(true);
  };
  useEffect(() => { if (tAnim.current > proceso.tEnd) buscar(proceso.tEnd); }, [proceso.tEnd]);
  // Al cambiar la carga, el horno se abre (t = 0) para ver los rollos
  const composicion = rollos.map((r) => r.id).join();
  const primeraCarga = useRef(true);
  useEffect(() => { if (primeraCarga.current) { primeraCarga.current = false; return; } buscar(0); }, [composicion]);
  // Primera vez: anima hasta el final de la saturación
  const animado = useRef(false);
  useEffect(() => {
    if (animado.current || !completo) return;
    animado.current = true;
    setTimeout(() => { tAnim.current = 0; meta.current = proceso.tR + proceso.tS; setRep(true); }, 700);
  }, [completo]);

  const cambiarHorno = (k) => {
    const lim = HORNOS[k].alturaMax;
    let l = [...rollos];
    while (l.length && pila(l).altura > lim + 1e-6) l.pop();
    if (l.length < rollos.length) { setRollos(l); avisar(`Se retiró ${rollos.length - l.length === 1 ? 'el rollo de arriba' : 'rollos de arriba'}: la carga no cabe en ${n(lim, 1)} m`); }
    setHorno(k);
  };
  // Planta en vivo → simulador: la carga y la receta reales de una base pasan a la vista Horno 3D
  const abrirEnSimulador = (b) => {
    const k = HORNOS[b.horno] ? b.horno : 'h2';
    const nuevos = (b.carga || []).slice(0, MAX_ROLLOS).map((c) => {
      const tipo = PATIO.find((p) => p.familia === c.familia && p.espesor === c.espesor && p.ancho === c.ancho) || {};
      return { modelo: tipo.modelo || 'planta', diamInt: tipo.diamInt || 508, familia: c.familia, espesor: c.espesor, ancho: c.ancho, peso: c.peso, reduccion: c.reduccion,
        sector: SECTORES[c.destino] ? c.destino : 'general', rollo: c.rollo, id: nuevoId() };
    });
    let l = nuevos;
    while (l.length > 1 && pila(l).altura > HORNOS[k].alturaMax + 1e-6) l = l.slice(0, -1);
    setHorno(k); setReceta({ Tsat: b.receta.Tsat, tSat: b.receta.tSat }); setRollos(l); setSeleccion(null);
    setSeccion('horno'); setPanelAbierto('carga');
    avisar(`${b.base}: ${l.length} rollos · ${n(b.receta.Tsat)} °C · ${hrs(b.receta.tSat)} h en el simulador`);
  };
  // Datos y conexión → simulador: rollos importados de Excel/CSV; entran los que caben en el horno actual
  const importarRollos = (lista) => {
    let l = lista.slice(0, MAX_ROLLOS).map((c) => ({ modelo: 'importado', diamInt: 508, ...c, id: nuevoId() }));
    while (l.length > 1 && pila(l).altura > H.alturaMax + 1e-6) l = l.slice(0, -1);
    setRollos(l); setSeleccion(null); setSeccion('horno'); setPanelAbierto('carga');
    avisar(`${l.length} de ${lista.length} rollos importados al simulador${l.length < lista.length ? ' (los demás no caben en el horno)' : ''}`);
  };
  const aplicar = () => { if (!res) return; setReceta((r) => ({ ...r, tSat: res.opt.t })); avisar(`Receta actualizada: ${res.opt.t} h de saturación`); };
  const exportar = () => {
    if (!res) return;
    const cab = ['t_saturacion_h', 'costo_horno', 'costo_pruebas_reclamos', 'costo_total', ...res.rollos.flatMap((r, i) => [`p_media_pos${i + 1}`, `p90_pos${i + 1}`])];
    const lineas = [`# Recocido · ${H.nombre} · ${receta.Tsat} °C · t* = ${res.opt.t} h (80 %: ${res.tP10}–${res.tP90} h)`, cab.join(','),
      ...res.filas.map((f) => [f.t, f.horno.toFixed(2), f.calidad.toFixed(2), f.total.toFixed(2), ...f.evs.flatMap((e) => [e.p.toFixed(5), e.p90.toFixed(5)])].join(',')), ...lineasTermo(res, receta)];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lineas.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `recocido_${horno}_${receta.Tsat}C.csv`; a.click();
  };

  // Atajos: espacio reproduce, flechas mueven el tiempo
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select')) return;
      if (e.key === ' ') { if (e.target.closest && e.target.closest('button, [role=button]')) return; e.preventDefault(); alternarR.current(); }
      else if (e.key === 'ArrowRight') buscarR.current(tAnim.current + 0.5);
      else if (e.key === 'ArrowLeft') buscarR.current(tAnim.current - 0.5);
      else if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) setSeccion(SECCIONES[+e.key - 1].id);
      else if (e.key === '[') alternarMenuR.current();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);
  const alternarR = useRef(alternar), buscarR = useRef(buscar);
  const alternarMenuR = useRef(alternarMenu);
  alternarR.current = alternar; buscarR.current = buscar; alternarMenuR.current = alternarMenu;

  // Elegir un rollo (en el 3D o en la pila) abre su panel; si se deselecciona, vuelve el panel de la carga
  useEffect(() => {
    if (seleccion) { setPanelAbierto('rollo'); if (colapsadaPref && !movil) alternarMenu(); }
    else setPanelAbierto((p) => (p === 'rollo' ? 'carga' : p));
  }, [seleccion]);
  const abrirPanel = (id) => { if (colapsada) alternarMenu(); setPanelAbierto(id); };

  const kSel = rollos.findIndex((r) => r.id === seleccion);
  const altura = pila(rollos).altura;
  const paneles = seccion === 'horno' ? [
    { id: 'horno', nombre: 'Horno', Ic: Icono.horno, resumen: H.nombre.split(' · ')[0], contenido: <PanelHorno horno={horno} cambiarHorno={cambiarHorno} /> },
    { id: 'receta', nombre: 'Receta', Ic: Icono.receta, resumen: `${n(receta.Tsat)} °C · ${hrs(receta.tSat)} h`, contenido: <PanelReceta receta={receta} setReceta={setReceta} tOpt={res ? res.opt.t : null} /> },
    { id: 'carga', nombre: 'Carga', Ic: Icono.pila, resumen: `${rollos.length}/${MAX_ROLLOS} · ${n(altura, 1)} m`,
      contenido: <Pila horno={horno} rollos={rollos} setRollos={setRollos} seleccion={seleccion} setSeleccion={setSeleccion} critico={criticoId} niveles={niveles} avisar={avisar} nuevoId={nuevoId} /> },
    { id: 'rollo', nombre: 'Rollo', Ic: Icono.rollo, deshabilitado: kSel < 0, resumen: kSel >= 0 ? `Pos. ${kSel + 1} · ${rollos[kSel].familia} ${rollos[kSel].espesor.toFixed(2)}` : 'elige uno en la pila o el 3D',
      contenido: kSel >= 0 && (
        <PanelRollo r={rollos[kSel]} k={kSel} alturaLibre={H.alturaMax - altura}
          set={(cambio) => setRollos((l) => l.map((r) => (r.id === seleccion ? { ...r, ...cambio } : r)))}
          quitar={() => { setRollos((l) => l.filter((r) => r.id !== seleccion)); setSeleccion(null); }} />
      ) },
  ] : null;
  const listo = !!completo || !rollos.length;
  // Pantalla de arranque de index.html: registra pasos y la retira cuando termina la simulación inicial
  useEffect(() => { window.arranque?.paso(`Interfaz montada: simulando ${rollos.length} rollos y ${CANDIDATOS.length} tiempos de saturación`); }, []);
  useEffect(() => { if (listo) { window.arranque?.paso('Simulación lista'); window.arranque?.listo(); } }, [listo]);
  return (
    <>
      {!listo && (
        <div className="carga" role="status">
          <div className="carga-caja">
            <div className="carga-titulo"><b>Recocido en campana</b></div>
            <div className="barra-carga"><i style={{ width: `${Math.max(8, progreso * 100)}%` }} /></div>
            <p className="tenue"><Spinner /> Simulando {rollos.length} rollos y {CANDIDATOS.length} tiempos de saturación</p>
          </div>
        </div>
      )}
      <div className={`app ${colapsada ? 'menu-colapsado' : ''}`}>
        <Lateral colapsada={colapsada} alternar={alternarMenu} seccion={seccion} setSeccion={setSeccion} sub={sub} setSub={setSub}
          paneles={paneles} abierto={panelAbierto} abrir={abrirPanel} />
        {seccion === 'horno' && (
          <main className="vista-horno">
            <Visor escenaRef={escenaRef} rollos={rollos} sims={sims} horno={horno} receta={receta} vista={vista} setVista={setVista} seleccion={seleccion} setSeleccion={setSeleccion}
              critico={criticoId} proceso={proceso} tAnim={tAnim} reproduciendo={rep} alternar={alternar} buscar={buscar} vel={vel} setVel={setVel} ocupado={ocupado} />
          </main>
        )}
        {seccion === 'dashboard' && (
          <main className="vista-tablero"><Tablero res={res} receta={receta} costos={costos} setCostos={setCostos} aplicar={aplicar} exportar={exportar} tVista={tVista} ocupado={ocupado} sub={sub} setSub={setSub} /></main>
        )}
        {seccion === 'planta' && (
          <main className="vista-planta"><PlantaEnVivo abrirEnSimulador={abrirEnSimulador} avisar={avisar} movil={movil} /></main>
        )}
        {seccion === 'datos' && (
          <main className="vista-datos"><DatosConexion costos={costos} setCostos={setCostos} importarRollos={importarRollos} avisar={avisar} /></main>
        )}
        <div className={aviso ? 'toast' : 'sr-only'} role="status" aria-live="polite" aria-atomic="true">{aviso}</div>
      </div>
    </>
  );
}

ReactDOM.createRoot(document.getElementById('raiz')).render(<App />);
