// FuenteRepeticion: reproduce un CSV histórico (docs/08_datos.md §4) a velocidad ×1…×600.
//   t_iso,base,variable,valor,calidad
// Emite `muestras` (agrupadas por base y sello de tiempo) y, opcionalmente, el JSON del ciclo como `ciclo`/`estado_inicial`.
import { FuenteBase } from './fuente.js';

export function parsearCSV(texto) {
  const filas = [];
  for (const linea of texto.split(/\r?\n/)) {
    const s = linea.trim();
    if (!s || s.startsWith('#') || s.startsWith('t_iso')) continue;
    const [t, base, variable, valor, calidad = 'good'] = s.split(',').map((x) => x.trim());
    const v = Number(valor), ms = Date.parse(t);
    if (!base || !variable || Number.isNaN(v) || Number.isNaN(ms)) continue;
    filas.push({ ms, t, base, variable, v, q: calidad });
  }
  return filas.sort((a, b) => a.ms - b.ms);
}
// Agrupa filas con el mismo (t, base) en un mensaje `muestras`
export function agrupar(filas) {
  const out = [], idx = new Map();
  for (const f of filas) {
    const k = `${f.t}|${f.base}`;
    let m = idx.get(k);
    if (!m) { m = { ms: f.ms, msg: { tipo: 'muestras', base: f.base, t: f.t, valores: {} } }; idx.set(k, m); out.push(m); }
    m.msg.valores[f.variable] = { v: f.v, q: f.q };
  }
  return out;
}

export class FuenteRepeticion extends FuenteBase {
  constructor({ velocidad = 60, tickMs = 250, ciclo = null } = {}) {
    super('repeticion');
    Object.assign(this, { velocidad, tickMs, ciclo });
    this._lotes = []; this._i = 0; this._reloj = null; this._tSim = 0;
  }
  // opciones: { csv: string } | { filas }
  async conectar({ csv, filas } = {}) {
    this.desconectar();
    const f = filas || parsearCSV(csv || '');
    if (!f.length) { this._poner({ conectado: false, error: 'El CSV no tiene filas válidas' }); return; }
    this._lotes = agrupar(f); this._i = 0; this._tSim = this._lotes[0].ms;
    if (this.ciclo) this.emitir(this.ciclo.tipo ? this.ciclo : { tipo: 'ciclo', ...this.ciclo });
    this._poner({ conectado: true, error: undefined });
    this._reloj = setInterval(() => this.paso(), this.tickMs);
  }
  paso() {
    this._tSim += this.velocidad * this.tickMs;
    while (this._i < this._lotes.length && this._lotes[this._i].ms <= this._tSim) this.emitir(this._lotes[this._i++].msg);
    if (this._i >= this._lotes.length) { clearInterval(this._reloj); this._reloj = null; this._poner({ conectado: false, terminado: true }); }
  }
  ponerVelocidad(v) { this.velocidad = Math.min(600, Math.max(1, v)); }
  desconectar() { clearInterval(this._reloj); this._reloj = null; super.desconectar(); }
}
