// POST /ingesta: ingesta HTTP para nodos simples por Wi-Fi (p. ej. un ESP32 con un termopar). Solo AGREGA lecturas al
// gateway (pasan por el mismo normalizador y almacén que las de los conectores, con origen `ingesta`); nunca escribe
// en PLC, SCADA ni historiador.
//
// Cuerpo JSON (un objeto o un arreglo de hasta 100):
//   { "base": "B07", "variable": "T_carga", "valor": 412.5, "t": "2026-11-28T09:00:05Z", "calidad": "good" }
//   `t` opcional: texto ISO 8601 o ms epoch (por defecto, la hora del gateway). `calidad` opcional: good | uncertain | bad.
//
// Respuestas (JSON, mensajes en español):
//   202 { aceptadas: n }                     400 JSON inválido o dato no válido (no se acepta NINGUNA del lote)
//   401 token faltante o incorrecto          405 método distinto de POST (Allow: POST)
//   413 cuerpo mayor al límite (16 KB)       415 Content-Type distinto de application/json
//
// Autenticación OPCIONAL: si GATEWAY_INGESTA_TOKEN está definida, exige `Authorization: Bearer <token>`. Sin la variable
// la ingesta queda ABIERTA: úsala solo en una red de confianza (el token va en texto claro: no hay TLS en el gateway).
// Nunca se escribe un token en el repositorio.

import { createHash, timingSafeEqual } from 'node:crypto';
import { VARIABLES_BOOLEANAS, VARIABLES_CANONICAS } from './reglas.js';
import { leerFecha } from './historial.js';

export const LIMITE_CUERPO = 16 * 1024;     // bytes
export const MAX_LECTURAS = 100;            // por petición
export const VENTANA_T = { futuroMs: 5 * 60 * 1000, pasadoMs: 24 * 3600 * 1000 };   // ejemplo: sello aceptado respecto a la hora del gateway

const CALIDADES = ['good', 'uncertain', 'bad'];
const CLAVES = new Set(['base', 'variable', 'valor', 't', 'calidad']);
const PATRON_BASE = /^B\d\d$/;

const json = (res, estado, cuerpo, cabeceras = {}) => {
  res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cabeceras });
  res.end(JSON.stringify(cuerpo));
};

const hash = (x) => createHash('sha256').update(String(x)).digest();
function tokenValido(cabecera, token) {
  const m = /^Bearer\s+(\S+)$/i.exec(cabecera || '');
  return Boolean(m) && timingSafeEqual(hash(m[1]), hash(token));
}

// Valida una lectura. Devuelve { error } o { lectura } lista para gateway.ingerir().
export function validarLectura(x, { conoceBase, ahora }) {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return { error: 'cada lectura debe ser un objeto JSON' };
  for (const k of Object.keys(x)) if (!CLAVES.has(k)) return { error: `campo desconocido: ${k}` };
  const { base, variable, valor, t, calidad } = x;
  if (typeof base !== 'string' || !PATRON_BASE.test(base)) return { error: 'base inválida (formato B07)' };
  if (!conoceBase(base)) return { error: `base desconocida: ${base}` };
  if (typeof variable !== 'string' || !VARIABLES_CANONICAS.includes(variable)) return { error: `variable fuera del esquema canónico: ${String(variable).slice(0, 40)}` };
  if (VARIABLES_BOOLEANAS.includes(variable)) {
    if (typeof valor !== 'boolean') return { error: `${variable} debe ser true o false` };
  } else if (typeof valor !== 'number' || !Number.isFinite(valor)) return { error: `valor de ${variable} debe ser un número finito` };

  let tMs = ahora;
  if (t !== undefined) {
    tMs = typeof t === 'number' ? (Number.isInteger(t) && t >= 0 ? t : null) : typeof t === 'string' ? leerFecha(t) : null;
    if (tMs === null || tMs === undefined) return { error: 't inválida (usa ISO 8601 o milisegundos epoch)' };
    if (tMs > ahora + VENTANA_T.futuroMs || tMs < ahora - VENTANA_T.pasadoMs) return { error: 't fuera de la ventana aceptada (5 min al futuro, 24 h al pasado)' };
  }
  if (calidad !== undefined && !CALIDADES.includes(calidad)) return { error: 'calidad inválida (good, uncertain o bad)' };
  return { lectura: { base, variable, valor, calidad: calidad ?? 'good', t: tMs } };
}

// Lee el cuerpo con tope de tamaño. Si se pasa, sigue vaciando (hasta 8x) para poder contestar 413 sin cortar al cliente.
function leerCuerpo(req, maximo) {
  return new Promise((ok, mal) => {
    const trozos = []; let total = 0, excedido = false;
    req.on('data', (d) => {
      total += d.length;
      if (total > maximo) {
        excedido = true; trozos.length = 0;
        if (total > 8 * maximo) { req.destroy(); ok({ excedido: true }); }
      } else if (!excedido) trozos.push(d);
    });
    req.on('end', () => ok(excedido ? { excedido: true } : { texto: Buffer.concat(trozos).toString('utf8') }));
    req.on('error', mal);
    req.on('close', () => { if (!req.complete) ok({ excedido: true }); });
  });
}

export function crearRutaIngesta({ token = process.env.GATEWAY_INGESTA_TOKEN, maxBytes = LIMITE_CUERPO, maxLecturas = MAX_LECTURAS } = {}) {
  return async (req, res, ctx) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ingesta') return false;

    if (req.method !== 'POST') {
      json(res, 405, { error: 'método no permitido; usa POST con un cuerpo JSON' }, { allow: 'POST' });
      req.resume();
      return true;
    }
    if (token && !tokenValido(req.headers.authorization, token)) {
      json(res, 401, { error: 'no autorizado: falta el token o es incorrecto' }, { 'www-authenticate': 'Bearer', connection: 'close' });
      req.resume();
      return true;
    }
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) {
      json(res, 415, { error: 'Content-Type debe ser application/json' }, { connection: 'close' });
      req.resume();
      return true;
    }
    const declarado = Number(req.headers['content-length']);
    if (Number.isFinite(declarado) && declarado > maxBytes) {
      json(res, 413, { error: `cuerpo demasiado grande (máximo ${maxBytes} bytes)` }, { connection: 'close' });
      req.resume();
      return true;
    }
    const cuerpo = await leerCuerpo(req, maxBytes);
    if (cuerpo.excedido) { json(res, 413, { error: `cuerpo demasiado grande (máximo ${maxBytes} bytes)` }, { connection: 'close' }); return true; }

    let datos;
    try { datos = JSON.parse(cuerpo.texto); } catch { json(res, 400, { error: 'el cuerpo no es JSON válido' }); return true; }
    const lista = Array.isArray(datos) ? datos : [datos];
    if (!lista.length) { json(res, 400, { error: 'el arreglo está vacío' }); return true; }
    if (lista.length > maxLecturas) { json(res, 400, { error: `demasiadas lecturas (máximo ${maxLecturas} por petición)` }); return true; }

    const gateway = ctx.gateway, ahora = gateway.reloj.ahora();
    const conoceBase = (b) => gateway.conoceBase(b);
    const lecturas = [];
    for (const [indice, x] of lista.entries()) {
      const v = validarLectura(x, { conoceBase, ahora });
      if (v.error) { json(res, 400, { error: v.error, indice }); return true; }   // todo o nada
      lecturas.push(v.lectura);
    }
    gateway.ingerir(lecturas);
    json(res, 202, { aceptadas: lecturas.length });
    return true;
  };
}
