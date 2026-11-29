// E2E del 3D en vivo con el gateway real (Playwright): arranca la planta virtual y el gateway (`npm run planta`, puertos de
// config/puertos.json), conecta la app en modo Gateway, abre el Horno 3D de una base, inyecta `ventilador_detenido` en
// esa base por la entrada estándar de la planta y comprueba que su campo 3D (el del gemelo) se separa del modelo planeado
// y que el de otra base no. No depende solo de las rpm: verifica que la señal térmica MEDIDA de la base con falla (T_gas_pv,
// gas de retorno, contra su consigna) diverge de la base de control, que el campo del gemelo coincide con el termopar de
// carga medido (perfilador en esa base) y que la proyección después de «ahora» arranca del gemelo (sin salto).
// Limpia los procesos que lanza.
// Requiere `npm run build`, `npm run serve` (BASE_URL, por defecto http://localhost:8765) y `npm run planta:instalar`.
// Uso: npm run test:e2e:planta   (variables: BASE_URL, CHROME_PATH, ESPERA_FALLA_S)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { connect } from 'node:net';

const BASE = process.env.BASE_URL || 'http://localhost:8765', URL0 = `${BASE}/dist/index.html`, out = 'test/capturas';
const PUERTOS = JSON.parse(readFileSync('config/puertos.json', 'utf8'));
const WS_URL = `ws://127.0.0.1:${PUERTOS.websocket}`;
const ESPERA_FALLA_S = +(process.env.ESPERA_FALLA_S || 45);   // segundos reales con la falla (planta a ×60: 45 min de planta)
mkdirSync(out, { recursive: true });
const fallas = [], errores = [];
const revisar = (ok, msg) => { if (!ok) fallas.push(msg); console.log(`${ok ? '✓' : '✗'} ${msg}`); };
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ocupado = (puerto) => new Promise((ok) => { const s = connect(puerto, '127.0.0.1'); s.once('connect', () => { s.destroy(); ok(true); }); s.once('error', () => ok(false)); });

// ---------- Planta virtual + gateway (solo procesos que lanza esta prueba) ----------
for (const [k, p] of [['opcua', PUERTOS.opcua], ['mqtt', PUERTOS.mqtt], ['websocket', PUERTOS.websocket], ['ingesta', PUERTOS.ingesta]]) {
  if (await ocupado(p)) { console.error(`✗ El puerto ${p} (${k}) ya está en uso: cierra ese proceso (esta prueba no toca procesos ajenos).`); process.exit(1); }
}
const planta = spawn(process.execPath, ['tools/planta.mjs'], { stdio: ['pipe', 'pipe', 'pipe'], detached: true });
let salida = '';
planta.stdout.on('data', (d) => { salida += d; }); planta.stderr.on('data', (d) => { salida += d; });
let limpiado = false;
async function limpiar() {
  if (limpiado) return; limpiado = true;
  try { planta.stdin.write('salir\n'); } catch {}
  for (let i = 0; i < 40 && planta.exitCode === null; i++) await dormir(200);
  if (planta.exitCode === null) { try { process.kill(-planta.pid, 'SIGTERM'); } catch {} await dormir(3000); }
  if (planta.exitCode === null) { try { process.kill(-planta.pid, 'SIGKILL'); } catch {} }
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await limpiar(); process.exit(1); });

// Cliente propio del gateway: fase y t_proceso de cada base (para elegir bases y saber cuándo hay gemelo), las últimas
// temperaturas medidas y la última estimación de cada base
const bases = new Map(), medidas = new Map(), estimaciones = new Map();
let ws = null;
const conectarWs = () => new Promise((ok, mal) => {
  ws = new WebSocket(WS_URL);   // el WebSocket global de Node 22
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.tipo === 'estado_inicial') for (const b of m.bases) bases.set(b.base, { fase: b.ciclo?.fase, horno: b.horno, tProc: null });
    if (m.tipo === 'ciclo' && bases.has(m.base) && m.fase) bases.get(m.base).fase = m.fase;
    if (m.tipo === 'estimacion' && bases.has(m.base)) { bases.get(m.base).tProc = m.t_proceso; estimaciones.set(m.base, m); }
    if (m.tipo === 'muestras') { const x = medidas.get(m.base) || {}; for (const [k, v] of Object.entries(m.valores || {})) if (v && v.q === 'good') x[k] = v.v; medidas.set(m.base, x); }
  };
  ws.onopen = ok; ws.onerror = () => mal(new Error(`no se pudo abrir ${WS_URL}`));
});

