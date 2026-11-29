// Campo térmico del gemelo en vivo (mensaje `campo` del contrato gateway → app, docs/02_arquitectura.md).
// Lógica pura, sin React ni DOM: la usan el gateway (gateway/src/gemelo.js arma la historia con agregarCuadro), el
// store de la app (valida y fusiona), la escena 3D (muestrea) y las pruebas en Node.
//
// El gateway corre el motor r–z con la T medida del gas y, SOLO para la base que la app está viendo (mensaje
// `{ tipo: 'ver', base }`), manda una rejilla r–z reducida por rollo: T (°C) y dosis (h-eq) por celda, con el instante
// del proceso (`t_proceso`, h desde el inicio del calentamiento, en tiempo de planta). Todo es opcional: sin `campo`
// el 3D en vivo sigue con el modelo y la receta planeada.

import { VENTILADOR, circulacionReducida } from './ventilador.js';

// Límites del contrato (el validador rechaza lo que se pase). Ejemplo, configurables aquí.
export const CAMPO = {
  maxRollos: 4,            // rollos por cuadro (MAX_ROLLOS del horno)
  maxLado: 12,             // celdas por lado de la rejilla (el gemelo del gateway usa 8 × 8)
  maxCuadros: 96,          // cuadros por mensaje y en memoria por base (48 h a uno cada media hora)
  pasoHistoriaH: 0.5,      // h de proceso entre cuadros de la historia (dentro de un tramo se conserva el último)
  minIntervaloMs: 1000,    // el gateway no manda más de un `campo` por segundo a un cliente
  factorViejo: 3,          // sin `campo` nuevo en más de 3 × periodo_s, el campo se marca viejo
  periodoDefectoS: 5,
};

const finito = (x) => typeof x === 'number' && Number.isFinite(x);
const entero = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
const textoOpc = (x) => x === undefined || x === null || typeof x === 'string';

// Valida la forma de un mensaje `campo`. Devuelve null si es válido o el texto del primer error.
export function errorCampo(m) {
  if (!m || typeof m !== 'object') return 'no es un objeto';
  if (m.tipo !== 'campo') return 'tipo distinto de campo';
  if (typeof m.base !== 'string' || !/^[\w.-]{1,32}$/.test(m.base)) return 'base inválida';
  if (typeof m.t !== 'string' || !Number.isFinite(Date.parse(m.t))) return 't inválido';
  const g = m.malla;
  if (!g || !entero(g.Nr, 2, CAMPO.maxLado) || !entero(g.Nz, 2, CAMPO.maxLado)) return `malla inválida (2…${CAMPO.maxLado} por lado)`;
  const N = g.Nr * g.Nz;
  if (!Array.isArray(m.cuadros) || !m.cuadros.length || m.cuadros.length > CAMPO.maxCuadros) return `cuadros: de 1 a ${CAMPO.maxCuadros}`;
  for (const c of m.cuadros) {
    if (!c || !finito(c.t_proceso) || c.t_proceso < 0 || c.t_proceso > 400) return 'cuadro sin t_proceso válido';
    if (c.T_gas !== undefined && c.T_gas !== null && !finito(c.T_gas)) return 'T_gas inválida';
    if (c.factor_h !== undefined && !(finito(c.factor_h) && c.factor_h > 0 && c.factor_h <= 1)) return 'factor_h fuera de (0, 1]';
    if (c.vent_rpm !== undefined && c.vent_rpm !== null && !(finito(c.vent_rpm) && c.vent_rpm >= 0)) return 'vent_rpm inválidas';
    if (!Array.isArray(c.rollos) || !c.rollos.length || c.rollos.length > CAMPO.maxRollos) return `rollos: de 1 a ${CAMPO.maxRollos}`;
    for (const r of c.rollos) {
      if (!r || !entero(r.posicion, 1, 99)) return 'posición inválida';
      if (!Array.isArray(r.T) || r.T.length !== N || !r.T.every((v) => finito(v) && v > -50 && v < 1200)) return `T: ${N} valores en °C`;
      if (!Array.isArray(r.D) || r.D.length !== N || !r.D.every((v) => finito(v) && v >= 0)) return `D: ${N} valores ≥ 0`;
    }
  }
  for (const k of ['ciclo', 'motivo', 'causa', 'fuente_T']) if (!textoOpc(m[k])) return `${k} debe ser texto`;
  for (const k of ['historia', 'degradada', 'ejemplo']) if (m[k] !== undefined && typeof m[k] !== 'boolean') return `${k} debe ser booleano`;
  if (m.periodo_s !== undefined && !(finito(m.periodo_s) && m.periodo_s > 0)) return 'periodo_s inválido';
  if (m.t_proceso !== undefined && !finito(m.t_proceso)) return 't_proceso inválido';
  return null;
}
export const esCampoValido = (m) => errorCampo(m) === null;

