// Dashboard: t* con su incertidumbre, costo, riesgo por rollo, propiedades predichas y tablas.
import { SECTORES, umbral, decision, COSTOS } from './model.js';
import { termofisicas, geometria } from './engine.js';
import { nombreRollo } from './furnace.js';
import { Grafica, Histograma, Densidad } from './charts.jsx';
import { n, hrs, pct, rangoPct, Icono } from './ui.jsx';
const { useState } = React;

const GRIS = '#5f676a', FRIO = '#2394c4', CAL = '#e06a00';
const limTxt = (lo, hi, u) => [Number.isFinite(lo) && `≥ ${lo}`, Number.isFinite(hi) && `≤ ${hi}`].filter(Boolean).join(' · ') || 'libre';
const posLog = (v) => `${((Math.log10(Math.max(v, 1e-4)) + 4) / 4) * 100}%`;

export function Tablero({ res, receta, costos, setCostos, aplicar, exportar, tVista, ocupado }) {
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

  return (
    <div className={`tablero ${ocupado ? 'ocupado' : ''}`}>
      <div className="filtros">
        <span className="etiqueta">Receta {n(receta.Tsat)} °C · {hrs(receta.tSat)} h</span>
        <label className="num">Hora de horno<input type="number" min="1" max="60" value={costos.hora} onChange={(e) => setCostos((c) => ({ ...c, hora: +e.target.value || 1 }))} /><em>pr</em></label>
        <label className="num">Re-recocer un rollo<input type="number" min="5" max="300" value={costos.interno} onChange={(e) => setCostos((c) => ({ ...c, interno: +e.target.value || 5 }))} /><em>pr</em></label>
        <span className="tenue">pr = costo de una prueba de tensión · costos de ejemplo</span>
        <span className="espacio" />
        <button className="boton" onClick={exportar}><Icono.bajar t={14} />CSV</button>
      </div>

      <div className="cuadricula">
        <section className="tarjeta t4">
          <h3>Tiempo de saturación óptimo</h3>
          <div className="heroe"><b>{hrs(opt.t)}</b><small>h</small></div>
          <p className="desc">80 % de los modelos plausibles: <span className="mono">{hrs(tP10)}–{hrs(tP90)} h</span>{Math.abs(dt) >= 0.25 && <> · {dt > 0 ? '−' : '+'}{hrs(Math.abs(dt))} h vs. receta{ahorro > 0.5 && <>, ahorra {n(ahorro)} pr</>}</>}</p>
          {!ventana && <p className="alerta">Ningún tiempo deja la carga dentro del historial de datos: sube la temperatura o cambia de horno.</p>}
          <Histograma valores={tDraws} dom={[Math.max(2, Math.min(...tDraws, opt.t, receta.tSat) - 1.5), Math.min(40, Math.max(...tDraws, opt.t, receta.tSat) + 1.5)]} paso={0.5} color={CAL} rango={[tP10, tP90]} fmt={(v) => `${hrs(v)} h`}
            marcas={[{ x: opt.t, color: '#ff9900', texto: 't*' }, ...(Math.abs(dt) >= 0.25 ? [{ x: receta.tSat, guiones: true, texto: 'receta', izq: receta.tSat < opt.t }] : [])]} descripcion="Distribución del tiempo óptimo" />
          <button className="boton primario" onClick={aplicar} disabled={Math.abs(dt) < 0.25}>Aplicar t* a la receta</button>
        </section>
        <section className="tarjeta t4">
          <h3>Costo de la carga</h3>
          <p className="desc">Horno contra pruebas y reclamos; t* es el mínimo.</p>
          <Grafica alto={220} x={x} xDom={[2, 40]} yDom={[0, Math.max(...filas.filter((f) => f.t <= opt.t * 1.8).map((f) => f.total)) * 1.08]} xTitulo="saturación (h)" yTitulo="pr" bandas={fuera}
            series={[{ nombre: 'Horno', color: FRIO, y: filas.map((f) => f.horno) }, { nombre: 'Pruebas y reclamos', color: '#7d8487', guiones: '5 4', y: filas.map((f) => f.calidad) }, { nombre: 'Total', color: CAL, grosor: 2.5, y: filas.map((f) => f.total) }]}
            reglas={[{ x: receta.tSat, texto: 'receta' }]} marcas={[{ x: opt.t, y: opt.total, color: '#ff9900', texto: `t* ${hrs(opt.t)} h` }]} descripcion="Costo por tiempo de saturación" />
        </section>
        <section className="tarjeta t4">
          <h3>Probabilidad de salir de spec</h3>
          <p className="desc">Media por rollo; banda: 80 % de los modelos del rollo crítico.</p>
          <Grafica alto={220} x={x} xDom={[2, 40]} yDom={[1e-4, 1]} yLog series={riesgo} xTitulo="saturación (h)" bandas={fuera}
            yFmt={(v) => (v >= 0.01 ? `${n(100 * v)} %` : `${n(100 * v, v >= 0.001 ? 1 : 2)} %`)}
            rango={{ y0: filas.map((f) => Math.max(f.evs[critico].p10, 1e-4)), y1: filas.map((f) => Math.max(f.evs[critico].p90, 1e-4)), color: CAL, opacidad: 0.14, borde: true }}
            reglas={[{ y: u, texto: `umbral ${pct(u)}`, lado: 'der' }, { x: receta.tSat }]} descripcion="Probabilidad de salir de especificación por rollo" />
        </section>

        <section className="tarjeta t6">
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
        <section className="tarjeta t6">
          <div className="cab-tarjeta"><h3>Propiedades predichas</h3>
            <div className="mini-tabs">{rollos.map((r, i) => <button key={i} aria-pressed={i === k} onClick={() => setSel(i)}>{i + 1}</button>)}</div></div>
          <p className="desc">{nombre(k)} · área roja = probabilidad de salir de spec.</p>
          <div className="densidades">{evs[k].props.map((pr) => (
            <div key={pr.clave}><div className="prop-cab"><span>{pr.nombre}</span><span className="mono">{n(pr.media, 1)} {pr.unidad}</span></div><Densidad pr={pr} alto={64} /></div>
          ))}</div>
        </section>

        <section className="tarjeta t6">
          <h3>Ciclo térmico</h3>
          <p className="desc">Rollo crítico en color; los demás puntos fríos en gris.</p>
          <Grafica alto={210} x={Array.from(sc.tiempos)} xDom={[0, sc.tiempos[sc.nCuadros - 1]]} yDom={[0, 760]} series={ciclo} xTitulo="tiempo (h)" yTitulo="°C" cursorX={tVista} descripcion="Temperatura del gas y de los puntos frío y caliente" />
        </section>
        <section className="tarjeta t6">
          <h3>Dosis del punto frío</h3>
          <p className="desc">La línea punteada es la dosis que pide el rollo crítico.</p>
          <Grafica alto={210} x={Array.from(sc.tiempos)} xDom={[0, sc.tiempos[sc.nCuadros - 1]]} yDom={[0, maxD]} series={dosis} xTitulo="tiempo (h)" yTitulo="h-eq" yFmt={(v) => n(v, maxD < 3 ? 1 : 0)} cursorX={tVista}
            reglas={[{ y: evs[critico].tReq, texto: `requerida ${n(evs[critico].tReq, 2)} h-eq` }]} descripcion="Dosis acumulada en el punto frío de cada rollo" />
        </section>

        <section className="tarjeta t6">
          <h3>Propiedades mecánicas predichas</h3>
          <p className="desc">Mediana y rango del 80 % con la receta actual.</p>
          <TablaMecanica rollos={rollos} evs={evs} critico={critico} costos={costos} />
        </section>
        <section className="tarjeta t6">
          <h3>Parámetros termofísicos</h3>
          <p className="desc">Propiedades a la temperatura de saturación y respuesta del rollo.</p>
          <TablaTermo rollos={rollos} sims={sims} evs={evs} critico={critico} receta={receta} hCaras={res.hCaras} gasNombre={res.gas} />
        </section>
      </div>
      <p className="pie-tablero">Propiedades: modelo de demostración (JMAK); se reemplaza por los BART entrenados. Motor térmico r–z por volúmenes finitos.</p>
    </div>
  );
}

