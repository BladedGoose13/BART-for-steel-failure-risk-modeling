// Página aislada de la escena 3D (sin React) con la carga por defecto. Uso: npm run test:escena
import * as esbuild from 'esbuild';
import { writeFileSync } from 'fs';
const js = (await esbuild.build({ entryPoints: ['test/escena/entrada.js'], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
writeFileSync('test/escena/index.html', `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#040506}#lienzo{position:absolute;inset:0;width:100%;height:100%}#capa{position:absolute;inset:0;pointer-events:none}.e3d{position:absolute;left:0;top:0;font:12px monospace;color:#d4d4d4}.e3d.pos{width:18px;height:18px;margin:-9px 0 0 -9px;border:1px solid #485458;border-radius:50%;display:grid;place-items:center;font-size:10px}.e3d.critico{border-color:#ff9900;color:#ff9900}.e3d.frio i{position:absolute;width:12px;height:12px;margin:-6px;border:2px solid #2394c4;border-radius:50%}.e3d.frio span{position:absolute;left:10px;top:-8px;white-space:nowrap}</style></head><body><canvas id="lienzo"></canvas><div id="capa"></div><script>${js}</script></body></html>`);
console.log('test/escena/index.html', (js.length / 1024).toFixed(0), 'KB');