// Agrega un cuadro a la historia (en sitio): un cuadro por tramo de `paso` h; dentro del tramo actual se conserva el
// más reciente (el primero de la historia nunca se reemplaza: marca dónde empieza). Los cuadros que llegan fuera de orden
// se descartan. A lo más `max` cuadros (se tiran los más viejos).
export function agregarCuadro(lista, c, paso = CAMPO.pasoHistoriaH, max = CAMPO.maxCuadros) {
  const ult = lista[lista.length - 1];
  if (ult && c.t_proceso < ult.t_proceso - 1e-9) return lista;
  if (lista.length > 1 && Math.floor(ult.t_proceso / paso + 1e-9) === Math.floor(c.t_proceso / paso + 1e-9)) lista[lista.length - 1] = c;
  else lista.push(c);
  while (lista.length > max) lista.shift();
  return lista;
}

// Fusiona un mensaje `campo` (ya validado) con lo que la app tenía de esa base. `historia: true`, otro ciclo u otra
// malla reemplazan todo; si no, los cuadros se agregan. `recibido`: hora local de llegada (para marcar datos viejos).
export function fusionarCampo(previo, m, recibido = Date.now()) {
  const misma = previo && !m.historia && previo.ciclo === (m.ciclo ?? null) && previo.malla.Nr === m.malla.Nr && previo.malla.Nz === m.malla.Nz;
  const cuadros = misma ? previo.cuadros.slice() : [];
  for (const c of [...m.cuadros].sort((a, b) => a.t_proceso - b.t_proceso)) agregarCuadro(cuadros, c);
  const ult = cuadros[cuadros.length - 1];
  return {
    ciclo: m.ciclo ?? null, malla: { Nr: m.malla.Nr, Nz: m.malla.Nz }, cuadros, recibido, t: m.t,
    t_proceso: finito(m.t_proceso) ? m.t_proceso : ult.t_proceso,
    degradada: m.degradada === true, motivo: m.motivo ?? null, causa: m.causa ?? null, fuente_T: m.fuente_T ?? null,
    factor_h: finito(ult.factor_h) ? ult.factor_h : 1, vent_rpm: finito(ult.vent_rpm) ? ult.vent_rpm : null, periodo_s: finito(m.periodo_s) ? m.periodo_s : CAMPO.periodoDefectoS, ejemplo: m.ejemplo === true,
  };
}

// Campo de cada rollo listo para la escena: { [id]: { Nr, Nz, N, n, tiempos, T, D, t0, tFin } } (Float32Array).
// `rollos`: los de la vista en vivo (id y posición); un rollo que no viene en el campo se queda con el modelo.
export function vivoPorRollo(campo, rollos) {
  if (!campo || !campo.cuadros.length) return {};
  const { Nr, Nz } = campo.malla, N = Nr * Nz, salida = {};
  for (const r of rollos) {
    const cs = campo.cuadros.filter((c) => c.rollos.some((x) => x.posicion === r.posicion));
    if (!cs.length) continue;
    const n = cs.length, tiempos = new Float32Array(n), T = new Float32Array(n * N), D = new Float32Array(n * N);
    cs.forEach((c, f) => { const x = c.rollos.find((y) => y.posicion === r.posicion); tiempos[f] = c.t_proceso; T.set(x.T, f * N); D.set(x.D, f * N); });
    salida[r.id] = { Nr, Nz, N, n, tiempos, T, D, t0: tiempos[0], tFin: tiempos[n - 1] };
  }
  return salida;
}

