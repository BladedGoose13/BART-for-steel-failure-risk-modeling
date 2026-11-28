import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { montar, avanzar } from '../util/ayuda.js';
import { crearServidor } from '../src/servidor.js';

function cliente(puerto) {
  const ws = new WebSocket(`ws://127.0.0.1:${puerto}`);
  const recibidos = [], espera = [];
  ws.on('message', (d) => { const m = JSON.parse(d.toString()); recibidos.push(m); espera.splice(0).forEach((f) => f()); });
  const siguiente = async (pred = () => true, ms = 2000) => {
    const fin = Date.now() + ms;
    for (;;) {
      const i = recibidos.findIndex(pred);
      if (i >= 0) return recibidos.splice(i, 1)[0];
      if (Date.now() > fin) throw new Error('tiempo agotado esperando mensaje');
      await new Promise((ok) => { espera.push(ok); setTimeout(ok, 50); });
    }
  };
  return { ws, recibidos, siguiente, abierto: new Promise((ok, mal) => { ws.once('open', ok); ws.once('error', mal); }) };
}

test('servidor: estado_inicial al conectar y al reconectar, latido y mensajes entrantes ignorados', async () => {
  const m = montar({ nBases: 3 });
  await m.gateway.iniciar();
  const srv = crearServidor({ gateway: m.gateway, port: 0, host: '127.0.0.1' });
  const puerto = await srv.escuchar();
  try {
    avanzar(m, 10000);
    const a = cliente(puerto); await a.abierto;
    const e1 = await a.siguiente((x) => x.tipo === 'estado_inicial');
    assert.equal(e1.bases.length, 3);

    // el cliente intenta "escribir": se ignora, la conexión sigue y no hay respuesta ni cambios
    const antes = JSON.stringify(m.gateway.estadoInicial().bases.map((b) => b.valores));
    a.ws.send(JSON.stringify({ tipo: 'escribir', base: 'B01', variable: 'T_gas_sp', valor: 999 }));
    a.ws.send('basura que no es JSON');
    await new Promise((ok) => setTimeout(ok, 150));
    assert.equal(a.ws.readyState, WebSocket.OPEN);
    assert.equal(JSON.stringify(m.gateway.estadoInicial().bases.map((b) => b.valores)), antes);
    assert.equal(a.recibidos.filter((x) => x.tipo === 'estado_inicial').length, 0, 'no responde a mensajes entrantes');

    // latido por el socket
    avanzar(m, 6000, 1000);
    const l = await a.siguiente((x) => x.tipo === 'latido');
    assert.equal(l.tipo, 'latido');

    // reconexión: nuevo estado_inicial con la foto actual
    a.ws.close();
    const b = cliente(puerto); await b.abierto;
    const e2 = await b.siguiente((x) => x.tipo === 'estado_inicial');
    assert.equal(e2.bases.length, 3);
    assert.ok(e2.t > e1.t, 'foto más reciente');
    b.ws.close();
  } finally { await srv.cerrar(); }
});

test('servidor: hook de rutas y /salud', async () => {
  const m = montar({ nBases: 1 });
  await m.gateway.iniciar();
  const rutas = [(req, res) => { if (req.url === '/hola') { res.end('ok'); return true; } return false; }];
  const srv = crearServidor({ gateway: m.gateway, rutas, port: 0, host: '127.0.0.1' });
  const puerto = await srv.escuchar();
  try {
    assert.equal(await (await fetch(`http://127.0.0.1:${puerto}/hola`)).text(), 'ok');
    assert.equal((await (await fetch(`http://127.0.0.1:${puerto}/salud`)).json()).ok, true);
    assert.equal((await fetch(`http://127.0.0.1:${puerto}/nada`)).status, 404);
  } finally { await srv.cerrar(); }
});
