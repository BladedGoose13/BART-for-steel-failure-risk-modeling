// Servidores del gateway (solo lectura hacia la planta). Son DOS, en puertos distintos (config/puertos.json):
//   · WebSocket hacia la app, puerto `websocket` (8787): crearServidor({ gateway })           -> estado_inicial, muestras, ...
//   · HTTP de ingesta e historial, puerto `ingesta` (8788): crearServidorHttp({ gateway, rutas }) -> POST /ingesta, GET /historial
// Los dos aceptan el hook `rutas`: lista de funciones (req, res, ctx) => true si ya atendieron la petición, y atienden
// GET /salud. De los clientes WebSocket solo se atiende `{ "tipo": "ver", "base": "B07" | null }`: qué base observa la app,
// para mandarle el campo del gemelo (mensaje `campo`) de esa base y de ninguna otra. No toca la planta ni el estado del
// gateway; cualquier otro mensaje se ignora. El gateway nunca escribe a PLC/SCADA.

import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { resolverPuertos } from './puertos.js';
import { CAMPO } from '../../src/campovivo.js';

const MAX_VER = 256;          // bytes de un mensaje `ver`
const ESPERA_VER_MS = 150;    // cambios de base seguidos se juntan en uno
const MAX_BUFFER = 1e6;       // con más de 1 MB pendiente al cliente no se le manda nada más

// Lee un mensaje `ver`: la base (texto) o null si deja de observar; undefined si no es un `ver` válido (se ignora)
export function leerVer(datos, esBinario, conoceBase = () => true) {
  if (esBinario || !datos || datos.length > MAX_VER) return undefined;
  let m; try { m = JSON.parse(datos.toString()); } catch { return undefined; }
  if (!m || m.tipo !== 'ver') return undefined;
  if (m.base === null) return null;
  return typeof m.base === 'string' && /^[\w.-]{1,32}$/.test(m.base) && conoceBase(m.base) ? m.base : undefined;
}

export function crearServidor({
  gateway, rutas = [], host = process.env.GATEWAY_HOST || '127.0.0.1', port = resolverPuertos().websocket, websocket = true,
} = {}) {
  const ctx = { gateway, almacen: gateway.almacen };
  let wss = null;
  const http = createServer(async (req, res) => {
    try {
      for (const ruta of rutas) if (await ruta(req, res, ctx)) return;
    } catch (e) {
      res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'error interno' })); return;
    }
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/salud') {
      res.writeHead(200, { 'content-type': 'application/json' });
      const estado = gateway.conector.estado?.();
      res.end(JSON.stringify({ ok: true, ...(wss ? { clientes: wss.clients.size } : {}), ...(estado ? { fuentes: estado } : {}), t: new Date(gateway.reloj.ahora()).toISOString() }));
    } else { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"no encontrado"}'); }
  });

  // Campo del gemelo a un cliente que observa una base. historia: todos los cuadros (al empezar a observarla o al cambiar
  // de ciclo); si no, solo el último y a lo más uno por CAMPO.minIntervaloMs.
  const enviarCampo = (ws, historia) => {
    if (!ws.ver || ws.readyState !== 1 || ws.bufferedAmount >= MAX_BUFFER) return;
    const ahora = Date.now();
    if (!historia && ahora - ws.campoT < CAMPO.minIntervaloMs) return;
    let msg = gateway.campo(ws.ver, { historia });
    if (msg && !msg.historia && msg.ciclo !== ws.cicloEnviado) msg = gateway.campo(ws.ver, { historia: true });
    if (!msg) return;
    ws.send(JSON.stringify(msg)); ws.campoT = ahora; ws.cicloEnviado = msg.ciclo;
    if (msg.historia) ws.historiaT = ahora;
  };

  let desuscribir = () => {};
  if (websocket) {
    wss = new WebSocketServer({ server: http, maxPayload: 4096 });
    wss.on('connection', (ws) => {
      Object.assign(ws, { ver: null, campoT: 0, historiaT: 0, cicloEnviado: null, tVer: null });
      ws.send(JSON.stringify(gateway.estadoInicial()));
      ws.on('message', (datos, esBinario) => {
        const base = leerVer(datos, esBinario, (b) => gateway.conoceBase(b));
        if (base === undefined) return;   // solo lectura: todo lo que no sea un `ver` válido se ignora
        ws.ver = base; ws.cicloEnviado = null; clearTimeout(ws.tVer);
        if (base) ws.tVer = setTimeout(() => enviarCampo(ws, true), Math.max(ESPERA_VER_MS, CAMPO.minIntervaloMs - (Date.now() - ws.historiaT)));
      });
      ws.on('close', () => clearTimeout(ws.tVer));
      ws.on('error', () => {});
    });
    const sinCampo = gateway.suscribir((msg) => {
      const texto = JSON.stringify(msg);
      for (const c of wss.clients) if (c.readyState === 1 && c.bufferedAmount < MAX_BUFFER) c.send(texto);
    });
    const sinCampos = gateway.suscribirCampos ? gateway.suscribirCampos((bases) => {
      for (const c of wss.clients) if (c.ver && bases.includes(c.ver)) enviarCampo(c, false);
    }) : () => {};
    desuscribir = () => { sinCampo(); sinCampos(); };
  }

  return {
    http, wss,
    escuchar: () => new Promise((ok, mal) => { http.once('error', mal); http.listen(port, host, () => ok(http.address().port)); }),
    cerrar: () => new Promise((ok) => {
      desuscribir();
      for (const c of wss?.clients ?? []) { clearTimeout(c.tVer); c.terminate(); }
      const cerrarHttp = () => { http.close(() => ok()); http.closeAllConnections?.(); };
      if (wss) wss.close(cerrarHttp); else cerrarHttp();
    }),
  };
}

// Servidor HTTP sin WebSocket: POST /ingesta y GET /historial (puerto `ingesta`, 8788 por defecto)
export function crearServidorHttp({ port = resolverPuertos().ingesta, ...opciones } = {}) {
  return crearServidor({ ...opciones, port, websocket: false });
}
