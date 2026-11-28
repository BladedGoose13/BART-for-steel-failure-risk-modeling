// Almacén de historial EN MEMORIA (anillo por base+variable). Interfaz estable para que la parte 3
// lo reemplace por TimescaleDB u otro sin tocar el resto: guardar(lectura) / consultar({ base, desde, hasta, variable, limite }).
// `origen` (p. ej. 'ingesta') se conserva solo en memoria; el almacén TimescaleDB no tiene esa columna.
// Las fechas (desde/hasta) pueden ser ms epoch o texto ISO. Devuelve { base, variable, t (ms), valor, calidad }.
// guardar() es síncrono en ambos almacenes (TimescaleDB solo encola y escribe por lotes).

const aMs = (x) => (x === undefined || x === null || x === '' ? undefined : typeof x === 'number' ? x : Date.parse(x));

export function crearAlmacenMemoria({ maxPorSerie = 20000 } = {}) {
  const series = new Map();   // `${base}|${variable}` -> [{ t, valor, calidad }]
  return {
    guardar(l) {
      const clave = `${l.base}|${l.variable}`;
      let s = series.get(clave);
      if (!s) { s = []; series.set(clave, s); }
      s.push(l.origen ? { t: l.t, valor: l.valor, calidad: l.calidad, origen: l.origen } : { t: l.t, valor: l.valor, calidad: l.calidad });
      if (s.length > maxPorSerie) s.splice(0, s.length - maxPorSerie);
    },
    consultar({ base, desde, hasta, variable, limite } = {}) {
      const d = aMs(desde) ?? -Infinity, h = aMs(hasta) ?? Infinity, salida = [];
      for (const [clave, s] of series) {
        const [b, v] = clave.split('|');
        if ((base && b !== base) || (variable && v !== variable)) continue;
        for (const x of s) if (x.t >= d && x.t <= h) salida.push({ base: b, variable: v, ...x });
      }
      salida.sort((a, b) => a.t - b.t);
      return limite ? salida.slice(-limite) : salida;   // limite: los `limite` puntos más recientes, en orden cronológico
    },
  };
}
