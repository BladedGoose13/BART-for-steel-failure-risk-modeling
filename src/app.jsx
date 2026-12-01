// Simulador de recocido en campana: vista del horno (3D) y dashboard del modelo de riesgo.
import { COSTOS, cargarTablaModelo, configurarModelo, evaluar, optimizarCarga, rolloCritico, decision } from './model.js';
import { gas, T_ENFRIAMIENTO } from './engine.js';
import { calcular, CANDIDATOS } from './worker.js';
import { HORNOS, HORNO_INICIAL, PATIO, MAX_ROLLOS, DIAM_INT_MM, pila, paraMotor, nombreRollo } from './furnace.js';
import { paraFisica, gasDe, tCalDeCarga } from './fisica/simulacion.js';
import { T_ENF_H, POTENCIA_W } from './fisica/constantes.js';
import { PanelHorno, PanelReceta, Pila, PanelRollo, Visor } from './horno.jsx';
import { Tablero, lineasTermo } from './tablero.jsx';
import { VistaModelo } from './modelo.jsx';
import { Lateral, Pestanas, panelDe } from './lateral.jsx';
import { useNavegacion, VISTAS } from './navegacion.js';
import { PlantaEnVivo } from './planta.jsx';
import { fuenteActual, verBase } from './datos/conexion.js';
import { vivoPorRollo, estadoInicialDe, paramsProyeccion } from './campovivo.js';
import { useBaseVivo, idRolloVivo, posicionDeId, criticoDe } from './vivo.js';
import { CabVivo, ListaVivo, RecetaVivo, RolloVivo } from './vivopaneles.jsx';
import { DatosConexion } from './datos.jsx';
import { cargarConfig, guardarConfig, configActual } from './datos/config.js';
import { SECTORES } from './model.js';

// Modelo de propiedades: demo por defecto; con ?tabla=<url del JSON> se usa la tabla de consulta del BART (docs/02)
try { const u = new URLSearchParams(location.search).get('tabla'); if (u) cargarTablaModelo(u).catch((e) => console.warn(e.message)); } catch { /* sin URL */ }
// Tabla del BART real incrustada por el build local (datos/modelo_tabla.json); el dominio de dosis sale de la tabla
try { const el = document.getElementById('tabla-modelo'); if (el) configurarModelo({ tipo: 'tabla', tabla: JSON.parse(el.textContent) }); } catch (e) { console.warn('Tabla del modelo inválida:', e.message); }
import { n, hrs, Spinner, useMedia } from './ui.jsx';

const { useState, useEffect, useRef, useMemo } = React;
const Q = 250;
let contador = 0;
const nuevoId = () => `r${++contador}`;
const RECETA_NULA = { Tsat: 680, tSat: 14 };   // relleno cuando una base en vivo aún no trae receta (no se muestra)
const CARGA_INICIAL = ['cs08', 'if07', 'cs10', 'cs15'].map((m) => ({ ...PATIO.find((p) => p.modelo === m), id: nuevoId() }));

