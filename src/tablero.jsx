// Dashboard: t* con su incertidumbre, costo, riesgo por rollo, propiedades predichas y tablas.
import { SECTORES, umbral, decision, COSTOS, esBartReal } from './model.js';
import { termofisicas, geometria } from './fisica/simulacion.js';   // funciones de Paulina (λr de Yang, Eurocódigo 3)
import { nombreRollo } from './furnace.js';
import { Grafica, Relleno, MapaRiesgo, CintaT, IntervalosProp } from './charts.jsx';
import { Pestanas, panelDe } from './lateral.jsx';
import { n, hrs, pct, rangoPct, Icono, useNumero, useMedia } from './ui.jsx';
const { useState } = React;

const GRIS = '#5f676a', FRIO = '#2394c4', CAL = '#e06a00';
const limTxt = (lo, hi, u) => [Number.isFinite(lo) && `≥ ${lo}`, Number.isFinite(hi) && `≤ ${hi}`].filter(Boolean).join(' · ') || 'libre';
const posLog = (v) => `${((Math.log10(Math.max(v, 1e-4)) + 4) / 4) * 100}%`;

// pestana: optimizacion | rollos | termico | tablas (la elige la navegación; ver src/navegacion.js)
export function Tablero({ res, receta, costos, setCostos, aplicar, exportar, tVista, ocupado, pestana: sub, ir }) {
  const movil = useMedia('(max-width: 860px)');
  const extra = (<>
    <span className="etiqueta">Receta {n(receta.Tsat)} °C · {hrs(receta.tSat)} h</span>
    <label className="num">Hora de horno<input type="number" min="1" max="60" value={costos.hora} onChange={(e) => setCostos((c) => ({ ...c, hora: +e.target.value || 1 }))} /><em>pr</em></label>
    <label className="num">Re-recocer un rollo<input type="number" min="5" max="300" value={costos.interno} onChange={(e) => setCostos((c) => ({ ...c, interno: +e.target.value || 5 }))} /><em>pr</em></label>
    <button className="boton chico" onClick={exportar} disabled={!res}><Icono.bajar t={14} />CSV</button>
  </>);
  const barra = <Pestanas vista="dashboard" pestana={sub} ir={ir} extra={extra} />;
  if (!res) return <div className="tablero">{barra}<p className="vacio">Agrega rollos a la carga para ver el modelo.</p></div>;
  const { filas, opt, tDraws, tP10, tP90, ventana, evs, critico, rollos, sims, iRec } = res;
  const x = filas.map((f) => f.t), rec = filas[iRec], dt = receta.tSat - opt.t, ahorro = rec.total - opt.total;
  const nombre = (i) => `Pos. ${i + 1} · ${nombreRollo(rollos[i])}`;
  const sub0 = (r) => `${r.familia} ${r.espesor.toFixed(2)}`;
  const arriba = rollos.map((_, i) => i).reverse();   // como en el horno: la posición de arriba va arriba
  const fuera = ventana ? [{ desde: 2, hasta: ventana[0], relleno: 'rgba(212,212,212,0.035)', texto: 'fuera del historial' }, { desde: ventana[1], hasta: 40, relleno: 'rgba(212,212,212,0.035)', texto: 'fuera del historial' }] : [];
  const delta = Math.abs(dt) >= 0.25 ? [`${dt > 0 ? '−' : '+'}${hrs(Math.abs(dt))} h vs. receta`, ...(ahorro > 0.5 ? [`ahorra ${n(ahorro)} pr`] : [])] : ['igual a la receta'];
  const mapa = arriba.map((i) => ({
    etiqueta: `Pos. ${i + 1}`, sub: sub0(rollos[i]), critico: i === critico, umbral: umbral(rollos[i].sector, costos),
    p90: filas.map((f) => f.evs[i].p90), p: filas.map((f) => f.evs[i].p),
  }));
  const sc = sims[critico], ts = Array.from(sc.tiempos), tFin = ts[ts.length - 1];
  // Fases del ciclo a partir de la temperatura del gas (rampa, saturación y enfriamiento)
  const gasT = Array.from(sc.gasT), iSat = gasT.findIndex((v) => v >= receta.Tsat - 0.5), iEnf = gasT.length - 1 - [...gasT].reverse().findIndex((v) => v >= receta.Tsat - 0.5);
  const tR = iSat >= 0 ? ts[iSat] : 0, tE = iSat >= 0 ? ts[iEnf] : tFin;
  const fases = [{ desde: 0, hasta: tR, texto: 'rampa' }, { desde: tR, hasta: tE, relleno: 'rgba(212,212,212,0.045)', texto: 'saturación' }, { desde: tE, hasta: tFin, texto: 'enfriamiento' }];
  const cal = Array.from(sc.caliente.T), frio = Array.from(sc.frio.T);
  let iB = 0; cal.forEach((v, i) => { if (v - frio[i] > cal[iB] - frio[iB]) iB = i; });
  const ciclo = [
    { nombre: 'Gas', color: '#7d8487', guiones: '5 4', y: gasT },
    ...sims.map((s, i) => (i === critico ? null : { nombre: `Frío ${nombre(i)}`, color: GRIS, grosor: 1.2, sinLeyenda: true, y: Array.from(s.frio.T) })).filter(Boolean),
    { nombre: 'Punto caliente', color: CAL, y: cal },
    { nombre: 'Punto frío', color: FRIO, y: frio },
  ];
  // Dosis del punto frío relativa a la que pide cada rollo: todos llegan a la misma raya (1×)
  const margen = sims.map((s, i) => Array.from(s.frio.D, (d) => d / evs[i].tReq));
  const llegada = margen.map((mg) => {
    const j = mg.findIndex((v) => v >= 1);
    if (j <= 0) return j === 0 ? 0 : null;
    return ts[j - 1] + ((1 - mg[j - 1]) / (mg[j] - mg[j - 1])) * (ts[j] - ts[j - 1]);
  });
  const dosis = [
    ...sims.map((s, i) => (i === critico ? null : { nombre: nombre(i), color: GRIS, grosor: 1.2, sinLeyenda: false, leyenda: 'Otros rollos', y: margen[i] })).filter(Boolean)
      .map((s, k) => ({ ...s, sinLeyenda: k > 0 })),
    { nombre: nombre(critico), leyenda: 'Rollo crítico', color: FRIO, y: margen[critico] },
  ];
  const maxM = Math.max(1.3, ...margen.map((mg) => mg[mg.length - 1])) * 1.06;
  const lc = llegada[critico];
  const marcasDosis = [
    ...llegada.map((t, i) => (t === null || i === critico ? null : { x: t, y: 1, color: GRIS, r: 4 })).filter(Boolean),
    lc !== null
      ? { x: lc, y: 1, color: FRIO, texto: `llega a las ${hrs(Math.round(lc * 10) / 10)} h`, texto2: lc <= tE ? `${hrs(Math.round((tE - lc) * 10) / 10)} h antes de enfriar` : 'ya en el enfriamiento' }
      : { x: tFin, y: margen[critico][margen[critico].length - 1], color: FRIO, texto: `no llega (${n(margen[critico][margen[critico].length - 1], 2)}×)`, abajo: true },
  ];
  const LEY = 38;   // alto de la leyenda y el margen de una Grafica, arriba del SVG

  return (
    <div className={`tablero ${ocupado ? 'ocupado' : ''}`}>
      {barra}

      {sub === 'optimizacion' && (
        <div className="sub sub-opt" data-sub="optimizacion" {...panelDe('optimizacion')}>
          <section className="tarjeta">
            <h3>Tiempo de saturación óptimo</h3>
            <HeroeT t={opt.t} delta={delta} />
            {!ventana && <p className="alerta">Ningún tiempo deja la carga dentro del historial de datos: sube la temperatura o cambia de horno.</p>}
            <Relleno max={220}>{(alto) => {
              const lo = Math.min(...tDraws, opt.t, receta.tSat), hi = Math.max(...tDraws, opt.t, receta.tSat);
              return <CintaT alto={alto} draws={tDraws} dom={[Math.max(2, Math.floor(lo * 2) / 2 - 1.5), Math.min(40, Math.ceil(hi * 2) / 2 + 1.5)]} rango={[tP10, tP90]} opt={opt.t} receta={receta.tSat}
                fmtT={(v) => `${hrs(v)} h`} descripcion={`t* ${hrs(opt.t)} h; 80 % de los modelos entre ${hrs(tP10)} y ${hrs(tP90)} h; receta ${hrs(receta.tSat)} h`} />;
            }}</Relleno>
            <button className="boton primario" onClick={aplicar} disabled={Math.abs(dt) < 0.25}>Aplicar t* a la receta</button>
          </section>
          <section className="tarjeta">
            <h3>Costo de la carga</h3>
            <p className="desc">Horno + pruebas y reclamos; t* es el mínimo del total. pr = costo de una prueba de tensión (costos de ejemplo).</p>
            <Relleno menos={LEY}>{(alto) => (
              <Grafica alto={alto} x={x} xDom={[2, 40]} yDom={[0, Math.max(...filas.filter((f) => f.t <= opt.t * 1.8).map((f) => f.total)) * 1.08]} xTitulo="saturación (h)" yTitulo="pr" bandas={fuera}
                series={[{ nombre: 'Horno', color: FRIO, y: filas.map((f) => f.horno) }, { nombre: 'Pruebas y reclamos', color: '#7d8487', guiones: '5 4', y: filas.map((f) => f.calidad) }, { nombre: 'Total', color: CAL, grosor: 2.5, area: true, y: filas.map((f) => f.total) }]}
                marcas={[
                  ...(Math.abs(dt) >= 0.25 ? [{ x: receta.tSat, y: rec.total, color: '#7d8487', r: 4, texto: 'receta', izq: receta.tSat < opt.t, abajo: receta.tSat > opt.t }] : []),
                  { x: opt.t, y: opt.total, color: '#ff9900', texto: `t* ${hrs(opt.t)} h`, texto2: Math.abs(dt) >= 0.25 ? delta : undefined, izq: false, dy: -50 },
                ]} descripcion="Costo por tiempo de saturación" />
            )}</Relleno>
          </section>
          <section className="tarjeta ancha">
            <h3>Mapa de riesgo por rollo</h3>
            <p className="desc">Cada celda: P90 de salir de spec con ese tiempo de saturación. El rollo con la hora más tardía es el que limita la carga.</p>
            <Relleno menos={LEY}>{(alto) => (
              <MapaRiesgo alto={alto} t={x} filas={mapa} ventana={ventana} fmtT={hrs}
                reglas={[{ x: opt.t, texto: `t* ${hrs(opt.t)} h`, color: 'var(--acento)', grosor: 2 }, ...(Math.abs(dt) >= 0.25 ? [{ x: receta.tSat, texto: `receta ${hrs(receta.tSat)} h`, color: 'var(--texto-3)', guiones: '4 3' }] : [])]}
                descripcion="Mapa de riesgo: probabilidad P90 de salir de especificación por rollo y tiempo de saturación" />
            )}</Relleno>
          </section>
        </div>
      )}

      {sub === 'rollos' && (
        <div className="sub sub-rollos" data-sub="rollos" {...panelDe('rollos')}>
          <section className="tarjeta">
            <h3>Riesgo por rollo con la receta</h3>
            <p className="desc">Punto: media. Barra: 80 % de los modelos plausibles. Raya: umbral para mandar a laboratorio.</p>
            <div className="intervalos">
              {rollos.map((r, i) => i).reverse().map((i) => {
                const ev = evs[i], d = decision(ev, rollos[i].sector, costos), um = umbral(rollos[i].sector, costos);
                return (
                  <div key={i} className={`intervalo ${i === critico ? 'critico' : ''}`}>
                    <span className="nom"><b>{i + 1}</b>{nombreRollo(rollos[i])}<em>{SECTORES[rollos[i].sector].nombre}</em></span>
                    <span className="via"><i className="rango" style={{ left: posLog(ev.p10), width: `calc(${posLog(ev.p90)} - ${posLog(ev.p10)})` }} /><i className="umbral" style={{ left: posLog(um) }} /><i className="media" style={{ left: posLog(ev.p) }} /></span>
                    <span className={`badge ${d.nivel === 'ok' ? 'verde' : d.nivel === 'aviso' ? 'ambar' : 'rojo'}`}>{d.texto}</span>
                  </div>
                );
              })}
              <div className="eje-int"><span /><span className="via"><em style={{ left: '0%' }}>0.01 %</em><em style={{ left: '25%' }}>0.1 %</em><em style={{ left: '50%' }}>1 %</em><em style={{ left: '75%' }}>10 %</em><em style={{ left: '100%' }}>100 %</em></span><span /></div>
            </div>
          </section>
          <section className="tarjeta">
            <h3>Propiedades mecánicas predichas</h3>
            <p className="desc">Con la receta actual ({hrs(receta.tSat)} h). Una fila por rollo, como están en el horno. Si la barra cruza la raya hacia la zona roja, ese rollo puede salir de spec.</p>
            {movil ? <IntervalosProp alto={3 * (40 + 46 * arriba.length)} columnas={1} filas={arriba.map((i) => ({ etiqueta: `Pos. ${i + 1}`, critico: i === critico, props: evs[i].props }))} descripcion="Media y rango del 80 % de cedencia, resistencia y elongación por rollo, contra el límite del destino" />
              : <Relleno menos={LEY}>{(alto) => (
                <IntervalosProp alto={alto} filas={arriba.map((i) => ({ etiqueta: `Pos. ${i + 1}`, critico: i === critico, props: evs[i].props }))} descripcion="Media y rango del 80 % de cedencia, resistencia y elongación por rollo, contra el límite del destino" />
              )}</Relleno>}
          </section>
        </div>
      )}

      {sub === 'termico' && (
        <div className="sub sub-termico" data-sub="termico" {...panelDe('termico')}>
          <section className="tarjeta">
            <h3>Ciclo térmico</h3>
            <p className="desc">Área: brecha caliente–frío del rollo crítico; gris: puntos fríos de los demás.</p>
            <Relleno menos={LEY}>{(alto) => (
              <Grafica alto={alto} x={ts} xDom={[0, tFin]} yDom={[0, 760]} series={ciclo} xTitulo="tiempo (h)" yTitulo="°C" cursorX={tVista} bandas={fases}
                rango={{ y0: frio, y1: cal, color: '#a3a3a3', opacidad: 0.12 }}
                cotas={cal[iB] - frio[iB] >= 20 ? [{ x: ts[iB], y0: frio[iB], y1: cal[iB], texto: `brecha ${n(cal[iB] - frio[iB])} °C` }] : []}
                extra={(i) => [['Brecha caliente–frío', `${n(cal[i] - frio[i])} °C`]]} descripcion="Temperatura del gas y de los puntos frío y caliente, con la brecha térmica" />
            )}</Relleno>
          </section>
          <section className="tarjeta">
            <h3>Dosis del punto frío</h3>
            <p className="desc">Dosis acumulada / dosis que pide cada rollo; en 1× ya recristalizó.</p>
            <Relleno menos={LEY}>{(alto) => (
              <Grafica alto={alto} x={ts} xDom={[0, tFin]} yDom={[0, maxM]} series={dosis} xTitulo="tiempo (h)" yTitulo="× requerida" yFmt={(v) => `${n(v, maxM < 3 ? 1 : 0)}×`} cursorX={tVista}
                bandas={fases} reglas={[{ y: 1, texto: 'dosis requerida' }]} marcas={marcasDosis}
                extra={(i) => [['Dosis del crítico', `${n(sc.frio.D[i], 2)} h-eq`]]} descripcion="Dosis acumulada del punto frío de cada rollo relativa a su dosis requerida" />
            )}</Relleno>
          </section>
          <FichasTermo rollos={rollos} sims={sims} evs={evs} critico={critico} receta={receta} hCaras={res.hCaras} gasNombre={res.gas} />
        </div>
      )}

      {sub === 'tablas' && (
        <div className="sub sub-tablas" data-sub="tablas" {...panelDe('tablas')}>
          <section className="tarjeta">
            <h3>Propiedades mecánicas predichas</h3>
            <p className="desc">Mediana y rango del 80 % con la receta actual.</p>
            <TablaMecanica rollos={rollos} evs={evs} critico={critico} costos={costos} />
          </section>
          <section className="tarjeta">
            <h3>Parámetros termofísicos</h3>
            <p className="desc">Propiedades a la temperatura de saturación y respuesta del rollo.</p>
            <TablaTermo rollos={rollos} sims={sims} evs={evs} critico={critico} receta={receta} hCaras={res.hCaras} gasNombre={res.gas} />
          </section>
        </div>
      )}
      <p className="pie-tablero">Propiedades: {esBartReal() ? 'BART de Max (tabla de consulta)' : 'modelo de ejemplo (se reemplaza por el BART entrenado)'}. Modelo térmico: Paulina · Yang et al. 2025.</p>
    </div>
  );
}

