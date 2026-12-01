// Arma un solo dist/index.html: estilos, React incluido, el motor (como código del Web Worker) y la app.
// Uso: npm run build
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

const empaquetar = async (opciones) => (await esbuild.build({
  bundle: true, write: false, format: 'iife', charset: 'utf8', legalComments: 'none', target: 'es2020', ...opciones,
})).outputFiles[0].text;
const seguro = (js) => js.replace(/<\/script/gi, '<\\/script');

const motor = await empaquetar({ entryPoints: ['src/worker.js'] });
const workerDemo = await empaquetar({ entryPoints: ['src/datos/workerDemo.js'] });
const vendor = await empaquetar({
  stdin: { contents: "import * as R from 'react'; import { createRoot } from 'react-dom/client'; window.React = R; window.ReactDOM = { createRoot };", resolveDir: '.' },
  minify: true, define: { 'process.env.NODE_ENV': '"production"' },
});
// El logo (assets/ternium-logo.png) entra como data URI: dist/index.html sigue siendo un solo archivo
const app = await empaquetar({ entryPoints: ['src/app.jsx'], jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment', loader: { '.jsx': 'jsx', '.png': 'dataurl' } });
const css = readFileSync('src/styles.css', 'utf8');
// Tabla del BART real de Max (datos/modelo_tabla.json, local, nunca al repo). Si existe y no se pide TABLA_EJEMPLO=1, va
// incrustada y la app la usa; ese dist/ NO se sube (trae el modelo entrenado con datos de Ternium).
const RUTA_TABLA = 'datos/modelo_tabla.json';
const tablaReal = process.env.TABLA_EJEMPLO !== '1' && existsSync(RUTA_TABLA) ? readFileSync(RUTA_TABLA, 'utf8') : null;
if (tablaReal) JSON.parse(tablaReal);   // que sea JSON válido
const icono = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 26"><rect width="26" height="26" rx="6" fill="#0b0d0e"/><path d="M7 21V11a6 6 0 0 1 12 0v10" fill="none" stroke="#ff9900" stroke-width="2"/></svg>`);

const arranqueCss = `
#arranque { position: fixed; inset: 0; z-index: 100; background: var(--fondo); display: grid; place-items: center; transition: opacity .5s var(--curva); }
#arranque.sale { opacity: 0; pointer-events: none; }
#arranque .arr-caja { width: min(420px, 88vw); text-align: center; }
#arranque .arr-rollo { width: 180px; height: 180px; display: block; margin: 0 auto 20px; }
#arranque .arr-anillo { fill: none; stroke-width: 6; stroke: var(--gris-400); animation: arr-calentar 2.4s ease-in-out infinite; animation-delay: calc(var(--i) * .25s); }
#arranque .arr-nucleo { fill: var(--gris-300); animation: arr-brillo 2.4s ease-in-out infinite; }
#arranque h1 { margin: 0 0 16px; font: 600 20px var(--sans); letter-spacing: -.03em; color: var(--texto); }
#arranque ol { list-style: none; margin: 0; padding: 0; text-align: left; font: 500 12.5px/1.8 var(--mono); color: var(--texto-3); font-variant-numeric: tabular-nums; }
#arranque li { display: flex; gap: 12px; }
#arranque li time { color: var(--texto-4); flex: none; }
#arranque li:last-child { color: var(--texto-2); }
@keyframes arr-calentar { 0%, 100% { stroke: var(--gris-400); } 45% { stroke: #e06a00; } 70% { stroke: #ff9900; } }
@keyframes arr-brillo { 0%, 100% { fill: var(--gris-300); } 45% { fill: #ff8300; } }
@media (prefers-reduced-motion: reduce) { #arranque * { animation: none !important; } #arranque { transition: none; } }
`;

const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Recocido en campana · simulador</title>
<meta name="description" content="Simulador de recocido en campana: horno 3D, motor térmico r–z, dosis del punto frío, riesgo de salir de especificación y tiempo de saturación óptimo.">
<meta name="theme-color" content="#040506">
<link rel="icon" href="data:image/svg+xml,${icono}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>
${css}
${arranqueCss}
</style>
</head>
<body>
<!-- Pantalla de arranque: visible desde el primer render, antes de React. La app registra pasos y la retira -->
<div id="arranque" role="status" aria-live="polite">
  <div class="arr-caja">
    <svg class="arr-rollo" viewBox="0 0 180 180" aria-hidden="true">
      <circle class="arr-anillo" style="--i:0" cx="90" cy="90" r="84"/>
      <circle class="arr-anillo" style="--i:1" cx="90" cy="90" r="66"/>
      <circle class="arr-anillo" style="--i:2" cx="90" cy="90" r="48"/>
      <circle class="arr-anillo" style="--i:3" cx="90" cy="90" r="30"/>
      <circle class="arr-nucleo" cx="90" cy="90" r="12"/>
    </svg>
    <h1>Recocido en campana</h1>
    <ol id="arr-pasos"></ol>
  </div>
</div>
<script>
(function () {
  var lista = document.getElementById('arr-pasos'), caja = document.getElementById('arranque');
  var hora = function () { return new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); };
  window.arranque = {
    paso: function (texto) {
      if (!lista) return;
      var li = document.createElement('li'), t = document.createElement('time'), s = document.createElement('span');
      t.textContent = hora(); s.textContent = texto;
      li.appendChild(t); li.appendChild(s); lista.appendChild(li);
    },
    listo: function () {
      if (!caja) return;
      caja.classList.add('sale');
      var fuera = caja; caja = null; lista = null;
      setTimeout(function () { fuera.remove(); }, 600);
    }
  };
  window.arranque.paso('Cargando la interfaz');
})();
</script>
<div id="raiz"></div>
${tablaReal ? `<!-- Tabla del BART real (local): este archivo no se publica -->\n<script id="tabla-modelo" type="application/json">${tablaReal.replace(/<\//g, '<\\/')}</script>` : ''}
<!-- Motor térmico: se carga en un Web Worker -->
<script id="motor" type="text/plain">
${seguro(motor)}
</script>
<!-- Fuente demo de Planta en vivo: se carga en un Web Worker -->
<script id="workerDemo" type="text/plain">
${seguro(workerDemo)}
</script>
<!-- React ${require('react/package.json').version} y React DOM (licencia MIT) -->
<script>
${seguro(vendor)}
</script>
<!-- Aplicación -->
<script>
${seguro(app)}
</script>
</body>
</html>
`;
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
console.log(`dist/index.html: ${(html.length / 1024).toFixed(0)} KB (motor ${(motor.length / 1024).toFixed(0)} KB, React ${(vendor.length / 1024).toFixed(0)} KB, app ${(app.length / 1024).toFixed(0)} KB)`);
if (tablaReal) console.log(`  con la tabla del BART REAL (${RUTA_TABLA}, ${(tablaReal.length / 1024).toFixed(0)} KB): este dist/ NO se sube. Para el de ejemplo: TABLA_EJEMPLO=1 npm run build`);
