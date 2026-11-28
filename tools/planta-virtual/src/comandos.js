// Comandos en vivo por stdin de la planta virtual y análisis de banderas de falla.
import { TIPOS_FALLA, DESCRIPCION_FALLA } from './fisica.js';

// "B07:termopar_congelado" -> { base, tipo }
export function parsearFalla(texto) {
  const [base, tipo] = String(texto).split(':');
  if (!base || !tipo) throw new Error(`falla inválida "${texto}" (formato BASE:tipo, p. ej. B07:termopar_congelado)`);
  if (!TIPOS_FALLA.includes(tipo)) throw new Error(`falla desconocida "${tipo}" (válidas: ${TIPOS_FALLA.join(', ')})`);
  return { base: base.toUpperCase(), tipo };
}

export const AYUDA = `Comandos:
  falla <base> <tipo>      inyecta una falla (tipos: ${TIPOS_FALLA.join(', ')})
  limpiar <base> [tipo]    quita la falla (o todas las de la base)
  listar                   fallas activas, perfilador y estado de las bases
  detener <base>           DDEATH de la base y calidad mala en OPC UA
  iniciar <base>           la base vuelve a publicar (DBIRTH)
  perfilador <base|auto>   cambia la base del perfilador de termopares
  ayuda                    esta ayuda
  salir                    cierra limpio (NDEATH)`;

// Devuelve el texto de respuesta; 'salir' devuelve { salir: true }.
export async function ejecutarComando(linea, pv) {
  const [orden, a, b] = linea.trim().split(/\s+/);
  if (!orden) return '';
  const base = a?.toUpperCase();
  switch (orden.toLowerCase()) {
    case 'falla': {
      if (!a || !b) return 'uso: falla <base> <tipo>';
      pv.planta.inyectarFalla(base, b);
      return `falla ${b} activa en ${base}: ${DESCRIPCION_FALLA[b]}`;
    }
    case 'limpiar': {
      if (!a) return 'uso: limpiar <base> [tipo]';
      const n = pv.planta.limpiarFalla(base, b);
      return `${n} falla(s) quitada(s) en ${base}`;
    }
    case 'listar': {
      const f = pv.planta.listarFallas();
      const lineas = [f.length ? 'Fallas activas:' : 'Sin fallas activas.', ...f.map((x) => `  ${x.base}  ${x.tipo}`)];
      lineas.push(`Perfilador: ${pv.perfilador.base ?? 'sin base activa'}${pv.perfilador.baseFija ? ' (fija)' : ' (automático)'}`);
      lineas.push('Bases (fase): ' + pv.planta.nombres.map((x) => `${x}${pv.planta.detenida(x) ? '·detenida' : ''}=${pv.planta.fase(x)}`).join(' '));
      return lineas.join('\n');
    }
    case 'detener': if (!a) return 'uso: detener <base>'; await pv.detenerBase(base); return `${base} detenida`;
    case 'iniciar': if (!a) return 'uso: iniciar <base>'; await pv.iniciarBase(base); return `${base} iniciada`;
    case 'perfilador': {
      if (!a) return 'uso: perfilador <base|auto>';
      await pv.perfilador.cambiarBase(a.toLowerCase() === 'auto' ? null : base);
      return `perfilador en ${a.toLowerCase() === 'auto' ? 'automático' : base}`;
    }
    case 'ayuda': case 'help': return AYUDA;
    case 'salir': case 'exit': case 'quit': return { salir: true };
    default: return `comando desconocido: ${orden} (escribe "ayuda")`;
  }
}
