// Servidores del gateway (solo lectura hacia la planta). Son DOS, en puertos distintos (config/puertos.json):
//   · WebSocket hacia la app, puerto `websocket` (8787): crearServidor({ gateway })           -> estado_inicial, muestras, ...
//   · HTTP de ingesta e historial, puerto `ingesta` (8788): crearServidorHttp({ gateway, rutas }) -> POST /ingesta, GET /historial
// Los dos aceptan el hook `rutas`: lista de funciones (req, res, ctx) => true si ya atendieron la petición, y atienden
// GET /salud. Los mensajes entrantes de los clientes WebSocket se IGNORAN por completo: el gateway nunca escribe a PLC/SCADA.

import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { resolverPuertos } from './puertos.js';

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

  let desuscribir = () => {};
  if (websocket) {
    wss = new WebSocketServer({ server: http, maxPayload: 4096 });
    wss.on('connection', (ws) => {
      ws.send(JSON.stringify(gateway.estadoInicial()));
      ws.on('message', () => { /* solo lectura: se ignora todo lo que mande el cliente */ });
      ws.on('error', () => {});
    });
    desuscribir = gateway.suscribir((msg) => {
      const texto = JSON.stringify(msg);
      for (const c of wss.clients) if (c.readyState === 1 && c.bufferedAmount < 1e6) c.send(texto);
    });
  }

  return {
    http, wss,
    escuchar: () => new Promise((ok, mal) => { http.once('error', mal); http.listen(port, host, () => ok(http.address().port)); }),
    cerrar: () => new Promise((ok) => {
      desuscribir();
      for (const c of wss?.clients ?? []) c.terminate();
      const cerrarHttp = () => { http.close(() => ok()); http.closeAllConnections?.(); };
      if (wss) wss.close(cerrarHttp); else cerrarHttp();
    }),
  };
}

// Servidor HTTP sin WebSocket: POST /ingesta y GET /historial (puerto `ingesta`, 8788 por defecto)
export function crearServidorHttp({ port = resolverPuertos().ingesta, ...opciones } = {}) {
  return crearServidor({ ...opciones, port, websocket: false });
}