let b = null;
try {
  // Espera el gateway (la planta arranca primero; el lanzador espera OPC UA y MQTT)
  for (let i = 0; i < 90 && !(await ocupado(PUERTOS.websocket)); i++) { if (planta.exitCode !== null) break; await dormir(500); }
  revisar(await ocupado(PUERTOS.websocket), `planta virtual y gateway arriba (WebSocket ${PUERTOS.websocket})`);
  if (planta.exitCode !== null) throw new Error(`npm run planta terminó: ${salida.slice(-600)}`);
  await conectarWs();
  for (let i = 0; i < 90 && [...bases.values()].filter((x) => x.tProc !== null).length < 12; i++) await dormir(500);
  // El ciclo de cada base llega con su DBIRTH (cada 30 s): una foto nueva trae la fase de todas
  const tProcs = new Map([...bases].map(([k, x]) => [k, x.tProc]));
  ws.close(); bases.clear(); await conectarWs(); await dormir(300);
  for (const [k, x] of bases) if (x.tProc === null) x.tProc = tProcs.get(k) ?? null;
  const conGemelo = [...bases.entries()].filter(([, x]) => x.tProc !== null && ['calentamiento', 'saturacion'].includes(x.fase));
  revisar(conGemelo.length >= 2, `el gemelo del gateway estima ${conGemelo.length} bases en calentamiento o saturación`);
  // Base con falla: en calentamiento con margen antes de la saturación (ahí el h pesa más); si no, la saturación más temprana
  const HR = { h2: 7, hnxAlta: 9, hnx: 11 };
  const orden = conGemelo.sort(([, a], [, c]) => (a.fase === 'calentamiento' ? 0 : 1) - (c.fase === 'calentamiento' ? 0 : 1) || a.tProc - c.tProc);
  const X = (orden.find(([, x]) => x.fase === 'calentamiento' && x.tProc > 1.5 && HR[x.horno] - x.tProc > 1.5) || orden.find(([, x]) => x.tProc > 1.5) || orden[0])[0];
  // Base de control: otra, de preferencia en saturación (la T del gas casi no cambia y el desvío es estable)
  const Y = (orden.find(([k, x]) => k !== X && x.fase === 'saturacion' && x.tProc >= HR[x.horno]) || orden.find(([k]) => k !== X))[0];
  console.log(`  base con falla ${X} (${bases.get(X).fase}, ${bases.get(X).tProc} h) · base de control ${Y} (${bases.get(Y).fase}, ${bases.get(Y).tProc} h)`);

  // ---------- App en modo Gateway ----------
  b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
  pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts|ERR_TUNNEL/.test(m.text())) errores.push(m.text()); });
  pg.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
  await pg.addInitScript((u) => { try { localStorage.setItem('recocido.gatewayUrl', u); } catch {} }, WS_URL);
  await pg.goto(`${URL0}#/recocido/en-vivo/bases`);
  await pg.waitForSelector('.carga', { state: 'detached', timeout: 20000 }).catch(() => {});
  await pg.click('.pv-fuente-sup button:has-text("Gateway")');
  await pg.waitForSelector('.pv-fuente[data-estado=conectado]', { timeout: 10000 });
  await pg.waitForFunction(() => document.querySelectorAll('.pv-fila').length >= 20, null, { timeout: 15000 });
  revisar(true, 'la app se conecta al gateway y llena la tabla');

  const abrir3d = async (id) => {
    if (await pg.$('.chip-vivo')) { await pg.click('.chip-vivo'); await pg.waitForSelector('.pv-fila'); }
    await pg.click(`.pv-fila[data-base=${id}] .pv-ver3d`);
    await pg.waitForSelector('.chip-vivo', { timeout: 5000 });
    // el campo del gemelo llega con la historia en cuanto la app avisa qué base ve
    await pg.waitForFunction(() => { const e = document.querySelector('.lienzo')?.__escena; const l = e ? e.lectura() : []; return l.length > 0 && l.every((r) => r.fuente === 'gemelo' && r.mediaModelo !== null); }, null, { timeout: 20000 });
    await dormir(600);
  };
  // Desvío medio del campo dibujado (gemelo) respecto al modelo planeado en el mismo instante, °C
  const desvio = () => pg.evaluate(() => {
    const l = document.querySelector('.lienzo').__escena.lectura();
    return { d: l.reduce((s, r) => s + (r.mediaT - r.mediaModelo), 0) / l.length, t: l[0].t, tFin: l[0].tFinGemelo, fuentes: l.map((r) => r.fuente) };
  });

  // Termopar de carga de prueba (perfilador) en X: la T medida de la carga para contrastar el campo del gemelo
  planta.stdin.write(`perfilador ${X}\n`);
  // brecha medida del gas: consigna − T de retorno (T_gas_pv), °C
  const brecha = (k) => { const x = medidas.get(k) || {}; return Number.isFinite(x.T_gas_sp) && Number.isFinite(x.T_gas_pv) ? x.T_gas_sp - x.T_gas_pv : NaN; };
  await abrir3d(X);
  revisar((await pg.$eval('.chip-vivo', (e) => e.textContent.trim())) === `En vivo · ${X}`, `Horno 3D en vivo de ${X}`);
  // la primera `estimacion` después de conectar llega en ≤ 5 s (un paso del gemelo)
  await pg.waitForSelector('.horno-panel .vivo-lista .dosis', { timeout: 10000 }).catch(() => {});
  const aviso0 = await pg.$eval('.aviso-campo', (e) => ({ fuente: e.dataset.fuenteCampo, texto: e.textContent }));
  revisar(aviso0.fuente === 'gemelo', `el aviso dice que el campo es del gemelo: «${aviso0.texto}»`);
  const cab = await pg.$eval('.vivo-med', (e) => e.textContent);
  revisar(/t proceso\s*[\d.,]+\s*h/.test(cab) && !/—h/.test(cab.split('T gas')[0]), `el panel muestra el tiempo de proceso del gemelo: «${cab.split('T gas')[0].trim()}»`);
  const fase = await pg.$eval('.lectura-t span', (e) => e.textContent);
  const tLect = parseFloat(await pg.$eval('.lectura-t b', (e) => e.textContent.replace(',', '.')));
  const tGem = await pg.evaluate(() => document.querySelector('.lienzo').__escena.lectura()[0].tFinGemelo);
  revisar(!/Carga abierta/.test(fase) && /^Medido/.test(fase) && Math.abs(tLect - tGem) < 0.3, `el reproductor sigue el ciclo del gemelo: ${tLect} h · «${fase}» (gemelo ${tGem.toFixed(2)} h)`);
  const dX0 = await desvio();
  revisar(dX0.fuentes.every((f) => f === 'gemelo') && Math.abs(dX0.d) < 8, `${X} antes: el gemelo sigue al modelo (desvío ${dX0.d.toFixed(1)} °C a ${dX0.t.toFixed(2)} h)`);
  await pg.screenshot({ path: `${out}/gateway3d_1440.png` });
  await abrir3d(Y);
  const dY0 = await desvio();
  revisar(true, `${Y} antes: desvío ${dY0.d.toFixed(1)} °C a ${dY0.t.toFixed(2)} h`);
  const bX0 = brecha(X), bY0 = brecha(Y);
  // contraste del gemelo con el termopar de carga (perfilador en X) antes de la falla: la diferencia de base se debe sobre
  // todo a las rejillas (8 × 8 del gemelo, 10 × 10 de la planta: el punto frío cae en celdas distintas) y a la historia
  // reconstruida al arrancar. Con la falla el gemelo no debe separarse del termopar más que eso (+8 °C).
  for (let i = 0; i < 40 && !Number.isFinite(estimaciones.get(X)?.rollos?.[0]?.T_carga); i++) await dormir(500);
  const c0 = estimaciones.get(X)?.rollos?.[0];
  revisar(Math.abs(bX0) < 10 && Math.abs(bY0) < 10, `antes de la falla la T de retorno medida sigue a la consigna: ${X} ${bX0.toFixed(1)} °C · ${Y} ${bY0.toFixed(1)} °C`);

  // ---------- Falla en X (la app observa Y mientras tanto: el gateway solo le manda Y) ----------
  planta.stdin.write(`falla ${X} ventilador_detenido\n`);
  console.log(`  falla ventilador_detenido en ${X}; esperando ${ESPERA_FALLA_S} s…`);
  await dormir(ESPERA_FALLA_S * 1000);
  const dY1 = await desvio();
  await abrir3d(X);
  await pg.waitForFunction((t0) => document.querySelector('.lienzo').__escena.lectura()[0].tFinGemelo > t0 + 0.3, dX0.tFin, { timeout: 15000 }).catch(() => {});
  const dX1 = await desvio();
  const cX = dX1.d - dX0.d, cY = dY1.d - dY0.d;
  revisar(dX1.tFin > dX0.tFin + 0.3, `${X}: el campo del gemelo avanzó (${dX0.tFin.toFixed(2)} → ${dX1.tFin.toFixed(2)} h)`);
  revisar(cX < -5, `${X} con el ventilador detenido: su campo 3D se separa del modelo (${dX0.d.toFixed(1)} → ${dX1.d.toFixed(1)} °C, cambio ${cX.toFixed(1)} °C)`);
  revisar(Math.abs(cY) < 3 && Math.abs(cX) > 2 * Math.abs(cY), `${Y} sin falla no cambia (${dY0.d.toFixed(1)} → ${dY1.d.toFixed(1)} °C, cambio ${cY.toFixed(1)} °C)`);
  const aviso1 = await pg.$eval('.aviso-campo', (e) => ({ texto: e.textContent, detalle: e.title }));
  revisar(/ventilador detenido: h al \d+ % del nominal/.test(aviso1.detalle) && /ejemplo/.test(aviso1.detalle), `el aviso de ${X} da el factor real: «${aviso1.texto} — ${aviso1.detalle}»`);

  await pg.screenshot({ path: `${out}/gateway3d_falla_1440.png` });

  // ---------- La señal térmica MEDIDA (no solo las rpm) ----------
  const bX1 = brecha(X), bY1 = brecha(Y), eX = estimaciones.get(X);
  revisar(bX1 > 25 && Math.abs(bY1) < 10 && bX1 - bX0 > 20, `con la falla la T de retorno medida de ${X} cae bajo su consigna (${bX0.toFixed(1)} → ${bX1.toFixed(1)} °C) y la de ${Y} no (${bY0.toFixed(1)} → ${bY1.toFixed(1)} °C)`);
  revisar(eX && eX.fuente_T === 'T_campana_int' && eX.factor_h < 0.5, `el gemelo de ${X} usa la T de alimentación con el h reducido (fuente ${eX?.fuente_T}, factor ${eX?.factor_h})`);
  const r1 = eX?.rollos?.[0];
  revisar(c0 && r1 && Number.isFinite(c0.T_carga) && Number.isFinite(r1.T_carga) && Math.abs(r1.dif_T_carga) < Math.abs(c0.dif_T_carga) + 8,
    `el gemelo sigue al termopar de carga medido en ${X}: T_carga ${c0?.T_carga} → ${r1?.T_carga} °C, punto frío del gemelo ${c0?.T_frio} → ${r1?.T_frio} °C (diferencia ${c0?.dif_T_carga} → ${r1?.dif_T_carga} °C)`);

  // ---------- Proyección después de «ahora»: arranca del último cuadro del gemelo ----------
  const tP = await pg.evaluate(() => document.querySelector('.lienzo').__escena.lectura()[0].tFinGemelo + 0.3);
  await pg.waitForFunction((t) => { const l = document.querySelector('.lienzo').__escena.lectura(t); return l.every((r) => r.fuente === 'proyeccion' && Math.abs(r.t0Proyeccion - r.tFinGemelo) < 0.3); }, tP, { timeout: 15000 }).catch(() => {});
  const salto = await pg.evaluate((t) => {
    const e = document.querySelector('.lienzo').__escena, ahora = e.lectura(t - 0.3), despues = e.lectura(t);
    return despues.map((r, k) => ({ fuente: r.fuente, proy: r.mediaT - ahora[k].mediaT, modelo: r.mediaModelo - ahora[k].mediaT }));
  }, tP);
  revisar(salto.every((x) => x.fuente === 'proyeccion' && Math.abs(x.proy) < 10 && Math.abs(x.modelo) > Math.abs(x.proy) + 5),
    `después de «ahora» la proyección sigue del gemelo sin salto: ${salto.map((x) => `${x.proy.toFixed(1)} °C (modelo desde t = 0: ${x.modelo.toFixed(1)})`).join(' · ')}`);

  // ---------- Sin scroll ----------
  for (const [w, h] of [[1440, 900], [1280, 720]]) {
    await pg.setViewportSize({ width: w, height: h }); await dormir(500);
    const malos = await pg.evaluate(() => {
      const d = document.documentElement, m = [];
      if (d.scrollHeight > innerHeight) m.push(`página: alto ${d.scrollHeight}px`);
      if (d.scrollWidth > innerWidth) m.push(`página: ancho ${d.scrollWidth}px`);
      for (const el of document.querySelectorAll('body *')) { const s = getComputedStyle(el); if ((/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1) || (/auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1)) m.push(el.className); }
      return m;
    });
    revisar(!malos.length, `${w}×${h}: sin scroll en Horno 3D en vivo con el gateway ${JSON.stringify(malos)}`);
  }
  // Salir del modo en vivo: la app deja de observar la base
  await pg.click('.lat-item[data-vista=dashboard]'); await dormir(300);
  revisar(!(await pg.$('.chip-vivo')), 'al salir del Horno 3D se cierra el modo en vivo');
  revisar(errores.length === 0, `cero errores de consola${errores.length ? ': ' + errores.slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  revisar(false, `error: ${e.message}`);
} finally {
  try { ws?.close(); } catch {}
  await b?.close();
  await limpiar();
  const libres = [];
  for (const p of [PUERTOS.opcua, PUERTOS.mqtt, PUERTOS.websocket, PUERTOS.ingesta]) if (!(await ocupado(p))) libres.push(p);
  revisar(libres.length === 4, `procesos cerrados: puertos ${libres.join(', ')} libres`);
}
console.log(fallas.length ? `\n${fallas.length} fallas` : '\nTodo en orden');
process.exit(fallas.length ? 1 : 0);
