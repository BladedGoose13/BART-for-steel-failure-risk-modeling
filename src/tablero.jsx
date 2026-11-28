// Dashboard: t* con su incertidumbre, costo, riesgo por rollo, propiedades predichas y tablas.
import { SECTORES, umbral, decision, COSTOS } from './model.js';
import { termofisicas, geometria } from './engine.js';
import { nombreRollo } from './furnace.js';
import { Grafica, Histograma, Densidad, Relleno } from './charts.jsx';
import { SUBVISTAS } from './lateral.jsx';
import { n, hrs, pct, rangoPct, Icono } from './ui.jsx';
const { useState } = React;

const GRIS = '#5f676a', FRIO = '#2394c4', CAL = '#e06a00';
const limTxt = (lo, hi, u) => [Number.isFinite(lo) && `≥ ${lo}`, Number.isFinite(hi) && `≤ ${hi}`].filter(Boolean).join(' · ') || 'libre';
const posLog = (v) => `${((Math.log10(Math.max(v, 1e-4)) + 4) / 4) * 100}%`;

export function Tablero({ res, receta, costos, setCostos, aplicar, exportar, tVista, ocupado, sub, setSub }) {
  const [sel, setSel] = useState(null);
  if (!res) return <div className="tablero"><p className="vacio">Agrega rollos a la carga para ver el modelo.</p></div>;
  const { filas, opt, tDraws, tP10, tP90, ventana, evs, critico, rollos, sims, iRec } = res;
  const k = sel !== null && sel < rollos.length ? sel : critico;
  const x = filas.map((f) => f.t), rec = filas[iRec], dt = receta.tSat - opt.t, ahorro = rec.total - opt.total;
  const nombre = (i) => `Pos. ${i + 1} · ${nombreRollo(rollos[i])}`;
  const fuera = ventana ? [{ desde: 2, hasta: ventana[0], relleno: 'rgba(212,212,212,0.035)' }, { desde: ventana[1], hasta: 40, relleno: 'rgba(212,212,212,0.035)' }] : [];
  const riesgo = rollos.map((r, i) => ({
    nombre: nombre(i), color: i === critico ? CAL : GRIS, grosor: i === critico ? 2.5 : 1.5,
    sinLeyenda: i !== critico && i !== (critico === 0 ? 1 : 0), leyenda: i === critico ? 'Rollo crítico' : 'Otros rollos',
    y: filas.map((f) => Math.max(f.evs[i].p, 1e-4)),
  }));
  const sc = sims[critico];
  const ciclo = [
    { nombre: 'Gas', color: '#7d8487', guiones: '5 4', y: Array.from(sc.gasT) },
    ...sims.map((s, i) => (i === critico ? null : { nombre: `Frío ${nombre(i)}`, color: GRIS, grosor: 1.2, sinLeyenda: true, y: Array.from(s.frio.T) })).filter(Boolean),
    { nombre: 'Punto caliente', color: CAL, y: Array.from(sc.caliente.T) },
    { nombre: 'Punto frío', color: FRIO, y: Array.from(sc.frio.T) },
  ];
  const dosis = [
    ...sims.map((s, i) => (i === critico ? null : { nombre: nombre(i), color: GRIS, grosor: 1.2, sinLeyenda: true, y: Array.from(s.frio.D) })).filter(Boolean),
    { nombre: `Punto frío · ${nombre(critico)}`, leyenda: 'Rollo crítico', color: FRIO, y: Array.from(sc.frio.D) },
  ];
  const maxD = Math.max(1.3 * evs[critico].tReq, ...sims.map((s) => s.frio.D[s.nCuadros - 1])) * 1.05;
  const u = umbral(rollos[critico].sector, costos);
  const LEY = 38;   // alto de la leyenda y el margen de una Grafica, arriba del SVG

  return (
    <div className={`tablero ${ocupado ? 'ocupado' : ''}`}>
      <div className="filtros">
        <div className="segmentos" role="tablist" aria-label="Sub-vistas del dashboard">
          {SUBVISTAS.map((s) => <button key={s.id} role="tab" aria-selected={sub === s.id} onClick={() => setSub(s.id)}>{s.nombre}</button>)}
        </div>
        <span className="etiqueta">Receta {n(receta.Tsat)} °C · {hrs(receta.tSat)} h</span>
        <label className="num">Hora de horno<input type="number" min="1" max="60" value={costos.hora} onChange={(e) => setCostos((c) => ({ ...c, hora: +e.target.value || 1 }))} /><em>pr</em></label>
        <label className="num">Re-recocer un rollo<input type="number" min="5" max="300" value={costos.interno} onChange={(e) => setCostos((c) => ({ ...c, interno: +e.target.value || 5 }))} /><em>pr</em></label>
        <span className="tenue nota-costos" title="pr = costo de una prueba de tensión · costos de ejemplo">pr = costo de una prueba de tensión · costos de ejemplo</span>
        <span className="espacio" />
        <button className="boton" onClick={exportar}><Icono.bajar t={14} />CSV</button>
      </div>

      {sub === 'optimizacion' && (
        <div className="sub sub-opt" data-sub="optimizacion">
          <section className="tarjeta">
            <h3>Tiempo de saturación óptimo</h3>
            <div className="heroe"><b>{hrs(opt.t)}</b><small>h</small></div>
            <p className="desc">80 % de los modelos plausibles: <span className="mono">{hrs(tP10)}–{hrs(tP90)} h</span>{Math.abs(dt) >= 0.25 && <> · {dt > 0 ? '−' : '+'}{hrs(Math.abs(dt))} h vs. receta{ahorro > 0.5 && <>, ahorra {n(ahorro)} pr</>}</>}</p>
            {!ventana && <p className="alerta">Ningún tiempo deja la carga dentro del historial de datos: sube la temperatura o cambia de horno.</p>}
            <Relleno max={220}>{(alto) => (
              <Histograma alto={alto} valores={tDraws} dom={[Math.max(2, Math.min(...tDraws, opt.t, receta.tSat) - 1.5), Math.min(40, Math.max(...tDraws, opt.t, receta.tSat) + 1.5)]} paso={0.5} color={CAL} rango={[tP10, tP90]} fmt={(v) => `${hrs(v)} h`}
                marcas={[{ x: opt.t, color: '#ff9900', texto: 't*' }, ...(Math.abs(dt) >= 0.25 ? [{ x: receta.tSat, guiones: true, texto: 'receta', izq: receta.tSat < opt.t }] : [])]} descripcion="Distribución del tiempo óptimo" />
            )}</Relleno>
            <button className="boton primario" onClick={aplicar} disabled={Math.abs(dt) < 0.25}>Aplicar t* a la receta</button>
          </section>
          <section className="tarjeta">
            <h3>Costo de la carga</h3>
            <p className="desc">Horno contra pruebas y reclamos; t* es el mínimo.</p>
            <Relleno menos={LEY}>{(alto) => (
              <Grafica alto={alto} x={x} xDom={[2, 40]} yDom={[0, Math.max(...filas.filter((f) => f.t <= opt.t * 1.8).map((f) => f.total)) * 1.08]} xTitulo="saturación (h)" yTitulo="pr" bandas={fuera}
                series={[{ nombre: 'Horno', color: FRIO, y: filas.map((f) => f.horno) }, { nombre: 'Pruebas y reclamos', color: '#7d8487', guiones: '5 4', y: filas.map((f) => f.calidad) }, { nombre: 'Total', color: CAL, grosor: 2.5, y: filas.map((f) => f.total) }]}
                reglas={[{ x: receta.tSat, texto: 'receta' }]} marcas={[{ x: opt.t, y: opt.total, color: '#ff9900', texto: `t* ${hrs(opt.t)} h` }]} descripcion="Costo por tiempo de saturación" />
            )}</Relleno>
          </section>
          <section className="tarjeta ancha">
            <h3>Probabilidad de salir de spec</h3>
            <p className="desc">Media por rollo; banda: 80 % de los modelos del rollo crítico.</p>
            <Relleno menos={LEY}>{(alto) => (
              <Grafica alto={alto} x={x} xDom={[2, 40]} yDom={[1e-4, 1]} yLog series={riesgo} xTitulo="saturación (h)" bandas={fuera}
                yFmt={(v) => (v >= 0.01 ? `${n(100 * v)} %` : `${n(100 * v, v >= 0.001 ? 1 : 2)} %`)}
                rango={{ y0: filas.map((f) => Math.max(f.evs[critico].p10, 1e-4)), y1: filas.map((f) => Math.max(f.evs[critico].p90, 1e-4)), color: CAL, opacidad: 0.14, borde: true }}
                reglas={[{ y: u, texto: `umbral ${pct(u)}`, lado: 'der' }, { x: receta.tSat }]} descripcion="Probabilidad de salir de especificación por rollo" />
            )}</Relleno>
          </section>
        </div>
      )}

      {sub === 'rollos' && (
        <div className="sub sub-rollos" data-sub="rollos">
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
            <div className="cab-tarjeta"><h3>Propiedades predichas</h3>
              <div className="mini-tabs">{rollos.map((r, i) => <button key={i} aria-pressed={i === k} onClick={() => setSel(i)}>{i + 1}</button>)}</div></div>
            <p className="desc">{nombre(k)} · área roja = probabilidad de salir de spec.</p>
            <Relleno max={3 * 190}>{(alto) => (
              <div className="densidades">{evs[k].props.map((pr) => (
                <div key={pr.clave}><div className="prop-cab"><span>{pr.nombre}</span><span className="mono">{n(pr.media, 1)} {pr.unidad}</span></div><Densidad pr={pr} alto={Math.max(56, Math.floor(alto / 3) - 26)} /></div>
              ))}</div>
            )}</Relleno>
          </section>
        </div>
      )}

      {sub === 'termico' && (
        <div className="sub sub-termico" data-sub="termico">
          <section className="tarjeta">
            <h3>Ciclo térmico</h3>
            <p className="desc">Rollo crítico en color; los demás puntos fríos en gris.</p>
            <Relleno menos={LEY}>{(alto) => (
              <Grafica alto={alto} x={Array.from(sc.tiempos)} xDom={[0, sc.tiempos[sc.nCuadros - 1]]} yDom={[0, 760]} series={ciclo} xTitulo="tiempo (h)" yTitulo="°C" cursorX={tVista} descripcion="Temperatura del gas y de los puntos frío y caliente" />
            )}</Relleno>
          </section>
          <section className="tarjeta">
            <h3>Dosis del punto frío</h3>
            <p className="desc">La línea punteada es la dosis que pide el rollo crítico.</p>
            <Relleno menos={LEY}>{(alto) => (
              <Grafica alto={alto} x={Array.from(sc.tiempos)} xDom={[0, sc.tiempos[sc.nCuadros - 1]]} yDom={[0, maxD]} series={dosis} xTitulo="tiempo (h)" yTitulo="h-eq" yFmt={(v) => n(v, maxD < 3 ? 1 : 0)} cursorX={tVista}
                reglas={[{ y: evs[critico].tReq, texto: `requerida ${n(evs[critico].tReq, 2)} h-eq` }]} descripcion="Dosis acumulada en el punto frío de cada rollo" />
            )}</Relleno>
          </section>
          <FichasTermo rollos={rollos} sims={sims} evs={evs} critico={critico} receta={receta} hCaras={res.hCaras} gasNombre={res.gas} />
        </div>
      )}

      {sub === 'tablas' && (
        <div className="sub sub-tablas" data-sub="tablas">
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
      <p className="pie-tablero">Propiedades: modelo de demostración (JMAK); se reemplaza por los BART entrenados. Motor térmico r–z por volúmenes finitos.</p>
    </div>
  );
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
