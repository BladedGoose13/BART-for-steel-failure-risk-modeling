// FuenteDemo: 24 bases simuladas en un Web Worker (datos de EJEMPLO, semilla fija). Ver generadorDemo.js.
// Fuera del navegador (o sin Worker) corre en el mismo hilo con un temporizador.
import { FuenteBase } from './fuente.js';
import { crearGenerador } from './generadorDemo.js';

export class FuenteDemo extends FuenteBase {
  constructor({ velocidad = 1, semilla = 2026, nBases = 24, idScript = 'workerDemo' } = {}) {
    super('demo');
    Object.assign(this, { velocidad, opciones: { semilla, nBases }, idScript });
    this._w = null; this._timer = null;
  }
  _lote(lote) { for (const m of lote) this.emitir(m); this._poner({ conectado: true, latenciaMs: 0 }); }
  async conectar() {
    this.desconectar();
    const el = typeof document !== 'undefined' && document.getElementById(this.idScript);
    if (el && typeof Worker !== 'undefined') {
      this._w = new Worker(URL.createObjectURL(new Blob([el.textContent], { type: 'text/javascript' })));
      this._w.onmessage = (e) => this._lote(e.data.lote);
      this._w.onerror = (e) => this._poner({ error: String(e.message || e) });
      this._w.postMessage({ cmd: 'iniciar', opciones: this.opciones, velocidad: this.velocidad });
    } else {   // sin Worker: mismo hilo
      this._gen = crearGenerador(this.opciones);
      this._lote([this._gen.estadoInicial()]);
      this._timer = setInterval(() => this._lote(this._gen.avanzar(this.velocidad)), 1000);
    }
    this._poner({ conectado: true, error: undefined });
  }
  inyectar(base, falla) { if (this._w) this._w.postMessage({ cmd: 'inyectar', base, falla }); else this._gen?.inyectar(base, falla); }
  ponerVelocidad(v) { this.velocidad = v; this._w?.postMessage({ cmd: 'velocidad', velocidad: v }); }
  desconectar() {
    if (this._w) { this._w.postMessage({ cmd: 'detener' }); this._w.terminate(); this._w = null; }
    clearInterval(this._timer); this._timer = null;
    super.desconectar();
  }
}