// Motor en un Web Worker; si el navegador no lo permite, corre en el hilo principal
// soloSims: sin el barrido de tiempos (el modo en vivo solo proyecta el ciclo, no optimiza)
// inicio: { lista: [estado inicial | null por rollo], factorH, clave, grupo } para proyectar desde el estado del gemelo
// (src/campovivo.js, estadoInicialDe); el h de las caras se escala con el factor del ventilador del último cuadro.
// `de` dice de qué grupo (base|ciclo) son las simulaciones que devuelve.
// fisica: 'paulina' (simulador, src/fisica/) o 'v03' (En vivo: el gemelo de la demo/gateway todavía es v0.3, N9).
function useMotor(rollos, horno, receta, { soloSims = false, inicio = null, fisica = 'v03' } = {}) {
  const params = inicio ? paramsProyeccion(paraMotor(rollos, horno, receta, Q), inicio.factorH)
    : fisica === 'paulina' ? paraFisica(rollos, HORNOS[horno] || HORNOS[HORNO_INICIAL], receta) : paraMotor(rollos, horno, receta, Q);
  const clave = JSON.stringify(params) + (inicio ? `|${inicio.clave}` : '');
  const [sims, setSims] = useState({}), [completo, setCompleto] = useState(null), [ocupado, setOcupado] = useState(true), [progreso, setProgreso] = useState(0), [de, setDe] = useState(null);
  const w = useRef(null), id = useRef(0), pedido = useRef(null), primera = useRef(true);
  const recibir = (m) => {
    if (m.id !== id.current) return;
    const p = pedido.current;
    if (m.tipo === 'progreso') setProgreso(m.hecho / m.total);
    if (m.tipo === 'sims') { p.sims = m.sims; setSims(Object.fromEntries(p.ids.map((i, k) => [i, m.sims[k]]))); setDe(p.grupo); if (soloSims) setOcupado(false); }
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
      pedido.current = { id: miId, ids: rollos.map((r) => r.id), rollos: rollos.map((r) => ({ ...r })), horno, receta: { ...receta }, params, grupo: inicio ? inicio.grupo : null };
      if (!rollos.length) { setCompleto(null); setOcupado(false); setDe(null); return; }
      setOcupado(true);
      const iniciales = inicio ? inicio.lista : null;
      if (w.current) w.current.postMessage({ id: miId, rollos: params, soloSims, iniciales });
      else setTimeout(() => calcular(params, (m) => recibir({ id: miId, ...m }), { soloSims, iniciales }), 20);
    };
    if (primera.current) { primera.current = false; lanzar(); return; }
    const t = setTimeout(lanzar, 120);
    return () => clearTimeout(t);
  }, [clave]);
  return { sims, completo, ocupado, progreso, de };
}

