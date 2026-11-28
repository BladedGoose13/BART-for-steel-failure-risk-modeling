// Store en vivo fuera de React: recibe mensajes del contrato a cualquier ritmo y mantiene la foto por base.
// Compatible con useSyncExternalStore: suscribir(f) / foto(). La UI se avisa a lo más a `hzUI` (por defecto 2 Hz).

const MAX_SERIE = 7200 / 5 ;         // 2 h a una muestra cada 5 s (ejemplo)
const MAX_REGISTRO = 200;

export function crearStore({ hzUI = 2, maxSerie = MAX_SERIE } = {}) {
  let bases = {}, registro = [], alarmasActivas = new Map(), version = 0, fuente = null, pendiente = null, ultimo = 0;
  const subs = new Set();
  let cache = null;
  const avisar = () => { version++; cache = null; pendiente = null; ultimo = Date.now(); for (const f of subs) f(); };
  const programar = () => {
    if (pendiente) return;
    const espera = Math.max(0, 1000 / hzUI - (Date.now() - ultimo));
    pendiente = setTimeout(avisar, espera);
  };
  const base = (id) => (bases[id] ||= { base: id, valores: {}, serie: {}, ciclo: null, carga: [], receta: null, estimacion: null, alarmas: {}, fase: null });
  const alRecibir = (m) => {
    switch (m.tipo) {
      case 'estado_inicial':
        bases = {}; alarmasActivas = new Map();
        for (const b of m.bases) Object.assign(base(b.base), { horno: b.horno, nave: b.nave, ciclo: b.ciclo, valores: b.valores || {}, carga: b.carga || [], receta: b.receta || null, fase: b.fase || null });
        break;
      case 'muestras': {
        const b = base(m.base);
        for (const [k, o] of Object.entries(m.valores)) {
          b.valores[k] = { ...o, t: m.t };
          if (k === 'T_gas_pv') { const s = (b.serie[k] ||= []); s.push([m.t, o.v]); if (s.length > maxSerie) s.shift(); }
        }
        break;
      }
      case 'ciclo': {
        const b = base(m.base);
        b.ultimoEvento = m.evento; b.t_evento = m.t;
        if (m.ciclo) b.ciclo = m.ciclo;
        if (m.receta) b.receta = m.receta;
        if (m.carga) b.carga = m.carga;
        if (m.fase) b.fase = m.fase;
        registro.unshift({ t: m.t, base: m.base, tipo: 'evento', texto: m.evento });
        break;
      }
      case 'estimacion': base(m.base).estimacion = { t: m.t, rollos: m.rollos }; break;
      case 'alarma': {
        const b = base(m.base), clave = `${m.base}|${m.codigo}|${m.variable || ''}`;
        if (m.activa) { alarmasActivas.set(clave, m); b.alarmas[m.codigo] = m; } else { alarmasActivas.delete(clave); delete b.alarmas[m.codigo]; }
        registro.unshift({ t: m.t, base: m.base, tipo: 'alarma', texto: `${m.codigo} ${m.activa ? 'activa' : 'normalizada'}`, severidad: m.severidad, mensaje: m.mensaje });
        break;
      }
      default: return;   // latido: solo lo usa la fuente
    }
    if (registro.length > MAX_REGISTRO) registro.length = MAX_REGISTRO;
    programar();
  };
  let desuscribirFuente = null;
  return {
    alRecibir,
    suscribir(f) { subs.add(f); return () => subs.delete(f); },
    foto() { return cache ||= { version, bases, registro, alarmasActivas: [...alarmasActivas.values()], fuente: fuente ? { nombre: fuente.nombre, ...fuente.estado() } : null }; },
    // Para useSyncExternalStore: devuelve la misma referencia mientras no haya cambios
    version: () => version,
    conectarFuente(f) {
      this.desconectarFuente(); fuente = f; desuscribirFuente = f.suscribir(alRecibir); programar();
    },
    desconectarFuente() { if (desuscribirFuente) desuscribirFuente(); desuscribirFuente = null; if (fuente) fuente.desconectar(); fuente = null; },
    limpiar() { bases = {}; registro = []; alarmasActivas = new Map(); programar(); },
  };
}
export const store = crearStore();
