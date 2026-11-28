import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Auditoría estática: los conectores reales no contienen ninguna operación de escritura.
const dir = fileURLToPath(new URL('../src/conectores/', import.meta.url));
const PROHIBIDO = [
  [/\.publish\s*\(/, 'MQTT publish'], [/\.write\s*\(/, 'write'], [/\.writeSingleNode|\.writeNode|writeNodes?\b/, 'OPC UA write'],
  [/\.call\s*\(|callMethod|\.callMethod/, 'OPC UA call'], [/\.send\s*\(/, 'envío por socket'],
  [/method:\s*['"](POST|PUT|PATCH|DELETE)['"]/i, 'HTTP que no es GET'], [/\.(addNodes|deleteNodes|historyUpdate)\b/, 'modificación del espacio de nombres'],
];

for (const f of ['opcua.js', 'mqtt.js', 'piwebapi.js', 'real.js', 'planta.js']) {
  test(`${f}: sin operaciones de escritura`, () => {
    const src = readFileSync(dir + f, 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    for (const [re, que] of PROHIBIDO) assert.ok(!re.test(src), `${f} contiene ${que}`);
  });
}

test('todos los conectores reales usan GET como único método HTTP', () => {
  assert.ok(readdirSync(dir).includes('piwebapi.js'));
  assert.match(readFileSync(dir + 'piwebapi.js', 'utf8'), /method: 'GET'/);
});
