// Capturas de la escena 3D aislada. Parámetros de URL: t (h), modo (T|D), corte (0|1), campanas (0|1), abierto (0|1).
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
const BASE = process.env.BASE_URL || 'http://localhost:8765', out = 'test/capturas';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const casos = process.argv.slice(2).length ? process.argv.slice(2) : ['abierto=1&t=0', 't=12', 't=12&modo=D', 't=24', 't=12&campanas=0'];
for (const [i, c] of casos.entries()) {
  const pg = await b.newPage({ viewport: { width: 1200, height: 800 } });
  pg.on('pageerror', (e) => console.log(`${c}: ${e.message}`));
  await pg.goto(`${BASE}/test/escena/index.html?${c}`);
  await pg.waitForTimeout(4000);
  await pg.screenshot({ path: `${out}/escena_${i}.png` });
  console.log(c, '→', `${out}/escena_${i}.png`, 'fps', await pg.evaluate(() => window.escena && window.escena.estado.fps && window.escena.estado.fps.toFixed(0)));
  await pg.close();
}
await b.close();