function Cabeza({ rollos, critico }) {
  return <thead><tr><th>Parámetro</th><th>Unidad</th>{rollos.map((r, i) => <th key={i} className={i === critico ? 'critico' : ''}>Pos. {i + 1}<small>{nombreRollo(r)}</small></th>)}</tr></thead>;
}
function TablaMecanica({ rollos, evs, critico, costos }) {
  const fila = (nombre, unidad, f) => <tr key={nombre}><td>{nombre}</td><td className="tenue">{unidad}</td>{evs.map((ev, i) => <td key={i} className={i === critico ? 'critico' : ''}>{f(ev, i)}</td>)}</tr>;
  const prop = (k) => (ev) => <><span className="mono">{n(ev.props[k].media, 1)}</span><small>{n(ev.props[k].p10, 0)}–{n(ev.props[k].p90, 0)}</small></>;
  return (
    <div className="tabla-envoltura"><table className="tabla">
      <Cabeza rollos={rollos} critico={critico} />
      <tbody>
        {fila('Cedencia', 'ksi', prop(0))}
        {fila('Resistencia', 'ksi', prop(1))}
        {fila('Elongación', '%', prop(2))}
        {fila('Relación cedencia/resistencia', '—', (ev) => <span className="mono">{n(ev.props[0].media / ev.props[1].media, 2)}</span>)}
        {fila('Recristalización', '%', (ev) => <span className="mono">{n(100 * ev.recristalizado)}</span>)}
        {fila('Spec del destino', '', (ev, i) => <small className="spec">{['C', 'R', 'E'].map((c, j) => `${c} ${limTxt(ev.props[j].lo, ev.props[j].hi)}`).filter((t) => !t.endsWith('libre')).join(' · ')}</small>)}
        {fila('P(fuera de spec)', '%', (ev) => <><span className="mono">{pct(ev.p)}</span><small>{rangoPct(ev.p10, ev.p90)}</small></>)}
        {fila('Decisión', '', (ev, i) => { const d = decision(ev, rollos[i].sector, costos); return <span className={`badge ${d.nivel === 'ok' ? 'verde' : d.nivel === 'aviso' ? 'ambar' : 'rojo'}`}>{d.texto}</span>; })}
      </tbody>
    </table></div>
  );
}
function TablaTermo({ rollos, sims, evs, critico, receta, hCaras, gasNombre }) {
  const tf = rollos.map((r) => termofisicas({ espesor: r.espesor, gas: gasNombre }, receta.Tsat - 30));
  const geo = rollos.map((r) => geometria(r));
  const fila = (nombre, unidad, f) => <tr key={nombre}><td>{nombre}</td><td className="tenue">{unidad}</td>{rollos.map((_, i) => <td key={i} className={i === critico ? 'critico' : ''}><span className="mono">{f(i)}</span></td>)}</tr>;
  return (
    <div className="tabla-envoltura"><table className="tabla">
      <Cabeza rollos={rollos} critico={critico} />
      <tbody>
        <tr className="grupo-fila"><td colSpan={2 + rollos.length}>Material y geometría</td></tr>
        {fila('Diámetro exterior / interior', 'm', (i) => `${n(2 * geo[i].Ro, 2)} / ${n(2 * geo[i].Ri, 2)}`)}
        {fila('Espiras', '—', (i) => n(geo[i].espiras))}
        {fila('Conductividad radial efectiva', 'W/m·K', (i) => n(tf[i].lr, 1))}
        {fila('Conductividad axial', 'W/m·K', (i) => n(tf[i].lz, 1))}
        {fila('Calor específico', 'J/kg·K', (i) => n(tf[i].cp))}
        {fila('Difusividad radial / axial', 'mm²/s', (i) => `${n(tf[i].ar * 1e6, 2)} / ${n(tf[i].az * 1e6, 1)}`)}
        {fila('h ojo / ext. / abajo / arriba', 'W/m²·K', (i) => hCaras[i].map((v) => n(v)).join(' / '))}
        <tr className="grupo-fila"><td colSpan={2 + rollos.length}>Respuesta con la receta</td></tr>
        {fila('Temperatura máx. del punto frío', '°C', (i) => n(sims[i].TmaxFrio))}
        {fila('Diferencia máx. dentro del rollo', '°C', (i) => n(sims[i].dTmax))}
        {fila('Dosis del punto frío', 'h-eq', (i) => n(sims[i].dosisFrio, 2))}
        {fila('Dosis requerida', 'h-eq', (i) => n(evs[i].tReq, 2))}
      </tbody>
    </table></div>
  );
}