// Número de t* que se desliza al cambiar, con la diferencia contra la receta al lado
function HeroeT({ t, delta }) {
  const v = useNumero(t);
  return <div className="heroe"><b>{Math.abs(v - t) < 0.01 ? hrs(t) : n(v, 1)}</b><small>h</small><span className="heroe-delta">{delta.map((d) => <span key={d}>{d}</span>)}</span></div>;
}

// Tablas sin columna de unidad (va junto al nombre) y con valores de dos líneas: caben lado a lado sin scroll
function Cabeza({ rollos, critico }) {
  return <thead><tr><th>Parámetro</th>{rollos.map((r, i) => <th key={i} className={i === critico ? 'critico' : ''}><span title={nombreRollo(r)}>Pos. {i + 1}</span><small>{r.familia} {r.espesor.toFixed(2)}</small></th>)}</tr></thead>;
}
const Nombre = ({ nombre, unidad }) => <td>{nombre}{unidad && <em className="unidad">{unidad}</em>}</td>;
function TablaMecanica({ rollos, evs, critico, costos }) {
  const fila = (nombre, unidad, f) => <tr key={nombre}><Nombre nombre={nombre} unidad={unidad} />{evs.map((ev, i) => <td key={i} className={i === critico ? 'critico' : ''}>{f(ev, i)}</td>)}</tr>;
  const prop = (k) => (ev) => <><span className="mono">{n(ev.props[k].media, 1)}</span><small>{n(ev.props[k].p10, 0)}–{n(ev.props[k].p90, 0)}</small></>;
  return (
    <div className="tabla-envoltura"><table className="tabla">
      <Cabeza rollos={rollos} critico={critico} />
      <tbody>
        {fila('Cedencia', 'ksi', prop(0))}
        {fila('Resistencia', 'ksi', prop(1))}
        {fila('Elongación', '%', prop(2))}
        {fila('Cedencia / resistencia', '', (ev) => <span className="mono">{n(ev.props[0].media / ev.props[1].media, 2)}</span>)}
        {fila('Recristalización', '%', (ev) => <span className="mono">{n(100 * ev.recristalizado)}</span>)}
        {fila('Spec del destino', '', (ev, i) => <small className="spec">{['C', 'R', 'E'].map((c, j) => `${c} ${limTxt(ev.props[j].lo, ev.props[j].hi)}`).filter((t) => !t.endsWith('libre')).join(' · ')}</small>)}
        {fila('P(fuera de spec)', '', (ev) => <><span className="mono">{pct(ev.p)}</span><small>{rangoPct(ev.p10, ev.p90)}</small></>)}
        {fila('Decisión', '', (ev, i) => { const d = decision(ev, rollos[i].sector, costos); return <span className={`badge ${d.nivel === 'ok' ? 'verde' : d.nivel === 'aviso' ? 'ambar' : 'rojo'}`}>{d.texto}</span>; })}
      </tbody>
    </table></div>
  );
}
// Términos termofísicos de cada rollo (compartido por las fichas, la tabla y la exportación)
function datosTermo(rollos, receta, gasNombre) {
  return rollos.map((r) => ({ tf: termofisicas({ espesor: r.espesor, gas: gasNombre }, receta.Tsat - 30), geo: geometria(r) }));
}
export function lineasTermo(res, receta) {
  const d = datosTermo(res.rollos, receta, res.gas), c = (x, k = 3) => (+x).toFixed(k);
  const col = (nombre, f) => [nombre, ...res.rollos.map((_, i) => f(i))].join(',');
  return ['', '# Parámetros termofísicos (a la temperatura de saturación menos 30 °C)', ['parametro', ...res.rollos.map((_, i) => `pos${i + 1}`)].join(','),
    col('diametro_exterior_m', (i) => c(2 * d[i].geo.Ro)), col('diametro_interior_m', (i) => c(2 * d[i].geo.Ri)), col('espiras', (i) => c(d[i].geo.espiras, 0)),
    col('conductividad_radial_W_mK', (i) => c(d[i].tf.lr)), col('conductividad_axial_W_mK', (i) => c(d[i].tf.lz)), col('calor_especifico_J_kgK', (i) => c(d[i].tf.cp, 0)),
    col('difusividad_radial_mm2_s', (i) => c(d[i].tf.ar * 1e6)), col('difusividad_axial_mm2_s', (i) => c(d[i].tf.az * 1e6)),
    ...['ojo', 'exterior', 'abajo', 'arriba'].map((nom, j) => col(`h_${nom}_W_m2K`, (i) => c(res.hCaras[i][j], 0))),
    col('T_max_punto_frio_C', (i) => c(res.sims[i].TmaxFrio, 1)), col('dT_max_rollo_C', (i) => c(res.sims[i].dTmax, 1)),
    col('dosis_punto_frio_h_eq', (i) => c(res.sims[i].dosisFrio)), col('dosis_requerida_h_eq', (i) => c(res.evs[i].tReq))];
}