function App() {
  const [horno, setHorno] = useState(HORNO_INICIAL);
  const [receta, setReceta] = useState({ Tsat: 670, tSat: 8 });   // cerca de la práctica actual de Paulina (671.7 °C · 8 h)
  const [rollos, setRollos] = useState(CARGA_INICIAL);
  const [seleccion, setSeleccion] = useState(null);
  const [costos, setCostos] = useState(() => ({ ...cargarConfig().costos }));
  const { nav, ir } = useNavegacion();   // proceso / vista / pestaña, guardados en el hash (src/navegacion.js)
  const [colapsadaPref, setColapsadaPref] = useState(() => { try { return localStorage.getItem('recocido.menu') === 'colapsado'; } catch { return false; } });
  const movil = useMedia('(max-width: 860px)'), colapsada = colapsadaPref && !movil;
  const alternarMenu = () => setColapsadaPref((c) => { try { localStorage.setItem('recocido.menu', c ? 'expandido' : 'colapsado'); } catch {} return !c; });
  const [vista, setVista] = useState({ modo: 'T', campanas: true, gas: true, corte: true, giro: false });
  const [aviso, setAviso] = useState(null);
  const escenaRef = useRef(null);
  const avisar = (txt) => { setAviso(txt); clearTimeout(avisar.t); avisar.t = setTimeout(() => setAviso(null), 2600); };
  useEffect(() => { Object.assign(COSTOS, costos); guardarConfig(configActual()); }, [costos]);   // costos y especificaciones persisten en localStorage
  const { sims, completo, ocupado, progreso } = useMotor(rollos, horno, receta, { fisica: 'paulina' });
  const H = HORNOS[horno];

  // Modo en vivo del Horno 3D: la carga, la receta y el tiempo de una base salen del store en vivo; el simulador
  // (rollos, receta, horno, selección) no se toca. Su propio motor proyecta el ciclo completo con la receta de la base.
  const [vivo, setVivo] = useState(null);           // { base, sel } con sel = id del rollo elegido (v<posición>) o null
  const [focoVivo, setFocoVivo] = useState(null);   // { base, posicion }: qué base/rollo marcar al volver a En vivo
  const bv = useBaseVivo(vivo ? vivo.base : null);
  const motorVivo = useMotor(bv ? bv.rollos : [], bv ? bv.horno : HORNO_INICIAL, bv && bv.receta ? bv.receta : RECETA_NULA, { soloSims: true });
  const enVivo = !!(vivo && bv);
  const criticoVivo = enVivo && criticoDe(bv.f) != null ? idRolloVivo(criticoDe(bv.f)) : null;
  // Sin rollo pedido (clic en la base) se elige el crítico en cuanto el gemelo lo estima; elegir o quitar uno a mano lo fija
  const selVivo = !enVivo ? null : bv.rollos.some((r) => r.id === vivo.sel) ? vivo.sel : vivo.auto ? criticoVivo : null;
  const selActiva = enVivo ? selVivo : seleccion;
  const setSelActiva = (id) => (enVivo ? setVivo((v) => v && { ...v, sel: id, auto: false }) : setSeleccion(id));
  const ejemploVivo = enVivo && fuenteActual()?.nombre === 'demo';
  // La app avisa a la fuente qué base observa: el gateway le manda el campo del gemelo solo de esa base (y deja de
  // mandarlo al salir del modo en vivo). La demo y la repetición no lo mandan: el 3D sigue con el modelo planeado.
  const baseVista = vivo ? vivo.base : null;
  useEffect(() => { verBase(baseVista); }, [baseVista]);
  const campoVivo = useMemo(() => (enVivo ? vivoPorRollo(bv.campo, bv.rollos) : null), [enVivo && bv.campo, enVivo && bv.rollos.map((r) => `${r.id}:${r.posicion}`).join()]);
  // Proyección después de «ahora»: el motor (en el worker) arranca del último cuadro del gemelo, interpolado a su rejilla, y
  // sigue con la receta planeada (y el h del ventilador de ese cuadro). Sin campo del gemelo no hay proyección propia: el 3D
  // sigue con el modelo desde t = 0, como antes.
  const inicioProy = useMemo(() => {
    if (!campoVivo || !bv.campo) return null;
    const lista = bv.rollos.map((r) => estadoInicialDe(campoVivo[r.id]));
    const ref = lista.find(Boolean);
    if (!ref) return null;
    const factorH = Number.isFinite(bv.campo.factor_h) ? bv.campo.factor_h : 1, grupo = `${vivo.base}|${bv.campo.ciclo ?? ''}`;
    return { lista, factorH, grupo, clave: `${grupo}|${ref.t}|${factorH}|${lista.map((x) => (x ? 1 : 0)).join('')}` };
  }, [campoVivo]);
  const motorProy = useMotor(inicioProy ? bv.rollos : [], bv ? bv.horno : HORNO_INICIAL, bv && bv.receta ? bv.receta : RECETA_NULA, { soloSims: true, inicio: inicioProy });
  const proyVivo = inicioProy && motorProy.de === inicioProy.grupo ? motorProy.sims : null;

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
  const crearProceso = (Hk, rc) => {
    const p = { Tsat: rc.Tsat, tSat: rc.tSat, tRampa: Hk.tRampa, tauEnf: Hk.tauEnf };
    return { tR: Hk.tRampa, tS: rc.tSat, tEnd: Hk.tRampa + rc.tSat + T_ENFRIAMIENTO, Tsat: rc.Tsat, gasT: (t) => gas(t, p), cambiaCampana: Hk.cambiaCampanaEnfriamiento !== false, abierto: () => (!repR.current && tAnim.current <= 0.001) || tAnim.current >= p.tRampa + p.tSat + T_ENFRIAMIENTO - 0.01 };
  };
  // Simulador: la curva del gas de Paulina (curva_gas), con t_cal por balance de energía de la carga y 8 h de enfriamiento
  const masaCarga = rollos.reduce((s, r) => s + r.peso, 0);
  const proceso = useMemo(() => {
    const p = { Tsat: receta.Tsat, tSat: receta.tSat, tRampa: tCalDeCarga(rollos, receta.Tsat, H.potencia ?? POTENCIA_W), tauEnf: H.tauEnfFisica, tEnf: T_ENF_H };
    const tEnd = p.tRampa + p.tSat + T_ENF_H;
    return { tR: p.tRampa, tS: p.tSat, tEnd, Tsat: p.Tsat, gasT: (t) => gasDe(t, p), cambiaCampana: H.cambiaCampanaEnfriamiento !== false, abierto: () => (!repR.current && tAnim.current <= 0.001) || tAnim.current >= tEnd - 0.01 };
  }, [horno, receta.Tsat, receta.tSat, masaCarga]);
  const recetaVivo = bv && bv.receta ? bv.receta : RECETA_NULA;
  const procesoVivo = useMemo(() => (bv ? crearProceso(HORNOS[bv.horno], recetaVivo) : null), [bv && bv.horno, recetaVivo.Tsat, recetaVivo.tSat]);
  const procActivo = enVivo && procesoVivo ? procesoVivo : proceso;
  const tAnim = useRef(0), repR = useRef(false), meta = useRef(Infinity), procR = useRef(procActivo), velR = useRef(1);
  const vivoR = useRef(null), seguirR = useRef(false), guardadoSim = useRef(null);   // en vivo: base, «seguir lo medido» y el instante del simulador al entrar
  const [seguir, setSeguirEstado] = useState(false);
  const [rep, setRepEstado] = useState(false), [vel, setVel] = useState(1), [tVista, setTVista] = useState(0);
  const setRep = (v) => { repR.current = v; setRepEstado(v); };
  procR.current = procActivo; velR.current = vel; vivoR.current = enVivo ? bv : null;
  useEffect(() => {
    let raf, ult = performance.now(), ultUI = 0;
    const lazo = (ahora) => {
      const dt = Math.min(0.1, (ahora - ult) / 1000); ult = ahora;
      const e = escenaRef.current, p = procR.current, vv = vivoR.current;
      if (vv && seguirR.current && !repR.current) tAnim.current = Math.min(p.tEnd, vv.tProc);   // sigue el instante medido de la planta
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
  const soltarSeguir = () => { if (seguirR.current) { seguirR.current = false; setSeguirEstado(false); } };
  const irAhora = () => { seguirR.current = true; setSeguirEstado(true); meta.current = Infinity; setRep(false); };
  const buscar = (v) => { soltarSeguir(); tAnim.current = Math.max(0, Math.min(procActivo.tEnd, v)); meta.current = Infinity; setRep(false); setTVista(tAnim.current); };
  const alternar = () => {
    if (repR.current) return setRep(false);
    soltarSeguir();
    if (tAnim.current >= procActivo.tEnd - 0.05) tAnim.current = 0;
    meta.current = Infinity; setRep(true);
  };
  useEffect(() => { if (tAnim.current > procActivo.tEnd) buscar(procActivo.tEnd); }, [procActivo.tEnd]);
  // Al cambiar la carga, el horno se abre (t = 0) para ver los rollos
  const composicion = rollos.map((r) => r.id).join();
  const primeraCarga = useRef(true);
  useEffect(() => { if (primeraCarga.current) { primeraCarga.current = false; return; } buscar(0); }, [composicion]);
  // Primera vez: anima hasta el final de la saturación
  const animado = useRef(false);
  useEffect(() => {
    if (animado.current || !completo) return;
    animado.current = true;
    setTimeout(() => { if (vivoR.current) return; tAnim.current = 0; meta.current = proceso.tR + proceso.tS; setRep(true); }, 700);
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
    const k = HORNOS[b.horno] ? b.horno : HORNO_INICIAL;
    const nuevos = (b.carga || []).slice(0, MAX_ROLLOS).map((c) => {
      const tipo = PATIO.find((p) => p.espesor === c.espesor && p.ancho === c.ancho) || {};
      return { modelo: tipo.modelo || 'planta', diamInt: DIAM_INT_MM, familia: 'general', espesor: c.espesor, ancho: c.ancho, peso: c.peso, reduccion: c.reduccion,
        sector: 'general', rollo: c.rollo, id: nuevoId() };
    });
    let l = nuevos;
    while (l.length > 1 && pila(l).altura > HORNOS[k].alturaMax + 1e-6) l = l.slice(0, -1);
    setHorno(k); setReceta({ Tsat: b.receta.Tsat, tSat: b.receta.tSat }); setRollos(l); setSeleccion(null);
    ir({ vista: 'horno', pestana: 'carga' });
    avisar(`${b.base}: ${l.length} rollos · ${n(b.receta.Tsat)} °C · ${hrs(b.receta.tSat)} h en el simulador`);
  };
  // Datos y conexión → simulador: rollos importados de Excel/CSV; entran los que caben en el horno actual
  const importarRollos = (lista) => {
    let l = lista.slice(0, MAX_ROLLOS).map((c) => ({ modelo: 'importado', ...c, familia: 'general', sector: 'general', diamInt: DIAM_INT_MM, id: nuevoId() }));
    while (l.length > 1 && pila(l).altura > H.alturaMax + 1e-6) l = l.slice(0, -1);
    setRollos(l); setSeleccion(null); ir({ vista: 'horno', pestana: 'carga' });
    avisar(`${l.length} de ${lista.length} rollos importados al simulador${l.length < lista.length ? ' (los demás no caben en el horno)' : ''}`);
  };
  // En vivo → Horno 3D en modo en vivo: la base (y el rollo, si lo hay) se ven desde el store; el simulador queda intacto
  const abrirVivo = ({ base, posicion = null, pestana = 'carga' }) => {
    if (!vivoR.current) guardadoSim.current = { t: tAnim.current };   // para dejar el reproductor del simulador donde estaba
    seguirR.current = true; setSeguirEstado(true); meta.current = Infinity; setRep(false);
    setVivo({ base, sel: posicion != null ? idRolloVivo(posicion) : null, auto: posicion == null });
    ir({ vista: 'horno', pestana });
  };
  // Al entrar en el modo en vivo el simulador se deja en pausa; al salir recupera su instante
  const enVivoPrev = useRef(false);
  useEffect(() => {
    if (enVivo === enVivoPrev.current) return;
    enVivoPrev.current = enVivo;
    if (enVivo) return;
    const g = guardadoSim.current; guardadoSim.current = null;
    seguirR.current = false; setSeguirEstado(false); meta.current = Infinity; setRep(false);
    tAnim.current = Math.max(0, Math.min(proceso.tEnd, g ? g.t : 0)); setTVista(tAnim.current);
  }, [enVivo]);
  // Salir de Horno 3D cierra el modo en vivo; si se vuelve a En vivo, esa base y ese rollo quedan marcados en la tabla
  const vivoEstadoR = useRef(null), criticoPosR = useRef(null); vivoEstadoR.current = vivo; criticoPosR.current = posicionDeId(selVivo);
  useEffect(() => {
    const v = vivoEstadoR.current;
    if (!v || nav.vista === 'horno') return;
    if (nav.vista === 'en-vivo') setFocoVivo({ base: v.base, posicion: criticoPosR.current });
    setVivo(null);
  }, [nav.vista]);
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

  // Atajos: espacio reproduce, flechas mueven el tiempo, 1–3 cambian de vista, «[» colapsa el menú
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select, [role=tablist]')) return;
      if (e.key === ' ') { if (e.target.closest && e.target.closest('button, [role=button]')) return; e.preventDefault(); alternarR.current(); }
      else if (e.key === 'ArrowRight') buscarR.current(tAnim.current + 0.5);
      else if (e.key === 'ArrowLeft') buscarR.current(tAnim.current - 0.5);
      else if (/^[1-9]$/.test(e.key) && +e.key <= VISTAS.length && !e.ctrlKey && !e.metaKey && !e.altKey) irR.current({ vista: VISTAS[+e.key - 1].id });
      else if (e.key === '[') alternarMenuR.current();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);
  const alternarR = useRef(alternar), buscarR = useRef(buscar);
  const alternarMenuR = useRef(alternarMenu), irR = useRef(ir);
  alternarR.current = alternar; buscarR.current = buscar; alternarMenuR.current = alternarMenu; irR.current = ir;

  // Elegir un rollo (en el 3D o en la pila) abre la pestaña «Rollo»; si se deselecciona estando ahí, vuelve «Carga».
  // Son cambios automáticos: reemplazan la entrada del historial en vez de agregar una.
  const selPrevia = useRef(selActiva), vivoPrev = useRef(enVivo);
  useEffect(() => {
    if (vivoPrev.current !== enVivo) { vivoPrev.current = enVivo; selPrevia.current = selActiva; return; }   // entrar o salir de En vivo no es una elección
    if (selPrevia.current === selActiva) return;
    selPrevia.current = selActiva;
    if (nav.vista !== 'horno' || (enVivo && vivo.auto)) return;   // el rollo crítico por defecto no cambia de pestaña
    if (selActiva) ir({ pestana: 'rollo' }, { reemplazar: true });
    else if (nav.pestana === 'rollo') ir({ pestana: 'carga' }, { reemplazar: true });
  }, [selActiva, enVivo, vivo && vivo.auto]);

  const paramsSim = useMemo(() => paraFisica(rollos, H, receta), [rollos, horno, receta.Tsat, receta.tSat]);
  const kSel = rollos.findIndex((r) => r.id === seleccion);
  const altura = pila(rollos).altura;
  const resumenHorno = enVivo ? {
    carga: `${bv.rollos.length} ${bv.rollos.length === 1 ? 'rollo' : 'rollos'}`,
    receta: bv.receta ? `${n(bv.receta.Tsat)} °C · ${hrs(bv.receta.tSat)} h` : '',
    rollo: selVivo ? `Pos. ${posicionDeId(selVivo)}` : '',
  } : {
    carga: `${rollos.length}/${MAX_ROLLOS} · ${n(altura, 1)} m`,
    receta: `${n(receta.Tsat)} °C · ${hrs(receta.tSat)} h`,
    rollo: kSel >= 0 ? `Pos. ${kSel + 1}` : '',
  };
  const contenidoHorno = nav.vista !== 'horno' ? null : enVivo ? (<>
    <CabVivo bv={bv} ejemplo={ejemploVivo} />
    {nav.pestana === 'receta' ? <RecetaVivo bv={bv} ejemplo={ejemploVivo} />
      : nav.pestana === 'rollo' && selVivo ? <RolloVivo bv={bv} sel={selVivo} />
      : <ListaVivo bv={bv} sel={selVivo} elegir={setSelActiva} />}
  </>) : nav.pestana === 'carga' ? (
    <Pila horno={horno} rollos={rollos} setRollos={setRollos} seleccion={seleccion} setSeleccion={setSeleccion} critico={criticoId} niveles={niveles} avisar={avisar} nuevoId={nuevoId} />
  ) : nav.pestana === 'receta' ? (<>
    <PanelReceta receta={receta} setReceta={setReceta} tOpt={res ? res.opt.t : null} />
    <h3 className="hp-titulo">Tipo de horno <em className="badge naranja">ejemplo</em></h3>
    <PanelHorno horno={horno} cambiarHorno={cambiarHorno} />
  </>) : kSel >= 0 ? (<>
    <h3 className="hp-titulo">Pos. {kSel + 1} · {nombreRollo(rollos[kSel])}</h3>
    <PanelRollo r={rollos[kSel]} k={kSel} alturaLibre={H.alturaMax - altura}
      set={(cambio) => setRollos((l) => l.map((r) => (r.id === seleccion ? { ...r, ...cambio } : r)))}
      quitar={() => { setRollos((l) => l.filter((r) => r.id !== seleccion)); setSeleccion(null); }} />
  </>) : (
    <div className="elegir-rollo">
      <p className="tenue">{rollos.length ? 'Elige un rollo aquí, en la pila o en el horno 3D para editarlo.' : 'La carga está vacía: agrega rollos en la pestaña Carga.'}</p>
      {rollos.map((r, k) => k).reverse().map((k) => (
        <button key={rollos[k].id} className="opcion-rollo" data-id={rollos[k].id} onClick={() => setSeleccion(rollos[k].id)}>
          <b className="mono">{k + 1}</b><span>{nombreRollo(rollos[k])}</span>{niveles && niveles[rollos[k].id] && <i className={`punto ${niveles[rollos[k].id]}`} />}
        </button>
      ))}
    </div>
  );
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
        <Lateral colapsada={colapsada} alternar={alternarMenu} nav={nav} ir={ir} horno3dEnVivo={enVivo} />
        {nav.vista === 'horno' && (
          <main className="vista-horno">
            <Pestanas vista="horno" pestana={nav.pestana} ir={ir} resumenes={resumenHorno}
              extra={enVivo ? <button className="chip-vivo" data-vivo={vivo.base} onClick={() => ir({ vista: 'en-vivo', pestana: 'bases' })} title={`Volver a ${vivo.base} en En vivo`}><i className="punto ok" />En vivo · {vivo.base}</button> : null} />
            <div className="horno-cuerpo">
              <section className={`horno-panel hp-${nav.pestana}`} {...panelDe(nav.pestana)}>{contenidoHorno}</section>
              <Visor escenaRef={escenaRef} rollos={enVivo ? bv.rollos : rollos} sims={enVivo ? motorVivo.sims : sims} horno={enVivo ? bv.horno : horno} receta={enVivo ? recetaVivo : receta}
                vista={vista} setVista={setVista} seleccion={selActiva} setSeleccion={setSelActiva}
                critico={enVivo ? criticoVivo : criticoId} proceso={procActivo} tAnim={tAnim} reproduciendo={rep} alternar={alternar} buscar={buscar} vel={vel} setVel={setVel}
                ocupado={enVivo ? motorVivo.ocupado : ocupado} campoVivo={campoVivo} proyVivo={enVivo ? proyVivo : null}
                vivo={enVivo ? { tAhora: bv.tProc, seguir, irAhora, campo: { campo: bv.campo, fuente: fuenteActual()?.nombre || 'demo', fase: bv.f.fase } } : null} />
            </div>
          </main>
        )}
        {nav.vista === 'dashboard' && (
          <main className="vista-tablero"><Tablero res={res} receta={receta} costos={costos} setCostos={setCostos} aplicar={aplicar} exportar={exportar} tVista={tVista} ocupado={ocupado} pestana={nav.pestana} ir={ir} /></main>
        )}
        {nav.vista === 'modelo' && (
          <main className="vista-tablero"><VistaModelo pestana={nav.pestana} ir={ir} paramsSim={paramsSim} /></main>
        )}
        {nav.vista === 'en-vivo' && (
          <main className="vista-planta"><PlantaEnVivo abrirEnSimulador={abrirEnSimulador} abrirVivo={abrirVivo} foco={focoVivo} consumirFoco={() => setFocoVivo(null)} avisar={avisar} movil={movil} pestana={nav.pestana} ir={ir} /></main>
        )}
        {nav.vista === 'conexion' && (
          <main className="vista-datos">
            <div className="pestanas-barra"><h2 className="vista-titulo">Datos y conexión</h2></div>
            <DatosConexion costos={costos} setCostos={setCostos} importarRollos={importarRollos} avisar={avisar} />
          </main>
        )}
        <div className={aviso ? 'toast' : 'sr-only'} role="status" aria-live="polite" aria-atomic="true">{aviso}</div>
      </div>
    </>
  );
}

ReactDOM.createRoot(document.getElementById('raiz')).render(<App />);