// ¿El instante t (h de proceso) lo cubre el campo del gemelo? (con media décima de hora de holgura en los bordes)
export const cubre = (rv, t) => !!rv && t >= rv.t0 - 0.05 && t <= rv.tFin + 0.05;

// Cuadro (a, b, w) para interpolar en el tiempo entre cuadros de separación irregular
function tramo(rv, t) {
  const ts = rv.tiempos;
  if (t <= ts[0]) return [0, 0, 0];
  if (t >= ts[rv.n - 1]) return [rv.n - 1, rv.n - 1, 0];
  let lo = 0, hi = rv.n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] <= t) lo = mid; else hi = mid; }
  return [lo, hi, (t - ts[lo]) / Math.max(1e-9, ts[hi] - ts[lo])];
}

// Campo del gemelo en t, celda por celda, pasado por `f` (p. ej. la normalización del mapa de color)
export function muestrearVivo(rv, t, modo, destino, f = (v) => v) {
  const [a, b, w] = tramo(rv, t), src = modo === 'T' ? rv.T : rv.D, N = rv.N;
  for (let k = 0; k < N; k++) destino[k] = f(src[a * N + k] * (1 - w) + src[b * N + k] * w);
  return destino;
}

// Valor bajo el puntero (rn, zn en 0–1 del radio y del ancho), bilineal en la celda e interpolado en el tiempo
export function valorVivo(rv, t, rn, zn, modo) {
  const [a, b, w] = tramo(rv, t), src = modo === 'T' ? rv.T : rv.D, { Nr, Nz, N } = rv;
  const x = Math.max(0, Math.min(Nr - 1, rn * (Nr - 1))), y = Math.max(0, Math.min(Nz - 1, zn * (Nz - 1)));
  const i0 = Math.floor(x), j0 = Math.floor(y), i1 = Math.min(Nr - 1, i0 + 1), j1 = Math.min(Nz - 1, j0 + 1), u = x - i0, v = y - j0;
  const c = (f, i, j) => src[f * N + j * Nr + i];
  const bil = (f) => (c(f, i0, j0) * (1 - u) + c(f, i1, j0) * u) * (1 - v) + (c(f, i0, j1) * (1 - u) + c(f, i1, j1) * u) * v;
  return bil(a) * (1 - w) + bil(b) * w;
}

// Remuestrea una rejilla r–z centrada en celdas (Nr0 × Nz0, celda k = j·Nr0 + i) a otra (Nr × Nz) sobre el MISMO rollo
// (coordenadas normalizadas del ojo al exterior y de abajo hacia arriba): bilineal entre centros de celda y constante fuera
// del primer/último centro. Es exactamente lo que hace la GPU con la textura del campo (LINEAR + CLAMP_TO_EDGE), así que el
// 3D dibuja la misma superficie con una u otra rejilla salvo el error de interpolación (ver test/campo.mjs).
export function remuestrear(src, Nr0, Nz0, Nr, Nz, destino = new Float64Array(Nr * Nz)) {
  const ejes = (n0, n) => Array.from({ length: n }, (_, i) => {
    const x = Math.max(0, Math.min(n0 - 1, ((i + 0.5) / n) * n0 - 0.5)), a = Math.min(n0 - 2, Math.floor(x));
    return [a, x - a];
  });
  const er = ejes(Nr0, Nr), ez = ejes(Nz0, Nz);
  for (let j = 0; j < Nz; j++) {
    const [b, v] = ez[j];
    for (let i = 0; i < Nr; i++) {
      const [a, u] = er[i], c = (ii, jj) => src[jj * Nr0 + ii];
      destino[j * Nr + i] = (c(a, b) * (1 - u) + c(a + 1, b) * u) * (1 - v) + (c(a, b + 1) * (1 - u) + c(a + 1, b + 1) * u) * v;
    }
  }
  return destino;
}

