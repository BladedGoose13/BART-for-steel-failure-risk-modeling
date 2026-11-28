// Interfaz común de conectores (simulado, OPC UA, MQTT Sparkplug B, PI Web API...).
// Un conector SOLO LEE. Entrega al gateway:
//   · lecturas normalizadas  { base, variable, valor, calidad: 'good'|'uncertain'|'bad', t }   (t en ms epoch)
//   · eventos de ciclo       { base, t, evento, ciclo, receta, carga, fase, horno }
// Los conectores reales traducen sus tags con ../mapeo.js antes de llamar a emitirLectura().

export const CALIDADES = ['good', 'uncertain', 'bad'];

export class ConectorBase {
  constructor() { this._lecturas = []; this._eventos = []; this._estadosBase = []; this.conectado = false; }

  async conectar() { this.conectado = true; }
  async desconectar() { this.conectado = false; }

  // cb(lectura) por cada lectura normalizada. Devuelve la función para cancelar.
  alRecibir(cb) { this._lecturas.push(cb); return () => { this._lecturas = this._lecturas.filter((f) => f !== cb); }; }
  // cb(evento) por cada evento de ciclo.
  alEvento(cb) { this._eventos.push(cb); return () => { this._eventos = this._eventos.filter((f) => f !== cb); }; }

  // cb({ base, fase, horno?, gas?, t? }): cambio de contexto de una base SIN evento nuevo (p. ej. el estado reconstruido
  // de un nacimiento Sparkplug): el gateway se lo pasa al normalizador pero no publica un evento `ciclo`.
  alEstadoBase(cb) { this._estadosBase.push(cb); return () => { this._estadosBase = this._estadosBase.filter((f) => f !== cb); }; }

  // Lo llama el gateway en cada paso; los conectores por sondeo/simulados lo implementan.
  sondear() {}
  // [{ base, horno, nave?, ciclo: {...} | null }] para el estado_inicial.
  bases() { return []; }
  // Estimaciones del gemelo, si el conector las produce: [{ base, t, rollos: [...] }]
  estimaciones() { return []; }

  emitirLectura(l) {
    if (!CALIDADES.includes(l.calidad)) throw new Error(`calidad inválida: ${l.calidad}`);
    for (const cb of this._lecturas) cb(l);
  }
  emitirEvento(e) { for (const cb of this._eventos) cb(e); }
  emitirEstadoBase(e) { for (const cb of this._estadosBase) cb(e); }
}
