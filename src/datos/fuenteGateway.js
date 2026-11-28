// FuenteGateway: WebSocket al gateway on-prem (solo lectura), con reconexión exponencial y latido.
// Al reconectar el gateway manda `estado_inicial` y el store se re-sincroniza. Sin URL configurada no hace nada.
// ver(base): avisa al gateway qué base observa la app (`{ tipo: 'ver', base }`, o base null para dejar de observar) para
// que le mande el campo del gemelo de esa base; se repite al reconectar. Es lo único que la app manda y no toca la planta.
import { FuenteBase } from './fuente.js';

export class FuenteGateway extends FuenteBase {
  constructor({ url = '', WS = typeof WebSocket !== 'undefined' ? WebSocket : null, latidoMs = 15000, esperaMinMs = 1000, esperaMaxMs = 30000 } = {}) {
    super('gateway');
    Object.assign(this, { url, WS, latidoMs, esperaMinMs, esperaMaxMs });
    this._ws = null; this._intentos = 0; this._quieto = true; this._tReco = null; this._tVigia = null; this._visto = 0; this._ver = null;
  }
  ver(base = null) {
    const b = typeof base === 'string' && base ? base : null;
    if (b === this._ver) return;
    this._ver = b; this._mandarVer();
  }
  _mandarVer() {
    const ws = this._ws;
    if (!ws || ws.readyState !== 1) return;   // al abrir se manda
    try { ws.send(JSON.stringify({ tipo: 'ver', base: this._ver })); } catch { /* se repite al reconectar */ }
  }
  async conectar(opciones = {}) {
    if (opciones.url) this.url = opciones.url;
    this._quieto = false;
    if (!this.url || !this.WS) { this._poner({ conectado: false, error: !this.url ? 'Falta la URL del gateway' : 'WebSocket no disponible' }); return; }
    this._abrir();
  }
  _abrir() {
    let ws;
    try { ws = new this.WS(this.url); } catch (e) { this._poner({ conectado: false, error: `URL inválida: ${e.message}` }); this._reintentar(); return; }
    this._ws = ws;
    ws.onopen = () => { this._intentos = 0; this._visto = Date.now(); this._poner({ conectado: true, error: undefined, intentos: 0, reintentoEn: null }); this._vigilar(); if (this._ver) this._mandarVer(); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      this._visto = Date.now();
      if (m.tipo === 'latido' || m.t) { const dt = Date.parse(m.t); if (m.tipo === 'latido' && dt) this._poner({ latenciaMs: Math.max(0, Date.now() - dt) }); }
      if (m.tipo === 'latido') { this._poner({ ultimoMensaje: m.t }); return; }
      this.emitir(m);
    };
    ws.onerror = () => this._poner({ error: 'Error de conexión con el gateway' });
    ws.onclose = () => { clearInterval(this._tVigia); this._poner({ conectado: false }); if (!this._quieto) this._reintentar(); };
  }
  _vigilar() {   // si no llega ni un latido en 2 periodos, se considera caído y se reabre
    clearInterval(this._tVigia);
    this._tVigia = setInterval(() => { if (Date.now() - this._visto > 2 * this.latidoMs) { this._poner({ error: 'Sin latido del gateway' }); try { this._ws?.close(); } catch {} } }, this.latidoMs / 2);
  }
  _reintentar() {
    clearTimeout(this._tReco);
    const espera = Math.min(this.esperaMaxMs, this.esperaMinMs * 2 ** this._intentos++);
    this._poner({ proximoIntentoMs: espera, intentos: this._intentos, reintentoEn: Date.now() + espera });
    this._tReco = setTimeout(() => { if (!this._quieto) this._abrir(); }, espera);
  }
  desconectar() {
    this._quieto = true; clearTimeout(this._tReco); clearInterval(this._tVigia);
    try { this._ws?.close(); } catch {} this._ws = null;
    super.desconectar();
  }
}
