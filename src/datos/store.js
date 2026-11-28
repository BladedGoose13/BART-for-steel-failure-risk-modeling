// Store en vivo fuera de React: recibe mensajes del contrato a cualquier ritmo y mantiene la foto por base.
// Compatible con useSyncExternalStore: suscribir(f) / foto(). La UI se avisa a lo más a `hzUI` (por defecto 2 Hz).
// El mensaje opcional `campo` (campo r–z del gemelo, src/campovivo.js) solo llega para la base que la app observa.
import { errorCampo, fusionarCampo } from '../campovivo.js';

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
  const base = (id) => (bases[id] ||= { base: id, valores: {}, serie: {}, serieEst: [], ciclo: null, carga: [], receta: null, plan: null, estimacion: null, campo: null, alarmas: {}, fase: null });
  const SERIES = ['T_gas_pv', 'T_gas_sp', 'T_campana_int'];   // variables con tendencia
  const alRecibir = (m) => {
    switch (m.tipo) {
      case 'estado_inicial':
        bases = {}; alarmasActivas = new Map();
        for (const b of m.bases) {
          // El gateway manda el ciclo como objeto { id, fase, receta, carga } (docs/02); la demo lo manda plano (ciclo = id)
          const c = b.ciclo && typeof b.ciclo === 'object' ? b.ciclo : null;
          Object.assign(base(b.base), { horno: b.horno, nave: b.nave, ciclo: c ? c.id : b.ciclo, valores: Object.fromEntries(Object.entries(b.valores || {}).map(([k, o]) => [k, { ...o, t: m.t }])), carga: b.carga || c?.carga || [], receta: b.receta || c?.receta || null, plan: b.plan || null, fase: b.fase || c?.fase || null });
          // Alarmas que ya estaban activas al conectar (el gateway las manda por base en `estado_inicial`)
          for (const a of b.alarmas || []) {
            const msg = { tipo: 'alarma', base: b.base, activa: true, t: a.t || m.t, codigo: a.codigo, severidad: a.severidad, variable: a.variable, mensaje: a.mensaje };
            alarmasActivas.set(`${b.base}|${a.codigo}|${a.variable || ''}`, msg); base(b.base).alarmas[a.codigo] = msg;
            const texto = `${a.codigo} activa`;
            if (!registro.some((r) => r.tipo === 'alarma' && r.base === b.base && r.texto === texto && r.t === msg.t && r.mensaje === a.mensaje)) registro.unshift({ t: msg.t, base: b.base, tipo: 'alarma', texto, severidad: a.severidad, mensaje: a.mensaje });
          }
        }
        break;
      case 'muestras': {
        const b = base(m.base);
        for (const [k, o] of Object.entries(m.valores)) {
          b.valores[k] = { ...o, t: m.t };
          if (SERIES.includes(k)) { const s = (b.serie[k] ||= []); s.push([m.t, o.v]); if (s.length > maxSerie) s.shift(); }
        }
        break;
      }
      case 'ciclo': {
        const b = base(m.base);
        b.ultimoEvento = m.evento; b.t_evento = m.t;
        if (m.ciclo && m.ciclo !== b.ciclo) { b.serieEst = []; b.estimacion = null; b.campo = null; }   // ciclo nuevo: otra carga
        if (m.ciclo) b.ciclo = m.ciclo;
        if (m.plan) b.plan = m.plan;
        if (m.receta) b.receta = m.receta;
        if (m.carga) b.carga = m.carga;
        if (m.fase) b.fase = m.fase;
        registro.unshift({ t: m.t, base: m.base, tipo: 'evento', texto: m.evento });
        break;
      }
      case 'estimacion': {
        const b = base(m.base);
        // Opcionales del gateway: t_proceso (h desde el inicio del calentamiento, tiempo de planta), degradada, causa, motivo, factor_h
        b.estimacion = { t: m.t, rollos: m.rollos, t_proceso: Number.isFinite(m.t_proceso) ? m.t_proceso : null,
          degradada: m.degradada === true, causa: m.causa ?? null, motivo: m.motivo ?? null, factor_h: Number.isFinite(m.factor_h) ? m.factor_h : null };
        b.serieEst.push([m.t, m.rollos.map((r) => [r.T_frio, r.dosis_req > 0 ? r.dosis / r.dosis_req : null])]);
        if (b.serieEst.length > maxSerie) b.serieEst.shift();
        break;
      }
      case 'alarma': {
        const b = base(m.base), clave = `${m.base}|${m.codigo}|${m.variable || ''}`;
        if (m.activa) { alarmasActivas.set(clave, m); b.alarmas[m.codigo] = m; } else { alarmasActivas.delete(clave); delete b.alarmas[m.codigo]; }
        registro.unshift({ t: m.t, base: m.base, tipo: 'alarma', texto: `${m.codigo} ${m.activa ? 'activa' : 'normalizada'}`, severidad: m.severidad, mensaje: m.mensaje });
        break;
      }
      case 'campo': {
        if (errorCampo(m)) return;   // fuera del contrato (forma o límites): se descarta
        const b = base(m.base);
        b.campo = fusionarCampo(b.campo, m, Date.now());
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
    // La app dejó de observar una base: su campo ya no se actualizará, así que se descarta (menos la base `salvo`)
    soltarCampos(salvo = null) { let hubo = false; for (const b of Object.values(bases)) if (b.campo && b.base !== salvo) { b.campo = null; hubo = true; } if (hubo) programar(); },
  };
}
export const store = crearStore();
