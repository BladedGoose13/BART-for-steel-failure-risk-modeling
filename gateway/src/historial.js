// REST de historial (SOLO LECTURA): GET /historial?base=B07&desde=<ISO|ms>&hasta=<ISO|ms>&variable=T_gas_pv&limite=500
// Respuesta: { base, variable?, puntos: [{ t, variable, v, q, o? }] }   (o = origen, solo para lecturas de POST /ingesta)  (t en ISO, puntos en orden cronológico).
// Se registra en el servidor con el hook `rutas` (ver servidor.js). Cualquier método distinto de GET responde 405.
// CORS: solo si GATEWAY_CORS_ORIGEN tiene orígenes (lista separada por comas); sin la variable no se envía ninguna cabecera CORS.

import { iso } from './reloj.js';

export const LIMITE_DEFAULT = 1000;   // puntos si no se pide `limite`
export const LIMITE_MAXIMO = 5000;    // tope duro, aunque el cliente pida más

const IDENTIFICADOR = /^[\w.-]{1,64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

const json = (res, estado, cuerpo, cabeceras = {}) => {
  res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cabeceras });
  res.end(JSON.stringify(cuerpo));
};

// ms epoch (solo dígitos) o texto ISO. Devuelve undefined si no se pidió, null si es inválida.
export function leerFecha(texto) {
  if (texto === null) return undefined;
  if (/^\d{1,15}$/.test(texto)) return Number(texto);
  if (ISO.test(texto)) { const ms = Date.parse(texto); return Number.isNaN(ms) ? null : ms; }
  return null;
}

export function leerOrigenes(cadena = '') {
  return cadena.split(',').map((s) => s.trim()).filter(Boolean);
}

// Valida la consulta. Devuelve { error } o { parametros } listos para almacen.consultar().
export function validarConsulta(params) {
  const base = params.get('base');
  if (!base) return { error: 'falta el parámetro base' };
  if (!IDENTIFICADOR.test(base)) return { error: 'base inválida' };

  const variable = params.get('variable');
  if (variable !== null && !IDENTIFICADOR.test(variable)) return { error: 'variable inválida' };

  const desde = leerFecha(params.get('desde'));
  if (desde === null) return { error: 'fecha inválida en desde (usa ISO 8601 o milisegundos)' };
  const hasta = leerFecha(params.get('hasta'));
  if (hasta === null) return { error: 'fecha inválida en hasta (usa ISO 8601 o milisegundos)' };
  if (desde !== undefined && hasta !== undefined && desde > hasta) return { error: 'desde es posterior a hasta' };

  let limite = LIMITE_DEFAULT;
  const l = params.get('limite');
  if (l !== null) {
    if (!/^\d{1,6}$/.test(l) || Number(l) < 1) return { error: 'limite debe ser un entero positivo' };
    limite = Math.min(Number(l), LIMITE_MAXIMO);
  }
  return { parametros: { base, variable: variable ?? undefined, desde, hasta, limite } };
}

export function crearRutaHistorial({ cors = '' } = {}) {
  const origenes = leerOrigenes(cors);
  const cabecerasCors = (origen) => {
    if (!origenes.length) return {};
    const c = { vary: 'Origin' };
    if (origen && origenes.includes(origen)) c['access-control-allow-origin'] = origen;
    return c;
  };

  return async (req, res, ctx) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/historial') return false;
    const origen = req.headers.origin;

    if (req.method === 'OPTIONS' && origenes.length) {   // preflight CORS
      const c = cabecerasCors(origen);
      if (c['access-control-allow-origin']) { c['access-control-allow-methods'] = 'GET'; c['access-control-max-age'] = '600'; }
      res.writeHead(204, c); res.end();
      return true;
    }
    if (req.method !== 'GET') {
      json(res, 405, { error: 'método no permitido; el historial es de solo lectura' }, { allow: 'GET', ...cabecerasCors(origen) });
      return true;
    }

    const v = validarConsulta(url.searchParams);
    if (v.error) { json(res, 400, { error: v.error }, cabecerasCors(origen)); return true; }

    const { base, variable, desde, hasta, limite } = v.parametros;
    const filas = await ctx.almacen.consultar({ base, variable, desde, hasta, limite });
    const cuerpo = { base, ...(variable ? { variable } : {}), puntos: filas.map((f) => ({ t: iso(f.t), variable: f.variable, v: f.valor, q: f.calidad, ...(f.origen ? { o: f.origen } : {}) })) };
    json(res, 200, cuerpo, cabecerasCors(origen));
    return true;
  };
}