// Estado inicial de la proyección del 3D en vivo: el ÚLTIMO cuadro del gemelo (instante «ahora», t = tFin) interpolado a la
// rejilla del motor del navegador (Nr × Nz, la de simular()). T en °C con 2 decimales y dosis con 5 cifras significativas
// (para la clave de la caché del worker). El motor sigue desde ahí con la receta planeada (simular(p, { inicial })).
export function estadoInicialDe(rv, Nr = 18, Nz = 18) {
  if (!rv || !rv.n) return null;
  const f = rv.n - 1, N0 = rv.N;
  const T = remuestrear(rv.T.subarray(f * N0, (f + 1) * N0), rv.Nr, rv.Nz, Nr, Nz);
  const D = remuestrear(rv.D.subarray(f * N0, (f + 1) * N0), rv.Nr, rv.Nz, Nr, Nz);
  return { t: Math.round(rv.tFin * 1e4) / 1e4, T: Array.from(T, (x) => Math.round(x * 100) / 100), D: Array.from(D, (x) => (x > 0 ? Number(x.toPrecision(5)) : 0)) };
}

// Parámetros del motor para la proyección: el h de las caras con el factor del ventilador del último cuadro del gemelo
// (la proyección supone que el ventilador sigue como está en «ahora»). Con factor 1 devuelve los mismos parámetros.
export const paramsProyeccion = (params, factorH = 1) => (factorH < 1
  ? params.map((p) => ({ ...p, hCaras: p.hCaras.map((h) => Math.round(h * factorH * 1000) / 1000) })) : params);

// Textos cortos de las causas de degradación que manda el gateway (`causa`); si no se conoce, se usa `motivo`
export const CAUSAS = {
  arranque_caliente: 'historia previa reconstruida con la curva planeada',
  sin_T: 'sin T de gas medida buena: se mantiene la última',
  ventilador_sin_dato: 'sin dato bueno del ventilador: se supone el último estado',
};

// Texto del ventilador para el aviso: el factor REAL del último cuadro (h = h_nom · (rpm/rpm_nom)^0.8 con piso de convección
// natural, src/ventilador.js). Solo si la circulación está reducida (factor < VENTILADOR.umbralReducido, ejemplo). '' si no.
export function textoVentilador(campo) {
  const f = campo && campo.factor_h;
  if (!circulacionReducida(f, VENTILADOR)) return '';
  const rpm = finito(campo.vent_rpm) ? campo.vent_rpm : null;
  const estado = rpm === null ? 'ventilador lento' : rpm < 1 ? 'ventilador detenido' : `ventilador a ${Math.round(rpm).toLocaleString('es-MX')} rpm`;
  return ` · ${estado}: h al ${Math.round(f * 100)} % del nominal (h ∝ rpm^0,8; ejemplo)`;
}

// Aviso del 3D en vivo según de dónde sale el campo. nivel: 'ok' (gemelo al día) · 'info' (solo modelo) · 'aviso'.
// fuente: nombre de la fuente ('demo' | 'repeticion' | 'gateway'); ahora: hora local (para datos viejos).
export function avisoCampo({ campo = null, fuente = 'demo', fase = null, ahora = Date.now() } = {}) {
  const enProceso = ['calentamiento', 'saturacion', 'enfriamiento'].includes(fase);
  if (!campo || !campo.cuadros.length) {
    const porQue = fuente !== 'gateway' ? 'esta fuente no manda el campo del gemelo'
      : enProceso ? 'esperando el campo del gemelo del gateway' : 'el gemelo solo corre con la carga en proceso';
    return { nivel: 'info', fuente: 'modelo', texto: 'Campo 3D: modelo con la receta planeada', detalle: porQue };
  }
  const extra = textoVentilador(campo);
  const edad = ahora - campo.recibido, limite = CAMPO.factorViejo * campo.periodo_s * 1000;
  if (edad > Math.max(15000, limite)) {
    const min = Math.max(1, Math.round(edad / 60000));
    return { nivel: 'aviso', fuente: 'gemelo', texto: `Gemelo sin datos nuevos hace ${min} min`, detalle: 'datos viejos: el campo 3D es el último que llegó del gateway' + extra };
  }
  if (campo.degradada) {
    return { nivel: 'aviso', fuente: 'gemelo', texto: 'Gemelo degradado', detalle: (CAUSAS[campo.causa] || campo.motivo || 'estimación degradada') + extra };
  }
  return { nivel: 'ok', fuente: 'gemelo', texto: 'Campo 3D: gemelo con la T medida', detalle: 'después de «ahora», proyección desde el gemelo con la receta' + extra };
}
