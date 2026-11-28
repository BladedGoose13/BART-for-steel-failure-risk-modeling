// Arma un solo dist/index.html: estilos, React incluido, el motor (como código del Web Worker) y la app.
// Uso: npm run build
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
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
const app = await empaquetar({ entryPoints: ['src/app.jsx'], jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment', loader: { '.jsx': 'jsx' } });
const css = readFileSync('src/styles.css', 'utf8');
const icono = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 26"><rect width="26" height="26" rx="6" fill="#0b0d0e"/><path d="M7 21V11a6 6 0 0 1 12 0v10" fill="none" stroke="#ff9900" stroke-width="2"/></svg>`);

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
</style>
</head>
<body>
<div id="raiz"></div>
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