// Mini corte r–z del rollo: cada cara se pinta según su h (más intenso = más intercambio)
function CorteH({ h, hMin, hMax, geo }) {
  const W = 64, H = 44, ax = 22, an = Math.max(10, Math.min(30, 30 * (geo.Ro - geo.Ri) / geo.Ro + 8));
  const x0 = (W - an) / 2 - 0, x1 = x0 + an, y0 = 5, y1 = H - 5;
  const col = (v) => `rgba(255,153,0,${(0.2 + 0.8 * (v - hMin) / Math.max(1e-9, hMax - hMin)).toFixed(2)})`;
  const [ojo, ext, aba, arr] = h, nom = ['ojo', 'exterior', 'abajo', 'arriba'];
  return (
    <svg className="corte-h" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="h por cara">
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="var(--gris-200)" />
      {[[x0, y0, x0, y1, ojo, 0], [x1, y0, x1, y1, ext, 1], [x0, y1, x1, y1, aba, 2], [x0, y0, x1, y0, arr, 3]].map(([a, b, c, d, v, j]) => (
        <line key={j} x1={a} y1={b} x2={c} y2={d} stroke={col(v)} strokeWidth="4" strokeLinecap="butt"><title>{`h ${nom[j]}: ${n(v)} W/m²·K`}</title></line>
      ))}
    </svg>
  );
}
function FichasTermo({ rollos, sims, evs, critico, receta, hCaras, gasNombre }) {
  const [abierto, setAbierto] = useState(false);
  const d = datosTermo(rollos, receta, gasNombre);
  const hs = hCaras.flat(), hMin = Math.min(...hs), hMax = Math.max(...hs);
  const mets = [
    { nom: 'Cond. radial', un: 'W/m·K', v: d.map((x) => x.tf.lr), f: (v) => n(v, 1) },
    { nom: 'Dif. axial', un: 'mm²/s', v: d.map((x) => x.tf.az * 1e6), f: (v) => n(v, 1) },
    { nom: 'T máx. frío', un: '°C', v: sims.map((s) => s.TmaxFrio), f: (v) => n(v) },
    { nom: 'Margen dosis', un: 'dosis frío / requerida', v: sims.map((s, i) => s.dosisFrio / evs[i].tReq), f: (v) => n(v, 2) + '×' },
  ];
  return (
    <section className="tarjeta fr-termo">
      <div className="cab-tarjeta"><h3>Respuesta térmica por rollo</h3>
        <span className="tenue">h por cara: ojo, exterior, abajo, arriba (más intenso = más h)</span>
        <button className="boton" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>Detalles</button></div>
      <div className="fr-lista">
        {rollos.map((r, i) => (
          <div key={i} className={`fr ${i === critico ? 'critico' : ''}`}>
            <div className="fr-cab"><b>Pos. {i + 1}</b><CorteH h={hCaras[i]} hMin={hMin} hMax={hMax} geo={d[i].geo} /></div>
            {mets.map((m) => { const mx = Math.max(...m.v); return (
              <div key={m.nom} className="metrica" title={`${m.nom} (${m.un})`}><span>{m.nom}</span><b className="mono">{m.f(m.v[i])}</b><i><u style={{ width: `${100 * m.v[i] / mx}%` }} /></i></div>
            ); })}
          </div>
        ))}
      </div>
      {abierto && (
        <div className="detalles-termo" role="dialog" aria-label="Detalles termofísicos">
          <TablaTermo rollos={rollos} sims={sims} evs={evs} critico={critico} receta={receta} hCaras={hCaras} gasNombre={gasNombre} />
        </div>
      )}
    </section>
  );
}
function TablaTermo({ rollos, sims, evs, critico, receta, hCaras, gasNombre }) {
  const tf = rollos.map((r) => termofisicas({ espesor: r.espesor, gas: gasNombre }, receta.Tsat - 30));
  const geo = rollos.map((r) => geometria(r));
  // f(i) devuelve un valor o [principal, secundario]
  const fila = (nombre, unidad, f) => <tr key={nombre}><Nombre nombre={nombre} unidad={unidad} />{rollos.map((_, i) => { const v = f(i); return <td key={i} className={i === critico ? 'critico' : ''}>{Array.isArray(v) ? <><span className="mono">{v[0]}</span><small>{v[1]}</small></> : <span className="mono">{v}</span>}</td>; })}</tr>;
  const grupo = (txt) => <tr className="grupo-fila"><td colSpan={1 + rollos.length}>{txt}</td></tr>;
  return (
    <div className="tabla-envoltura"><table className="tabla">
      <Cabeza rollos={rollos} critico={critico} />
      <tbody>
        {grupo('Material y geometría')}
        {fila('Ø exterior / interior', 'm', (i) => [n(2 * geo[i].Ro, 2), n(2 * geo[i].Ri, 2)])}
        {fila('Espiras', '', (i) => n(geo[i].espiras))}
        {fila('Conductividad r / z', 'W/m·K', (i) => [n(tf[i].lr, 1), n(tf[i].lz, 1)])}
        {fila('Calor específico', 'J/kg·K', (i) => n(tf[i].cp))}
        {fila('Difusividad r / z', 'mm²/s', (i) => [n(tf[i].ar * 1e6, 2), n(tf[i].az * 1e6, 1)])}
        {fila('h ojo·ext. / abajo·arriba', 'W/m²·K', (i) => [hCaras[i].slice(0, 2).map((v) => n(v)).join(' · '), hCaras[i].slice(2).map((v) => n(v)).join(' · ')])}
        {grupo('Respuesta con la receta')}
        {fila('T máx. punto frío', '°C', (i) => n(sims[i].TmaxFrio))}
        {fila('ΔT máx. en el rollo', '°C', (i) => n(sims[i].dTmax))}
        {fila('Dosis frío / requerida', 'h-eq', (i) => [n(sims[i].dosisFrio, 2), n(evs[i].tReq, 2)])}
      </tbody>
    </table></div>
  );
}
