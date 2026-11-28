// Paneles de solo lectura del Horno 3D en modo en vivo: la carga, la receta y el rollo de una base de la planta.
// Todo sale del store en vivo (src/vivo.js); aquí no se edita nada y no se toca el estado del simulador.
import { n } from './ui.jsx';
import { nombreHorno } from './datos/tabla.js';
import { SECTORES } from './model.js';
import { nombreRollo } from './furnace.js';
import { Dosis, Riesgo, Fase, Accion, hora } from './planta.jsx';
import { posicionDeId } from './vivo.js';

const num = (v, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : n(v, d));
const EJEMPLO = 'Datos simulados de ejemplo: no son de Ternium';

// Cabecera común de las tres pestañas: base, fase y lo medido ahora
export function CabVivo({ bv, ejemplo }) {
  const f = bv.f;
  // El gateway no manda el plan del ciclo (inicio de la carga): sin él se muestra el tiempo de proceso de su gemelo
  // (desde el inicio del calentamiento, en tiempo de planta)
  const porGemelo = f.tCiclo === null && bv.tFuente === 'gemelo';
  return (
    <div className="vivo-cab">
      <h3 className="hp-titulo"><span className="mono">{bv.id}</span><Fase f={f.fase} />{ejemplo && <em className="badge naranja" title={EJEMPLO}>ejemplo</em>}</h3>
      <dl className="vivo-med">
        {porGemelo
          ? <div title="Horas desde el inicio del calentamiento, según el gemelo del gateway (el gateway no manda el inicio del ciclo)"><dt>t proceso</dt><dd className="mono">{num(bv.tProc, 1)}<small>h</small></dd></div>
          : <div><dt>t ciclo</dt><dd className="mono">{num(f.tCiclo, 1)}<small>h</small></dd></div>}
        <div><dt>T gas PV / SP</dt><dd className="mono">{num(f.pv, 0)}<small> / {num(f.sp, 0)} °C</small></dd></div>
        <div><dt>T frío est.</dt><dd className="mono">{num(f.tFrio, 0)}<small>°C</small></dd></div>
      </dl>
    </div>
  );
}

// Rollos de arriba hacia abajo, como en el horno; elegir uno lo enfoca en el visor
export function ListaVivo({ bv, sel, elegir }) {
  const rs = bv.rollos, fila = (r) => bv.f.rollos.find((x) => x.posicion === r.posicion);
  return (
    <div className="elegir-rollo vivo-lista">
      {!rs.length && <p className="tenue">Esta base no tiene carga registrada.</p>}
      {[...rs].reverse().map((r) => (
        <button key={r.id} className={`opcion-rollo ${sel === r.id ? 'sel' : ''}`} data-id={r.id} data-posicion={r.posicion} aria-pressed={sel === r.id} onClick={() => elegir(sel === r.id ? null : r.id)}>
          <b className="mono">{r.posicion}</b><span>{nombreRollo(r)}</span><Dosis m={fila(r)?.margen} />
        </button>
      ))}
    </div>
  );
}

export function RecetaVivo({ bv, ejemplo }) {
  const b = bv.f.b, r = bv.receta;
  return (
    <dl className="vivo-datos">
      <div><dt>Horno</dt><dd>{nombreHorno(bv.f.horno)}{ejemplo && <em className="badge naranja" title={EJEMPLO}>ejemplo</em>}</dd></div>
      <div><dt>Nave</dt><dd>{bv.f.nave}</dd></div>
      <div><dt>Temperatura de saturación</dt><dd className="mono">{r ? `${n(r.Tsat)} °C` : '—'}</dd></div>
      <div><dt>Tiempo de saturación</dt><dd className="mono">{r ? `${n(r.tSat, Number.isInteger(r.tSat) ? 0 : 1)} h` : '—'}</dd></div>
      <div><dt>Fin de saturación</dt><dd className="mono">{hora(bv.f.finSat, bv.tRef)}</dd></div>
      <div><dt>Ciclo</dt><dd className="mono">{b.ciclo || '—'}</dd></div>
      <p className="tenue vivo-nota">Solo lectura: la receta la fija la planta. El resto del ciclo se proyecta con esta receta.</p>
    </dl>
  );
}

export function RolloVivo({ bv, sel }) {
  const pos = posicionDeId(sel), f = bv.f, r = f.rollos.find((x) => x.posicion === pos);
  if (!r) return null;
  return (
    <div className="vivo-rollo">
      <h3 className="hp-titulo">Pos. {r.posicion} · {nombreRollo(r)}</h3>
      <dl className="vivo-datos">
        <div><dt>Rollo</dt><dd className="mono">{r.rollo}</dd></div>
        <div><dt>Destino</dt><dd>{SECTORES[r.destino]?.nombre || r.destino}</dd></div>
        <div><dt>Peso · reducción</dt><dd className="mono">{num(r.peso, 1)} t · {num(r.reduccion)} %</dd></div>
        <div><dt>T frío est.</dt><dd className="mono">{num(r.est?.T_frio, 0)} °C</dd></div>
        <div><dt>Dosis / requerida</dt><dd><Dosis m={r.margen} /></dd></div>
        <div><dt>ETA dosis</dt><dd className="mono">{r.margen >= 1 ? 'lograda' : hora(r.est?.eta_dosis ? Date.parse(r.est.eta_dosis) : null, bv.tRef)}</dd></div>
        <div><dt>P(fuera)</dt><dd><span className={f.post ? '' : 'previo'}><Riesgo est={r.est} umbral={r.umbral} /></span></dd></div>
        <div><dt>Decisión</dt><dd>{f.post && r.dec ? <Accion a={{ texto: r.dec.texto, nivel: r.dec.nivel }} /> : <span className="tenue">al enfriar</span>}</dd></div>
      </dl>
    </div>
  );
}
