import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarLectura } from '../src/ingesta.js';
import { leerPuertos } from '../src/puertos.js';

const ino = readFileSync(new URL('../ejemplos/esp32_termopar/esp32_termopar.ino', import.meta.url), 'utf8');

test('ejemplo ESP32: marcadores CAMBIAR_*, sin secretos, puerto de ingesta de config/puertos.json y cuerpo válido para POST /ingesta', () => {
  for (const m of ['CAMBIAR_SSID', 'CAMBIAR_CLAVE', 'CAMBIAR_IP_DEL_GATEWAY', 'CAMBIAR_TOKEN', 'CAMBIAR_BASE']) assert.ok(ino.includes(m), m);
  assert.match(ino, /const char\* TOKEN = "";/, 'el token del ejemplo va vacío');
  assert.ok(ino.includes(`:${leerPuertos().ingesta}/ingesta`));
  assert.match(ino, /PERIODO_MS = 5000/);
  assert.ok(ino.includes('REINTENTOS'));
  // el cuerpo que arma el sketch, con una base y un valor de ejemplo, lo acepta la validación del gateway
  const plantilla = /snprintf\(cuerpo, sizeof\(cuerpo\), "(.*?)", BASE, VARIABLE, valor\)/.exec(ino)[1].replace(/\\"/g, '"');
  const cuerpo = JSON.parse(plantilla.replace('%s', 'B07').replace('%s', 'T_carga').replace('%.2f', '412.50'));
  const v = validarLectura(cuerpo, { conoceBase: () => true, ahora: Date.now() });
  assert.equal(v.error, undefined);
  assert.deepEqual(v.lectura.valor, 412.5);
});
