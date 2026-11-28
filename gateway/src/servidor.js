// Servidor HTTP + WebSocket (solo lectura). El http.Server es compartido para colgarle rutas REST
// (parte 3: GET /historial) mediante el hook `rutas`: lista de funciones (req, res, ctx) => true si la atendieron.
// Los mensajes entrantes de los clientes se IGNORAN por completo: el gateway nunca escribe a PLC/SCADA.

import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

export function crearServidor({ gateway, rutas = [], host = process.env.GATEWAY_HOST || '127.0.0.1', port = Number(process.env.GATEWAY_PORT ?? 8787) } = {}) {
  const ctx = { gateway, almacen: gateway.almacen };
  const http = createServer(async (req, res) => {
    try {
      for (const ruta of rutas) if (await ruta(req, res, ctx)) return;
    } catch (e) {
      res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'error interno' })); return;
    }
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/salud') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, clientes: wss.clients.size, t: new Date(gateway.reloj.ahora()).toISOString() }));
    } else { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"no encontrado"}'); }
  });

  const wss = new WebSocketServer({ server: http, maxPayload: 4096 });
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify(gateway.estadoInicial()));
    ws.on('message', () => { /* solo lectura: se ignora todo lo que mande el cliente */ });
    ws.on('error', () => {});
  });
  const desuscribir = gateway.suscribir((msg) => {
    const texto = JSON.stringify(msg);
    for (const c of wss.clients) if (c.readyState === 1 && c.bufferedAmount < 1e6) c.send(texto);
  });

  return {
    http, wss,
    escuchar: () => new Promise((ok, mal) => { http.once('error', mal); http.listen(port, host, () => ok(http.address().port)); }),
    cerrar: () => new Promise((ok) => {
      desuscribir();
      for (const c of wss.clients) c.terminate();
      wss.close(() => http.close(() => ok()));
    }),
  };
}
