// Escena 3D del horno de campana en WebGL2, sin librerías.
// Rollos con el campo r–z como textura (el campo es axisimétrico, así que una textura de Nr×Nz basta),
// corte de un cuarto, placas convectoras, ventilador, campana interior, campanas de calentamiento y
// de enfriamiento, y partículas para la atmósfera protectora, los gases de combustión y el aire de enfriamiento.
import { PARADAS_T, PARADAS_D, rampa, normalizar } from './colormap.js';
import { DIAM_CAMPANA, PLACA_BASE, PLACA, flujoPlaca, FLUJO_CUPULA } from './furnace.js';
import { cubre, muestrearVivo } from './campovivo.js';

const PI = Math.PI, TAU = 2 * PI;
export const CUNA = PI / 4, PHI_C = PI / 4;          // corte de 90° centrado en 45°
const AZ0 = PHI_C - 0.36, PITCH0 = 0.22, FOV = (34 * PI) / 180;
const RC = DIAM_CAMPANA / 2, R_CAL = RC + 0.42, R_ENF = RC + 0.3, R_BASE = R_CAL + 0.3, H_BASE = 0.75, R_FOSA = 0.47;
const FONDO = [4 / 255, 5 / 255, 6 / 255];

// ---------- Álgebra mínima ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function perspectiva(fovy, asp, n, f) {
  const t = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
  m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = (2 * f * n) / (n - f);
  return m;
}
function mirar(ojo, obj) {
  const z = norm(sub(ojo, obj)), x = norm(cross([0, 1, 0], z)), y = cross(z, x), m = new Float32Array(16);
  m[0] = x[0]; m[4] = x[1]; m[8] = x[2]; m[12] = -dot(x, ojo);
  m[1] = y[0]; m[5] = y[1]; m[9] = y[2]; m[13] = -dot(y, ojo);
  m[2] = z[0]; m[6] = z[1]; m[10] = z[2]; m[14] = -dot(z, ojo); m[15] = 1;
  return m;
}
function mult(a, b) {
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; m[c * 4 + r] = s; }
  return m;
}
const suave = (x) => x * x * (3 - 2 * x);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// ---------- Shaders ----------
const CAB = `#version 300 es
precision highp float;
#define PI 3.14159265
#define PHI_C ${PHI_C.toFixed(6)}
#define CUNA ${CUNA.toFixed(6)}
#define FONDO vec3(${FONDO.map((v) => v.toFixed(4)).join(',')})
`;
const COMUN = `
uniform vec3 uCam; uniform vec3 uLuz; uniform float uCorte;
float enCuna(vec3 p) { float a = atan(p.z, p.x) - PHI_C; a = mod(a + PI, 2. * PI) - PI; return step(abs(a), CUNA) * uCorte; }
vec3 niebla(vec3 c, vec3 p) { float d = length(p - uCam); return mix(c, FONDO, 1. - exp(-max(d - 10., 0.) * .05)); }
float luz(vec3 n) { return .36 + .18 * (.5 + .5 * n.y) + .52 * max(dot(n, uLuz), 0.); }
`;
const VS_ANILLO = `${CAB}
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
uniform mat4 uVP; uniform vec4 uGeo;
out vec3 vPos; out vec3 vN; out vec2 vRZ; out float vPlano; out float vTh;
void main() {
  float r = mix(uGeo.x, uGeo.y, aP.x), c = cos(aP.z), s = sin(aP.z);
  vPos = vec3(r * c, uGeo.w + aP.y * uGeo.z, r * s);
  vN = aN.x * vec3(c, 0., s) + vec3(0., aN.y, 0.) + aN.z * vec3(-s, 0., c);
  vRZ = aP.xy; vPlano = 1. - abs(aN.x); vTh = aP.z;
  gl_Position = uVP * vec4(vPos, 1.);
}`;
const FS_CAMPO = `${CAB}${COMUN}
in vec3 vPos; in vec3 vN; in vec2 vRZ; in float vPlano; in float vTh;
uniform sampler2D uCampo; uniform sampler2D uMapa; uniform vec2 uTam; uniform float uEspiras; uniform float uResalte; uniform float uAtenuar;
out vec4 o;
void main() {
  vec2 uv = (vRZ * (uTam - 1.) + .5) / uTam;
  float v = clamp(texture(uCampo, uv).r, 0., 1.);
  vec3 col = texture(uMapa, vec2(v * .996 + .002, .5)).rgb;
  vec3 n = normalize(vN), vd = normalize(uCam - vPos);
  col *= .74 + .32 * max(dot(n, uLuz), 0.) + .05 * n.y;
  col += .07 * pow(max(dot(n, normalize(uLuz + vd)), 0.), 36.);
  float x = vRZ.x * uEspiras, w = fwidth(x), d = abs(fract(x + .5) - .5);
  col *= 1. - .16 * vPlano * (1. - smoothstep(0., w * 1.3, d)) * clamp(1.5 - w * 3.5, 0., 1.);
  float fr = pow(1. - max(dot(n, vd), 0.), 4.);
  col += fr * .05;
  col = mix(col, vec3(1., .6, 0.), uResalte * (.1 + .6 * fr));
  col = mix(col, vec3(dot(col, vec3(.3, .59, .11))) * .5, .72 * uAtenuar);   // proyección (aún no medida): tono atenuado
  o = vec4(niebla(col, vPos), 1.);
}`;
const FS_SOLIDO = `${CAB}${COMUN}
in vec3 vPos; in vec3 vN; in vec2 vRZ; in float vPlano; in float vTh;
uniform vec3 uColor; uniform float uCostillas;
out vec4 o;
void main() {
  vec3 n = normalize(vN), vd = normalize(uCam - vPos);
  vec3 col = uColor * luz(n);
  if (uCostillas > 0.) {
    float x = vTh * uCostillas / (2. * PI), w = fwidth(x), d = abs(fract(x + .5) - .5);
    col *= 1. - .32 * step(.5, abs(vN.y)) * (1. - smoothstep(.07, .07 + w, d));
  }
  col += pow(1. - max(dot(n, vd), 0.), 4.) * .05;
  o = vec4(niebla(col, vPos), 1.);
}`;
const VS_LINEA_ANILLO = `${CAB}
layout(location=0) in vec3 aP;
uniform mat4 uVP; uniform vec4 uGeo;
out vec3 vPos;
void main() {
  float r = mix(uGeo.x, uGeo.y, aP.x);
  vPos = vec3(r * cos(aP.z), uGeo.w + aP.y * uGeo.z, r * sin(aP.z));
  gl_Position = uVP * vec4(vPos, 1.);
}`;
const FS_LINEA = `${CAB}${COMUN}
in vec3 vPos; uniform vec4 uColorL; out vec4 o;
void main() { vec3 c = niebla(uColorL.rgb, vPos); o = vec4(c * uColorL.a, uColorL.a); }`;
const VS_ESTATICO = `${CAB}
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
uniform mat4 uVP; uniform vec3 uDesp;
out vec3 vPos; out vec3 vN; out vec3 vLocal;
void main() { vLocal = aP; vPos = aP + uDesp; vN = aN; gl_Position = uVP * vec4(vPos, 1.); }`;
const FS_VIDRIO = `${CAB}${COMUN}
in vec3 vPos; in vec3 vN; in vec3 vLocal;
uniform vec3 uColor; uniform vec3 uEmisivo; uniform float uAlfa; uniform float uBase;
out vec4 o;
void main() {
  if (enCuna(vLocal) > .5) discard;
  vec3 n = normalize(vN), vd = normalize(uCam - vPos);
  float fr = pow(1. - abs(dot(n, vd)), 2.2);
  vec3 col = uColor * luz(gl_FrontFacing ? n : -n) + uEmisivo * (gl_FrontFacing ? .2 + .45 * fr : .85 + .6 * fr);
  float a = uAlfa * clamp(uBase + .55 * fr, 0., 1.);
  o = vec4(niebla(col, vPos) * a, a);
}`;
const FS_LINEA_EST = `${CAB}${COMUN}
in vec3 vPos; in vec3 vN; in vec3 vLocal; uniform vec4 uColorL; out vec4 o;
void main() { o = vec4(niebla(uColorL.rgb, vPos) * uColorL.a, uColorL.a); }`;
const VS_CAJA = `${CAB}
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in vec4 aOff;
layout(location=3) in vec3 aTam;
layout(location=4) in vec4 aCol;
uniform mat4 uVP; uniform vec3 uDesp; uniform float uGiro;
out vec3 vPos; out vec3 vN; out vec4 vCol;
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., s, 0., 1., 0., -s, 0., c); }
void main() {
  mat3 g = rotY(uGiro), r = rotY(aOff.w);
  vPos = g * (r * (aP * aTam) + aOff.xyz) + uDesp;
  vN = g * (r * aN); vCol = aCol;
  gl_Position = uVP * vec4(vPos, 1.);
}`;
const FS_CAJA = `${CAB}${COMUN}
in vec3 vPos; in vec3 vN; in vec4 vCol; uniform float uAlfa; uniform float uFuego;
out vec4 o;
void main() {
  vec3 n = normalize(vN);
  vec3 col = mix(vCol.rgb * luz(n), vec3(1., .55, .12) * 1.6, vCol.a * uFuego);
  o = vec4(niebla(col, vPos) * uAlfa, uAlfa);
}`;
const VS_PUNTOS = `${CAB}
layout(location=0) in vec4 aP;
layout(location=1) in vec4 aC;
uniform mat4 uVP; uniform float uEscala;
out vec4 vC;
void main() { gl_Position = uVP * vec4(aP.xyz, 1.); gl_PointSize = clamp(aP.w * uEscala / gl_Position.w, 1., 64.); vC = aC; }`;
const FS_PUNTOS = `${CAB}
in vec4 vC; out vec4 o;
void main() { vec2 q = gl_PointCoord * 2. - 1.; float d = dot(q, q); if (d > 1.) discard; float a = vC.a * (1. - d) * (1. - d); o = vec4(vC.rgb * a, a); }`;
const VS_PISO = `${CAB}
layout(location=0) in vec2 aP;
uniform mat4 uVP; uniform float uY;
out vec3 vPos;
void main() { vPos = vec3(aP.x * 40., uY, aP.y * 40.); gl_Position = uVP * vec4(vPos, 1.); }`;
const FS_PISO = `${CAB}${COMUN}
in vec3 vPos; uniform float uBrillo; out vec4 o;
float rej(vec2 p, float paso) { vec2 q = p / paso, g = abs(fract(q - .5) - .5) / fwidth(q); return 1. - min(min(g.x, g.y), 1.); }
void main() {
  vec2 p = vPos.xz; float r = length(p);
  float fade = exp(-r * r / 110.);
  vec3 col = FONDO + vec3(.03, .036, .04) * rej(p, .5) * fade + vec3(.05, .058, .062) * rej(p, 2.5) * fade;
  float fuera = max(r - ${R_BASE.toFixed(3)}, 0.);
  col *= 1. - .65 * exp(-pow(fuera * 1.5, 2.));
  col += vec3(1., .42, .08) * uBrillo * exp(-pow(fuera / 2.4, 2.)) * .08;
  o = vec4(mix(col, FONDO, smoothstep(9., 20., r)), 1.);
}`;
const VS_FONDO = `${CAB}
layout(location=0) in vec2 aP; out vec2 vUV;
void main() { vUV = aP * .5 + .5; gl_Position = vec4(aP, 0., 1.); }`;
const FS_FONDO = `${CAB}
in vec2 vUV; uniform float uBrillo; out vec4 o;
void main() {
  vec3 c = FONDO + vec3(.9, .35, .05) * uBrillo * .03 * exp(-pow(length((vUV - vec2(.5, .45)) * vec2(1.4, 1.)) * 2.2, 2.));
  o = vec4(c, 1.);
}`;

function programa(gl, vs, fs) {
  const comp = (tipo, src) => {
    const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, comp(gl.VERTEX_SHADER, vs)); gl.attachShader(p, comp(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

// ---------- Mallas ----------
// Triángulo orientado hacia la normal que se pide (cara frontal = sentido antihorario)
function triangulo(v, a, b, c, pa, pb, pc, nGeo, emitir) {
  const n = cross(sub(pb, pa), sub(pc, pa));
  if (dot(n, nGeo) < 0) { emitir(v, a); emitir(v, c); emitir(v, b); } else { emitir(v, a); emitir(v, b); emitir(v, c); }
}
// Anillo en coordenadas (rn, zn, θ): las posiciones las calcula el vertex shader con Ri, Ro, H, y0
function arcoDe(corte) { return corte ? [PHI_C + CUNA, PHI_C - CUNA + TAU] : [0, TAU]; }
function mallaAnillo(corte, segs = 72) {
  const v = [], [a0, a1] = arcoDe(corte), n = corte ? Math.round(segs * 0.75) : segs;
  const muestra = (q) => { const r = 0.3 + 0.7 * q[0]; return [r * Math.cos(q[2]), q[1], r * Math.sin(q[2])]; };   // geometría de muestra para orientar
  const nMundo = (q, nl) => { const c = Math.cos(q[2]), s = Math.sin(q[2]); return [nl[0] * c - nl[2] * s, nl[1], nl[0] * s + nl[2] * c]; };
  const emitir = (out, x) => out.push(...x.q, ...x.n);
  const quad = (q0, q1, q2, q3, nl) => {
    const P = [q0, q1, q2, q3].map((q) => ({ q, n: nl, p: muestra(q) })), ng = nMundo(q0, nl);
    triangulo(v, P[0], P[1], P[2], P[0].p, P[1].p, P[2].p, ng, emitir);
    triangulo(v, P[0], P[2], P[3], P[0].p, P[2].p, P[3].p, ng, emitir);
  };
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n, t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    quad([1, 0, t0], [1, 0, t1], [1, 1, t1], [1, 1, t0], [1, 0, 0]);
    quad([0, 0, t0], [0, 0, t1], [0, 1, t1], [0, 1, t0], [-1, 0, 0]);
    quad([0, 1, t0], [1, 1, t0], [1, 1, t1], [0, 1, t1], [0, 1, 0]);
    quad([0, 0, t0], [1, 0, t0], [1, 0, t1], [0, 0, t1], [0, -1, 0]);
  }
  if (corte) {
    quad([0, 0, a0], [1, 0, a0], [1, 1, a0], [0, 1, a0], [0, 0, -1]);
    quad([0, 0, a1], [1, 0, a1], [1, 1, a1], [0, 1, a1], [0, 0, 1]);
  }
  return new Float32Array(v);
}
function lineasAnillo(corte, segs = 72) {
  const v = [], [a0, a1] = arcoDe(corte), n = corte ? Math.round(segs * 0.75) : segs, seg = (a, b) => v.push(...a, ...b);
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n, t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    seg([1, 1, t0], [1, 1, t1]); seg([0, 1, t0], [0, 1, t1]); seg([1, 0, t0], [1, 0, t1]);
  }
  if (corte) for (const a of [a0, a1]) { seg([0, 0, a], [1, 0, a]); seg([1, 0, a], [1, 1, a]); seg([1, 1, a], [0, 1, a]); seg([0, 1, a], [0, 0, a]); }
  return new Float32Array(v);
}
// Superficie de revolución de un perfil [r, y] (normales hacia afuera a partir del perfil)
function revolucion(perfil, segs = 96) {
  const v = [], nr = perfil.map((p, i) => {
    const a = perfil[Math.max(0, i - 1)], b = perfil[Math.min(perfil.length - 1, i + 1)];
    const tr = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tr, ty) || 1;
    return [ty / l, -tr / l];
  });
  const P = (i, t) => [perfil[i][0] * Math.cos(t), perfil[i][1], perfil[i][0] * Math.sin(t)];
  const N = (i, t) => [nr[i][0] * Math.cos(t), nr[i][1], nr[i][0] * Math.sin(t)];
  const emitir = (out, x) => out.push(...x.p, ...x.n);
  for (let i = 0; i < perfil.length - 1; i++) {
    for (let k = 0; k < segs; k++) {
      const t0 = (TAU * k) / segs, t1 = (TAU * (k + 1)) / segs;
      const A = { p: P(i, t0), n: N(i, t0) }, B = { p: P(i, t1), n: N(i, t1) }, C = { p: P(i + 1, t1), n: N(i + 1, t1) }, D = { p: P(i + 1, t0), n: N(i + 1, t0) };
      const ng = norm([A.n[0] + C.n[0], A.n[1] + C.n[1], A.n[2] + C.n[2]]);
      if (Math.hypot(...sub(A.p, B.p)) + Math.hypot(...sub(C.p, D.p)) < 1e-9) continue;
      triangulo(v, A, B, C, A.p, B.p, C.p, ng, emitir);
      triangulo(v, A, C, D, A.p, C.p, D.p, ng, emitir);
    }
  }
  return new Float32Array(v);
}
// Líneas de una campana: bordes y el perfil en las dos caras del corte
function lineasPerfil(perfil, anillos) {
  const v = [];
  for (const y of anillos) {
    const i = perfil.findIndex((p) => Math.abs(p[1] - y) < 1e-6), r = perfil[Math.max(0, i)][0];
    for (let k = 0; k < 120; k++) {
      const t0 = (TAU * k) / 120, t1 = (TAU * (k + 1)) / 120;
      v.push(r * Math.cos(t0), y, r * Math.sin(t0), 0, 1, 0, r * Math.cos(t1), y, r * Math.sin(t1), 0, 1, 0);
    }
  }
  for (const a of [PHI_C + CUNA, PHI_C - CUNA]) {
    for (let i = 0; i < perfil.length - 1; i++) {
      const [r0, y0] = perfil[i], [r1, y1] = perfil[i + 1];
      v.push(r0 * Math.cos(a), y0, r0 * Math.sin(a), 0, 1, 0, r1 * Math.cos(a), y1, r1 * Math.sin(a), 0, 1, 0);
    }
  }
  return new Float32Array(v);
}
const CUBO = (() => {
  const v = [], caras = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  for (const [n, a, b] of caras) {
    const c = n.map((x) => x * 0.5), p = (s, t) => [c[0] + (a[0] * s + b[0] * t) * 0.5, c[1] + (a[1] * s + b[1] * t) * 0.5, c[2] + (a[2] * s + b[2] * t) * 0.5];
    const q = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)];
    for (const i of [0, 1, 2, 0, 2, 3]) v.push(...q[i], ...n);
  }
  return new Float32Array(v);
})();

// ---------- Escena ----------
export function crearEscena(lienzo, capa, { alPasar = () => {}, alElegir = () => {} } = {}) {
  const gl = lienzo.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const pr = {
    campo: programa(gl, VS_ANILLO, FS_CAMPO), solido: programa(gl, VS_ANILLO, FS_SOLIDO),
    lineaA: programa(gl, VS_LINEA_ANILLO, FS_LINEA), vidrio: programa(gl, VS_ESTATICO, FS_VIDRIO), lineaE: programa(gl, VS_ESTATICO, FS_LINEA_EST),
    caja: programa(gl, VS_CAJA, FS_CAJA), puntos: programa(gl, VS_PUNTOS, FS_PUNTOS), piso: programa(gl, VS_PISO, FS_PISO), fondo: programa(gl, VS_FONDO, FS_FONDO),
  };

  // VAO con atributos intercalados
  function vaoDe(datos, tamanos, { dinamico = false } = {}) {
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, datos, dinamico ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    const paso = tamanos.reduce((a, b) => a + b, 0) * 4;
    let off = 0;
    tamanos.forEach((t, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, t, gl.FLOAT, false, paso, off); off += t * 4; });
    gl.bindVertexArray(null);
    return { vao, buf, n: datos.length / (paso / 4) };
  }
  function vaoCajas(instancias) {   // instancias: [x, y, z, giro, sx, sy, sz, r, g, b, emisivo]
    const vao = gl.createVertexArray(), b0 = gl.createBuffer(), b1 = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, b0); gl.bufferData(gl.ARRAY_BUFFER, CUBO, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    const datos = new Float32Array(instancias.flat());
    gl.bindBuffer(gl.ARRAY_BUFFER, b1); gl.bufferData(gl.ARRAY_BUFFER, datos, gl.STATIC_DRAW);
    [[2, 4, 0], [3, 3, 16], [4, 4, 28]].forEach(([loc, t, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, t, gl.FLOAT, false, 44, off); gl.vertexAttribDivisor(loc, 1); });
    gl.bindVertexArray(null);
    return { vao, n: instancias.length, borrar: () => { gl.deleteBuffer(b0); gl.deleteBuffer(b1); gl.deleteVertexArray(vao); } };
  }
  const anillo = { corte: vaoDe(mallaAnillo(true), [3, 3]), entero: vaoDe(mallaAnillo(false), [3, 3]) };
  const bordes = { corte: vaoDe(lineasAnillo(true), [3]), entero: vaoDe(lineasAnillo(false), [3]) };
  const piso = vaoDe(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), [2]);
  const pantalla = vaoDe(new Float32Array([-1, -1, 3, -1, -1, 3]), [2]);
  const N_GAS = 760, N_COMB = 420, N_AIRE = 420, N_LLAMA = 8, N_P = N_GAS + N_COMB + N_AIRE + N_LLAMA;
  const datosP = new Float32Array(N_P * 8), puntos = vaoDe(datosP, [4, 4], { dinamico: true });

  // Ventilador de la base (8 álabes) y quemadores de la campana de calentamiento
  const ventilador = vaoCajas(Array.from({ length: 8 }, (_, i) => { const a = (TAU * i) / 8; return [0.27 * Math.cos(a), -0.2, 0.27 * Math.sin(a), a, 0.3, 0.1, 0.03, 0.55, 0.6, 0.62, 0]; }));
  const quemadores = vaoCajas(Array.from({ length: 8 }, (_, i) => { const a = (TAU * (i + 0.5)) / 8; return [(R_CAL + 0.03) * Math.cos(a), 0.55, (R_CAL + 0.03) * Math.sin(a), a, 0.07, 0.09, 0.09, 0.33, 0.36, 0.38, 1]; }));

  // Texturas: mapas de color y un campo por rollo
  const texMapa = (paradas) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rampa(paradas));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const mapas = { T: texMapa(PARADAS_T), D: texMapa(PARADAS_D) };
  const texCampo = () => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 2, 2, 0, gl.RED, gl.FLOAT, new Float32Array(4));
    return t;
  };

  // Lo que la app escribe; la escena lo lee en cada cuadro
  const estado = {
    rollos: [],                // [{ id, Ri, Ro, H, y0, espiras, sim, vivo, proy }] de abajo hacia arriba
                               // vivo: campo del gemelo (src/campovivo.js, vivoPorRollo); donde cubre el instante se dibuja en vez de sim
                               // proy: proyección del motor desde el último cuadro del gemelo (simular con `inicial`); después de «ahora»
    alturaMax: 5.8, h: 160, critico: -1, seleccion: null, modo: 'T',
    capas: { campanas: true, gas: true, corte: true },
    proceso: { tR: 7, tS: 14, tEnd: 33, Tsat: 680, abierto: true }, tiempo: () => 0,
    autoGiro: false,
    foco: null,                // id del rollo que la cámara enfoca (modo en vivo); null = encuadre de toda la carga
    proyeccion: null,          // () => true cuando el tiempo mostrado es proyección (se dibuja atenuado)
    escalaT: null,             // (lo escribe la escena) { min, max } °C de toda la carga en el instante dibujado; null en dosis
  };

  // Campanas (se rehacen cuando cambia la altura del horno)
  let campanas = null;
  function hacerCampanas(alturaMax) {
    if (campanas) for (const c of Object.values(campanas)) { if (c.vao) { gl.deleteBuffer(c.buf); gl.deleteVertexArray(c.vao); } if (c.lineas) { gl.deleteBuffer(c.lineas.buf); gl.deleteVertexArray(c.lineas.vao); } }
    const hCil = alturaMax + 0.25, hDom = 0.55;
    const domo = Array.from({ length: 13 }, (_, i) => { const a = (PI / 2) * (i / 12); return [Math.max(RC * Math.cos(a), 0), hCil + hDom * Math.sin(a)]; });
    const pInt = [[RC, 0], [RC, hCil], ...domo.slice(1)];
    const tapa = (R, H, ri) => [[R, 0], [R, H - ri], ...Array.from({ length: 7 }, (_, i) => { const a = (PI / 2) * ((i + 1) / 7); return [R - ri + ri * Math.cos(a), H - ri + ri * Math.sin(a)]; }), [0.0001, H]];
    const hCal = hCil + hDom + 0.42, pCal = tapa(R_CAL, hCal, 0.22), pEnf = tapa(R_ENF, hCal - 0.12, 0.14);
    const hacer = (perfil, anillos) => ({ ...vaoDe(revolucion(perfil), [3, 3]), lineas: vaoDe(lineasPerfil(perfil, anillos), [3, 3]), alto: perfil[perfil.length - 1][1] });
    campanas = { interior: hacer(pInt, [0, hCil]), calentamiento: hacer(pCal, [0]), enfriamiento: hacer(pEnf, [0]), hCil };
  }
  hacerCampanas(estado.alturaMax);
  let alturaHecha = estado.alturaMax;

  // ---------- Cámara ----------
  const cam = { az: AZ0, pitch: PITCH0, zoom: 1, dist: 12, ty: 2.6, vAz: 0, vPitch: 0, objetivo: null };
  estado.cam = cam;
  let W = 1, H = 1, dpr = 1, VP = new Float32Array(16), ojo = [0, 0, 0], ejes = null;
  const ajustar = () => {
    const r = lienzo.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1); W = Math.max(1, r.width); H = Math.max(1, r.height);
    lienzo.width = Math.round(W * dpr); lienzo.height = Math.round(H * dpr);
  };
  const ro = new ResizeObserver(ajustar); ro.observe(lienzo); ajustar();

  // ---------- Interacción ----------
  const punteros = new Map();
  let arrastre = null, pasar = null, pinza = 0, ultimaInteraccion = 0;
  const ptr = (e) => { const r = lienzo.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  lienzo.addEventListener('pointerdown', (e) => {
    lienzo.setPointerCapture(e.pointerId);
    punteros.set(e.pointerId, ptr(e));
    if (punteros.size === 1) arrastre = { x: e.clientX, y: e.clientY, mov: 0, t: performance.now() };
    if (punteros.size === 2) { const [a, b] = [...punteros.values()]; pinza = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    cam.objetivo = null; ultimaInteraccion = performance.now();
  });
  lienzo.addEventListener('pointermove', (e) => {
    const p = ptr(e);
    if (punteros.has(e.pointerId)) {
      const prev = punteros.get(e.pointerId); punteros.set(e.pointerId, p);
      if (punteros.size === 2) {
        const [a, b] = [...punteros.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinza > 0) cam.zoom = Math.min(1.9, Math.max(0.42, cam.zoom * (pinza / d)));
        pinza = d; return;
      }
      if (arrastre) {
        const dx = p[0] - prev[0], dy = p[1] - prev[1];
        arrastre.mov += Math.abs(dx) + Math.abs(dy);
        if (arrastre.mov > 4) {
          cam.az += dx * 0.0072; cam.pitch = Math.min(1.25, Math.max(0.02, cam.pitch + dy * 0.0052));
          cam.vAz = dx * 0.0072 * 60; cam.vPitch = 0; lienzo.style.cursor = 'grabbing'; pasar = null; alPasar(null);
        }
      }
      ultimaInteraccion = performance.now();
    } else pasar = p;
  });
  const soltar = (e) => {
    if (!punteros.has(e.pointerId)) return;
    punteros.delete(e.pointerId);
    if (punteros.size === 0) {
      if (arrastre && arrastre.mov <= 4) { const hit = elegir(ptr(e)); alElegir(hit && hit.tipo === 'rollo' ? estado.rollos[hit.k].id : null); }
      arrastre = null; pinza = 0; lienzo.style.cursor = '';
    }
  };
  lienzo.addEventListener('pointerup', soltar);
  lienzo.addEventListener('pointercancel', soltar);
  lienzo.addEventListener('pointerleave', () => { pasar = null; alPasar(null); });
  lienzo.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoom = Math.min(1.9, Math.max(0.42, cam.zoom * Math.exp(e.deltaY * 0.0012))); ultimaInteraccion = performance.now(); }, { passive: false });
  lienzo.addEventListener('dblclick', () => reiniciarVista());
  function reiniciarVista() {
    const vueltas = Math.round((cam.az - AZ0) / TAU);
    cam.objetivo = { az: AZ0 + vueltas * TAU, pitch: PITCH0, zoom: 1 }; cam.vAz = 0;
  }

  // ---------- Selección por rayo (analítica: cilindros, planos y el corte) ----------
  function rayo([px, py]) {
    if (!ejes) return null;
    const x = (px / W) * 2 - 1, y = 1 - (py / H) * 2, t = Math.tan(FOV / 2);
    const d = norm([ejes.f[0] + x * t * (W / H) * ejes.r[0] + y * t * ejes.u[0], ejes.f[1] + x * t * (W / H) * ejes.r[1] + y * t * ejes.u[1], ejes.f[2] + x * t * (W / H) * ejes.r[2] + y * t * ejes.u[2]]);
    return { o: ojo, d };
  }
  const enCuna = (x, z) => { let a = Math.atan2(z, x) - PHI_C; a = ((a + PI) % TAU + TAU) % TAU - PI; return Math.abs(a) <= CUNA; };
  function golpeAnillo(o, d, Ri, Ro, y0, y1, corte) {
    let mejor = null;
    const probar = (t, cara) => {
      if (t <= 1e-4 || (mejor && t >= mejor.t)) return;
      const p = [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]], r = Math.hypot(p[0], p[2]);
      if (p[1] < y0 - 1e-6 || p[1] > y1 + 1e-6 || r < Ri - 1e-6 || r > Ro + 1e-6) return;
      if (cara !== 'corte' && corte && enCuna(p[0], p[2])) return;
      mejor = { t, p, r, rn: (r - Ri) / (Ro - Ri), zn: (p[1] - y0) / (y1 - y0) };
    };
    for (const R of [Ro, Ri]) {
      const a = d[0] * d[0] + d[2] * d[2], b = 2 * (o[0] * d[0] + o[2] * d[2]), c = o[0] * o[0] + o[2] * o[2] - R * R, disc = b * b - 4 * a * c;
      if (disc >= 0 && a > 1e-9) { const s = Math.sqrt(disc); probar((-b - s) / (2 * a), 'cil'); probar((-b + s) / (2 * a), 'cil'); }
    }
    for (const Y of [y0, y1]) if (Math.abs(d[1]) > 1e-9) probar((Y - o[1]) / d[1], 'plano');
    if (corte) for (const a of [PHI_C + CUNA, PHI_C - CUNA]) {
      const n = [-Math.sin(a), 0, Math.cos(a)], den = dot(d, n);
      if (Math.abs(den) < 1e-9) continue;
      const t = -dot(o, n) / den, p = [o[0] + t * d[0], o[2] + t * d[2]];
      if (p[0] * Math.cos(a) + p[1] * Math.sin(a) > 0) probar(t, 'corte');
    }
    return mejor;
  }
  function elegir(pos) {
    const ry = rayo(pos);
    if (!ry) return null;
    const { o, d } = ry, corte = estado.capas.corte;
    let mejor = null;
    const tomar = (g, info) => { if (g && (!mejor || g.t < mejor.t)) mejor = { ...g, ...info }; };
    vista.forEach((v, k) => tomar(golpeAnillo(o, d, v.Ri, v.Ro, v.y0, v.y0 + v.H, corte), { tipo: 'rollo', k }));
    placas.forEach((pl) => tomar(golpeAnillo(o, d, pl.Ri, pl.Ro, pl.y0, pl.y0 + pl.H, corte), { tipo: 'placa' }));
    tomar(golpeAnillo(o, d, R_FOSA, R_BASE, -H_BASE, 0, corte), { tipo: 'base' });
    if (mejor) return mejor;
    if (estado.capas.campanas) {
      const tubos = [['interior', RC, levante.int], ['calentamiento', R_CAL, levante.cal], ['enfriamiento', R_ENF, levante.enf]];
      for (const [cual, R, lv] of tubos) {
        if (lv > 0.5) continue;
        const g = golpeAnillo(o, d, R - 0.03, R, 0, campanas.hCil, corte);
        if (g) return { ...g, tipo: 'campana', cual };
      }
    }
    return null;
  }

  // ---------- Estado visual animado ----------
  const vista = [];             // rollos con geometría suavizada, en el orden de la pila
  const porId = new Map();
  let placas = [];
  const levante = { int: 1, cal: 1, enf: 1 };
  let giroVent = 0, velVent = 0, fuego = 0, aire = 0, tGas = 0, atenuar = 0;
  const semilla = (() => { let a = 1234567; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  const part = Array.from({ length: N_P }, () => ({ u: semilla(), s: semilla(), j1: semilla() * 2 - 1, j2: semilla() * 2 - 1, th: semilla() * TAU }));

  function muestrear(sim, t, modo, destino, g = (x) => normalizar(modo, x)) {
    const f = Math.min(sim.nCuadros - 1, Math.max(0, (t - (sim.t0 || 0)) / sim.dtCuadro)), a = Math.floor(f), b = Math.min(sim.nCuadros - 1, a + 1), w = f - a;
    const src = modo === 'T' ? sim.cuadrosT : sim.cuadrosD;
    for (let k = 0; k < sim.N; k++) destino[k] = g(src[a * sim.N + k] * (1 - w) + src[b * sim.N + k] * w);
    return destino;
  }

  function sincronizar(dt, ahora) {
    const vistos = new Set();
    vista.length = 0;
    estado.rollos.forEach((r) => {
      let v = porId.get(r.id);
      if (!v) { v = { id: r.id, Ri: r.Ri, Ro: r.Ro, H: r.H, y0: r.y0 + 3.2, tex: texCampo(), sim: null, prev: null, tCambio: 0, campo: null, campoPrev: null, resalte: 0, vivo: null, proy: null, fuente: null }; porId.set(r.id, v); }
      v.vivo = r.vivo || null; v.proy = (v.vivo && r.proy) || null;
      const k = 1 - Math.exp(-dt / 0.13), ky = 1 - Math.exp(-dt / 0.16);
      v.Ri += (r.Ri - v.Ri) * k; v.Ro += (r.Ro - v.Ro) * k; v.H += (r.H - v.H) * k; v.y0 += (r.y0 - v.y0) * ky;
      v.espiras = r.espiras;
      if (r.sim !== v.sim) { v.prev = v.sim; v.sim = r.sim; v.tCambio = ahora; }
      const obj = estado.seleccion === r.id ? 1 : pasarId === r.id ? 0.45 : 0;
      v.resalte += (obj - v.resalte) * (1 - Math.exp(-dt / 0.1));
      vistos.add(r.id); vista.push(v);
    });
    for (const [id, v] of porId) if (!vistos.has(id)) { gl.deleteTexture(v.tex); porId.delete(id); }
    placas = [];
    for (let q = 1; q < vista.length; q++) {
      const a = vista[q - 1], b = vista[q];
      placas.push({ Ri: Math.min(a.Ri, b.Ri) * 0.96, Ro: Math.max(a.Ro, b.Ro) + 0.03, y0: b.y0 - PLACA, H: PLACA });
    }
    if (estado.alturaMax !== alturaHecha) { hacerCampanas(estado.alturaMax); alturaHecha = estado.alturaMax; }
  }

  // Proyección desde el gemelo si cubre t (después del último cuadro del gemelo y desde su instante inicial)
  const proyeccionEn = (v, t) => (v.proy && v.vivo && t > v.vivo.tFin && t >= v.proy.t0 - 1e-6 ? v.proy : null);

  // Campo crudo (°C o h-eq) de un rollo en el instante t, en su rejilla: { datos, nr, nz } (datos = null si no hay campo).
  // Escala de temperatura por INSTANTE (como las figuras de Paulina): la escena junta los campos de toda la carga, toma
  // su mínimo y máximo y mapea inferno sobre [mín, máx]; la dosis conserva su escala fija (log10).
  const crudo = (x) => x;
  function campoCrudo(v, t) {
    const s = v.sim, modo = estado.modo, rv = v.vivo;
    // Parte transcurrida del ciclo en vivo: el campo del gemelo (calculado con la T medida), en su rejilla reducida
    if (rv && cubre(rv, t)) {
      v.fuente = 'gemelo';
      if (!v.campoVivo || v.campoVivo.length !== rv.N) v.campoVivo = new Float32Array(rv.N);
      muestrearVivo(rv, t, modo, v.campoVivo, crudo);
      return { datos: v.campoVivo, nr: rv.Nr, nz: rv.Nz };
    }
    // Después de «ahora»: la proyección que arranca del último cuadro del gemelo (sin salto de color en «ahora»)
    const pr = proyeccionEn(v, t);
    if (pr) {
      v.fuente = 'proyeccion';
      if (!v.campoProy || v.campoProy.length !== pr.N) v.campoProy = new Float32Array(pr.N);
      muestrear(pr, t, modo, v.campoProy, crudo);
      return { datos: v.campoProy, nr: pr.Nr, nz: pr.Nz };
    }
    v.fuente = s ? 'modelo' : null;
    if (!s) return { datos: null, nr: 2, nz: 2 };
    if (!v.campo || v.campo.length !== s.N) v.campo = new Float32Array(s.N);
    muestrear(s, t, modo, v.campo, crudo);
    const w = v.prev && v.prev.N === s.N ? Math.min(1, (performance.now() - v.tCambio) / 360) : 1;
    if (w < 1) {
      if (!v.campoPrev || v.campoPrev.length !== s.N) v.campoPrev = new Float32Array(s.N);
      muestrear(v.prev, t, modo, v.campoPrev, crudo);
      for (let k = 0; k < s.N; k++) v.campo[k] = v.campoPrev[k] + (v.campo[k] - v.campoPrev[k]) * suave(w);
    }
    return { datos: v.campo, nr: s.Nr, nz: s.Nz };
  }
  // Mínimo y máximo de temperatura de toda la carga en el instante (°C); si el rango es < 1 °C se abre a ±0.5 °C
  function escalaInstante(campos) {
    let lo = Infinity, hi = -Infinity;
    for (const c of campos) if (c.datos) for (let k = 0; k < c.datos.length; k++) { const x = c.datos[k]; if (x < lo) lo = x; if (x > hi) hi = x; }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    if (hi - lo < 1) { const m = (lo + hi) / 2; lo = m - 0.5; hi = m + 0.5; }
    return { min: lo, max: hi };
  }
  const ceros = new Float32Array(4);
  function subirCampo(v, c, escala) {
    gl.bindTexture(gl.TEXTURE_2D, v.tex);
    if (!c.datos) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 2, 2, 0, gl.RED, gl.FLOAT, ceros); return [2, 2]; }
    if (!v.subida || v.subida.length !== c.datos.length) v.subida = new Float32Array(c.datos.length);
    const d = c.datos, o = v.subida;
    if (estado.modo === 'T' && escala) { const a = escala.min, k = 1 / (escala.max - escala.min); for (let i = 0; i < d.length; i++) o[i] = Math.max(0, Math.min(1, (d[i] - a) * k)); }
    else for (let i = 0; i < d.length; i++) o[i] = normalizar(estado.modo, d[i]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, c.nr, c.nz, 0, gl.RED, gl.FLOAT, o);
    return [c.nr, c.nz];
  }

  // ---------- Partículas ----------
  // Rutas de la atmósfera protectora en el plano (r, y): ventilador → placa difusora → sube por fuera →
  // entra por una placa convectora (o por arriba) → baja por el ojo → ventilador
  function rutas() {
    const n = vista.length;
    if (!n) return [];
    const RoMax = Math.max(...vista.map((v) => v.Ro)), RiMin = Math.min(...vista.map((v) => v.Ri));
    const rA = (RoMax + RC) / 2, wA = Math.max(0.03, (RC - RoMax) / 2 - 0.03), rO = RiMin * 0.5, wO = RiMin * 0.36;
    const top = vista[n - 1].y0 + vista[n - 1].H + 0.2;
    const hacer = (yT, wT, peso) => {
      const pts = [[0.06, -0.3, 'h', 0.03], [0.42, -0.12, 'h', 0.03], [0.6, 0.06, 'h', 0.035], [RC - 0.1, 0.06, 'v', 0.035], [rA, 0.26, 'v', wA], [rA, yT, 'h', wT], [rO, yT, 'v', wO], [rO, 0.0, 'v', wO], [0.06, -0.3, 'h', 0.03]];
      const largos = [0];
      for (let i = 1; i < pts.length; i++) largos.push(largos[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return { pts, largos, L: largos[largos.length - 1], peso };
    };
    const lista = [];
    for (let q = 1; q < n; q++) lista.push(hacer(vista[q].y0 - PLACA / 2, PLACA * 0.32, flujoPlaca(q, n)));
    lista.push(hacer(top, 0.09, FLUJO_CUPULA));
    const total = lista.reduce((s, r) => s + r.peso, 0);
    let acum = 0;
    for (const r of lista) { acum += r.peso / total; r.hasta = acum; }
    return lista;
  }
  function enRuta(ru, s, j1, j2) {
    let i = 1;
    while (i < ru.largos.length - 1 && ru.largos[i] < s) i++;
    const a = ru.pts[i - 1], b = ru.pts[i], w = (s - ru.largos[i - 1]) / Math.max(1e-6, ru.largos[i] - ru.largos[i - 1]);
    let r = a[0] + (b[0] - a[0]) * w, y = a[1] + (b[1] - a[1]) * w;
    const tipo = b[2], ancho = a[3] + (b[3] - a[3]) * w;
    if (tipo === 'v') r += j1 * ancho; else y += j2 * ancho;
    return [Math.max(0.02, r), y];
  }
  function particulas(dt, ahora) {
    const p = estado.proceso, t = estado.tiempo(), vel = 1.05 * Math.sqrt(estado.h / 160) * (t > p.tR + p.tS ? 1.25 : 1);
    const visGas = estado.capas.gas ? Math.max(0, 1 - levante.int * 2.5) : 0;
    const lista = visGas > 0 ? rutas() : [];
    const tt = ahora / 1000;
    let o = 0;
    const poner = (x, y, z, tam, r, g, b, a) => { datosP.set([x, y, z, tam, r, g, b, a], o); o += 8; };
    for (let i = 0; i < N_GAS; i++) {
      const q = part[i];
      if (!lista.length) { poner(0, -50, 0, 0, 0, 0, 0, 0); continue; }
      const ru = lista.find((r) => q.u <= r.hasta) || lista[lista.length - 1];
      const s = (q.s * ru.L + vel * tt * (0.85 + 0.3 * q.j2 * q.j2)) % ru.L;
      const [r, y] = enRuta(ru, s, q.j1, q.j2), th = q.th + 0.07 * s;
      const brillo = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(q.th * 7 + tt * 1.3));
      poner(r * Math.cos(th), y, r * Math.sin(th), 0.036, 0.2 * brillo, 0.66 * brillo, 0.95 * brillo, 0.85 * visGas);
    }
    // Gases de combustión: suben en espiral entre la campana interior y la de calentamiento
    const hC = campanas.calentamiento.alto - 0.35, visC = estado.capas.gas && estado.capas.campanas ? fuego * (1 - levante.cal) : 0;
    for (let i = 0; i < N_COMB; i++) {
      const q = part[N_GAS + i], y = ((q.s * hC + 0.55 * tt * (0.7 + 0.5 * q.u)) % hC) + 0.25, r = RC + 0.07 + (R_CAL - RC - 0.14) * (0.5 + 0.5 * q.j1);
      const th = q.th + 0.42 * y + 0.25 * tt, f = 1 - y / (hC + 0.3), a = visC * (0.25 + 0.75 * f) * Math.min(1, (y - 0.25) * 3);
      poner(r * Math.cos(th), y + levante.cal * 9, r * Math.sin(th), 0.05, 1, 0.42 + 0.3 * f, 0.08, a);
    }
    // Aire de enfriamiento: sube pegado a la campana interior dentro de la de enfriamiento
    const hE = campanas.enfriamiento.alto - 0.3, visE = estado.capas.gas && estado.capas.campanas ? aire * (1 - levante.enf) : 0;
    for (let i = 0; i < N_AIRE; i++) {
      const q = part[N_GAS + N_COMB + i], y = ((q.s * hE + 0.9 * tt * (0.7 + 0.5 * q.u)) % hE) + 0.2, r = RC + 0.05 + (R_ENF - RC - 0.1) * (0.5 + 0.5 * q.j1);
      const th = q.th + 0.2 * y, a = visE * 0.55 * Math.min(1, (y - 0.2) * 3) * (1 - y / (hE + 0.3));
      poner(r * Math.cos(th), y + levante.enf * 9, r * Math.sin(th), 0.04, 0.72, 0.88, 0.98, a);
    }
    // Llamas de los quemadores
    for (let i = 0; i < N_LLAMA; i++) {
      const a = (TAU * (i + 0.5)) / 8, parpadeo = 0.75 + 0.25 * Math.sin(tt * 9 + i * 1.7);
      poner((R_CAL - 0.08) * Math.cos(a), 0.55 + levante.cal * 9, (R_CAL - 0.08) * Math.sin(a), 0.42, 1, 0.5, 0.1, (estado.capas.campanas ? 0.55 : 0) * fuego * (1 - levante.cal) * parpadeo);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, puntos.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, datosP);
  }

  // ---------- Etiquetas HTML proyectadas ----------
  const etiquetas = { frio: document.createElement('div'), pos: [] };
  etiquetas.frio.className = 'e3d frio'; etiquetas.frio.innerHTML = '<i></i><span>Punto frío</span>';
  capa.appendChild(etiquetas.frio);
  function proyectar(p) {
    const x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13], w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];
    return w > 0 ? [((x / w + 1) / 2) * W, ((1 - y / w) / 2) * H] : null;
  }
  const colocar = (el, xy, vis) => { el.style.opacity = vis && xy ? 1 : 0; if (xy) el.style.transform = `translate(${xy[0].toFixed(1)}px, ${xy[1].toFixed(1)}px)`; };
  function actualizarEtiquetas() {
    while (etiquetas.pos.length < vista.length) { const el = document.createElement('div'); el.className = 'e3d pos'; capa.appendChild(el); etiquetas.pos.push(el); }
    const der = ejes ? ejes.r : [1, 0, 0], thD = Math.atan2(der[2], der[0]);
    etiquetas.pos.forEach((el, k) => {
      const v = vista[k];
      if (!v) return colocar(el, null, false);
      const txt = String(k + 1);
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('critico', k === estado.critico);
      el.classList.toggle('sel', estado.seleccion === v.id);
      const r = Math.max(v.Ro, RC) + 0.25;
      colocar(el, proyectar([r * Math.cos(thD), v.y0 + v.H / 2, r * Math.sin(thD)]), true);
    });
    const c = vista[estado.critico];
    if (c && c.sim && estado.capas.corte) {
      // malla nodal de Paulina (nodos en los bordes) o de celdas centradas (v0.3)
      const s = c.sim;
      const fr = s.nodal ? s.frio.i / (s.Nr - 1) : (s.frio.i + 0.5) / s.Nr, fz = s.nodal ? s.frio.j / (s.Nz - 1) : (s.frio.j + 0.5) / s.Nz;
      const r = c.Ri + fr * (c.Ro - c.Ri), y = c.y0 + fz * c.H;
      const caras = [[PHI_C + CUNA, -1], [PHI_C - CUNA, 1]].map(([a, sg]) => {
        const p = [r * Math.cos(a), y, r * Math.sin(a)], n = [-Math.sin(a) * sg, 0, Math.cos(a) * sg];
        return { p, vis: dot(n, norm(sub(ojo, p))) };
      }).sort((a, b) => b.vis - a.vis);
      colocar(etiquetas.frio, proyectar(caras[0].p), caras[0].vis > 0.08);
    } else colocar(etiquetas.frio, null, false);
  }

  // ---------- Dibujo ----------
  let pasarId = null, ultimoPase = 0;
  const usar = (p) => { gl.useProgram(p.p); return p.u; };
  const comunes = (u) => { gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform3fv(u.uCam, ojo); gl.uniform3fv(u.uLuz, LUZ); gl.uniform1f(u.uCorte, estado.capas.corte ? 1 : 0); };
  const LUZ = norm([-0.45, 0.85, 0.5]);
  const C = { base: hex('#1c2326'), sello: hex('#0d1012'), difusora: hex('#3b464b'), placa: hex('#56636a'), cubo: hex('#6b777d') };

  function dibujarAnillo(u, g, H, y0, Ri, Ro) { gl.uniform4f(u.uGeo, Ri, Ro, H, y0); gl.drawArrays(gl.TRIANGLES, 0, g.n); }

  let raf = 0, previo = performance.now(), visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(lienzo);
  function cuadro(ahora) {
    raf = requestAnimationFrame(cuadro);
    const dt = Math.min(0.25, (ahora - previo) / 1000); previo = ahora;
    estado.fps = estado.fps ? estado.fps * 0.95 + 0.05 / Math.max(1e-3, dt) : 1 / Math.max(1e-3, dt);
    if (!visible || document.hidden) return;
    sincronizar(dt, ahora);
    const p = estado.proceso, t = estado.tiempo();

    // Campanas: bajan en orden (interior, luego la de afuera) y suben al revés
    const abierto = typeof p.abierto === 'function' ? p.abierto() : p.abierto, finSat = p.tR + p.tS;
    // Hornos sin cambio de campana (Pesquería, confirmado por Max): la de calentamiento se queda durante el enfriamiento
    // con los quemadores apagados y se levanta solo al final; la de enfriamiento no se usa.
    const cambia = p.cambiaCampana !== false, conCal = (tt) => tt < finSat || !cambia;
    const quiere = { int: abierto ? 1 : 0, cal: !abierto && conCal(t) ? 0 : 1, enf: !abierto && !conCal(t) ? 0 : 1 };
    const meta = { ...quiere };
    if (levante.int > 0.06) { meta.cal = 1; meta.enf = 1; }
    if (quiere.int === 1 && (levante.cal < 0.97 || levante.enf < 0.97)) meta.int = 0;
    if (quiere.enf === 0 && levante.cal < 0.97) meta.enf = 1;
    if (quiere.cal === 0 && levante.enf < 0.97) meta.cal = 1;
    for (const k of ['int', 'cal', 'enf']) { const d = meta[k] - levante[k]; levante[k] += Math.sign(d) * Math.min(Math.abs(d), dt * 1.15); }
    const cerrado = levante.int < 0.02 && (conCal(t) ? levante.cal < 0.02 : levante.enf < 0.02);
    estado.cerrado = !estado.capas.campanas || abierto || cerrado;

    // Ventilador, quemadores y aire de enfriamiento
    tGas = p.gasT ? p.gasT(t) : 30;
    velVent += ((levante.int < 0.1 ? (t > finSat ? 1.3 : 1) : 0) - velVent) * (1 - Math.exp(-dt / 0.6));
    giroVent += velVent * dt * 14;
    const objFuego = levante.cal < 0.5 ? (t < p.tR ? 1 : t < finSat ? 0.38 : 0) : 0;
    fuego += (objFuego - fuego) * (1 - Math.exp(-dt / 0.35));
    const objAire = levante.enf < 0.5 ? Math.max(0.25, Math.min(1, (tGas - 40) / Math.max(1, p.Tsat - 40))) : 0;
    aire += (objAire - aire) * (1 - Math.exp(-dt / 0.35));
    atenuar += ((estado.proyeccion && estado.proyeccion() ? 1 : 0) - atenuar) * (1 - Math.exp(-dt / 0.2));

    // Cámara: encuadre según si las campanas están puestas
    if (cam.objetivo) {
      const k = 1 - Math.exp(-dt / 0.18);
      for (const c of ['az', 'pitch', 'zoom']) cam[c] += (cam.objetivo[c] - cam[c]) * k;
      if (Math.abs(cam.az - cam.objetivo.az) < 1e-3 && Math.abs(cam.zoom - cam.objetivo.zoom) < 1e-3) cam.objetivo = null;
    } else if (!arrastre) {
      cam.az += cam.vAz * dt; cam.vAz *= Math.exp(-dt * 3.2);
      if (estado.autoGiro && performance.now() - ultimaInteraccion > 1200) cam.az += dt * 0.16;
    }
    const pila = vista.length ? vista[vista.length - 1].y0 + vista[vista.length - 1].H : 1;
    const puesto = estado.capas.campanas ? 1 - Math.min(levante.int, levante.cal * levante.enf) : 0;
    const arriba = Math.max(pila + 0.3, 3) + puesto * Math.max(0, campanas.calentamiento.alto - pila - 0.3);
    const medio = (arriba + 0.3 + H_BASE) / 2 + 0.15;                                  // medio alto a encuadrar, con margen
    const distAlto = medio / Math.tan(FOV / 2) + 1.2;
    const distAncho = (R_BASE + 0.3) / (Math.tan(FOV / 2) * (W / H)) + 1.6;            // pantallas angostas: manda el ancho
    let objDist = Math.max(distAlto, distAncho), objTy = (arriba - H_BASE) / 2 - 0.1;
    const enfocado = estado.foco && vista.find((v) => v.id === estado.foco);
    if (enfocado) {   // modo en vivo: la cámara se acerca al rollo elegido (sin salirse del ancho de la campana)
      objTy = enfocado.y0 + enfocado.H / 2;
      objDist = Math.max(distAncho * 0.78, Math.max(enfocado.H, 1.2) / Math.tan(FOV / 2) + 2.4);
    }
    const kc = 1 - Math.exp(-dt / 0.5);
    cam.dist += (objDist - cam.dist) * kc; cam.ty += (objTy - cam.ty) * kc;
    const d = cam.dist * cam.zoom, cp = Math.cos(cam.pitch);
    const objetivo = [0, cam.ty, 0];
    ojo = [d * cp * Math.cos(cam.az), cam.ty + d * Math.sin(cam.pitch), d * cp * Math.sin(cam.az)];
    const f = norm(sub(objetivo, ojo)), r = norm(cross(f, [0, 1, 0])), uu = cross(r, f);
    ejes = { f, r, u: uu };
    VP = mult(perspectiva(FOV, W / H, 0.1, 120), mirar(ojo, objetivo));

    // Selección al pasar el puntero (una vez por cuadro como máximo)
    if (pasar && !arrastre && ahora - ultimoPase > 40) {
      ultimoPase = ahora;
      const hit = elegir(pasar);
      pasarId = hit && hit.tipo === 'rollo' ? vista[hit.k].id : null;
      lienzo.style.cursor = hit && hit.tipo === 'rollo' ? 'pointer' : '';
      alPasar(hit ? { ...hit, x: pasar[0], y: pasar[1], id: hit.tipo === 'rollo' ? vista[hit.k].id : null } : null);
    }
    if (!pasar) pasarId = null;

    particulas(dt, ahora);
    gl.viewport(0, 0, lienzo.width, lienzo.height);
    gl.clearColor(...FONDO, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const calor = Math.max(0, Math.min(1, (tGas - 250) / 450));

    // Fondo y piso
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    let u = usar(pr.fondo); gl.uniform1f(u.uBrillo, calor); gl.bindVertexArray(pantalla.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    u = usar(pr.piso); comunes(u); gl.uniform1f(u.uY, -H_BASE); gl.uniform1f(u.uBrillo, calor * (1 - levante.cal)); gl.bindVertexArray(piso.vao); gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Base, sello de arena, placa difusora, placas convectoras y cubo del ventilador
    const malla = estado.capas.corte ? anillo.corte : anillo.entero;
    u = usar(pr.solido); comunes(u); gl.bindVertexArray(malla.vao);
    const pieza = (col, costillas, H, y0, Ri, Ro) => { gl.uniform3fv(u.uColor, col); gl.uniform1f(u.uCostillas, costillas); dibujarAnillo(u, malla, H, y0, Ri, Ro); };
    pieza(C.base, 0, H_BASE, -H_BASE, R_FOSA, R_BASE);
    pieza(C.sello, 0, 0.025, 0, RC - 0.07, RC + 0.07);
    pieza(C.difusora, 24, PLACA_BASE, 0, 0.3, RC - 0.08);
    for (const pl of placas) pieza(C.placa, 16, pl.H, pl.y0, pl.Ri, pl.Ro);
    pieza(C.cubo, 0, 0.14, -0.3, 0.001, 0.1);
    u = usar(pr.caja); comunes(u); gl.uniform3f(u.uDesp, 0, 0, 0); gl.uniform1f(u.uGiro, giroVent); gl.uniform1f(u.uAlfa, 1); gl.uniform1f(u.uFuego, 0);
    gl.bindVertexArray(ventilador.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, ventilador.n);

    // Rollos con su campo
    u = usar(pr.campo); comunes(u);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mapas[estado.modo]); gl.uniform1i(u.uMapa, 1);
    gl.uniform1i(u.uCampo, 0);
    const campos = vista.map((v) => campoCrudo(v, t));
    const escala = estado.modo === 'T' ? escalaInstante(campos) : null;
    estado.escalaT = escala;   // mín y máx (°C) de la carga en el instante que se dibuja: la leyenda los lee
    for (let q = 0; q < vista.length; q++) {
      const v = vista[q];
      gl.activeTexture(gl.TEXTURE0);
      const [nr, nz] = subirCampo(v, campos[q], escala);
      gl.useProgram(pr.campo.p);
      gl.uniform2f(u.uTam, nr, nz); gl.uniform1f(u.uEspiras, Math.min(v.espiras || 40, 46)); gl.uniform1f(u.uResalte, v.resalte); gl.uniform1f(u.uAtenuar, atenuar);
      gl.bindVertexArray(malla.vao); dibujarAnillo(u, malla, v.H, v.y0, v.Ri, v.Ro);
    }

    // Aristas de los rollos y las placas
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    u = usar(pr.lineaA); comunes(u);
    const borde = estado.capas.corte ? bordes.corte : bordes.entero;
    gl.bindVertexArray(borde.vao);
    for (const v of vista) {
      gl.uniform4f(u.uColorL, ...(v.resalte > 0.5 ? [1, 0.6, 0] : [0.85, 0.88, 0.9]), 0.1 + 0.4 * v.resalte);
      gl.uniform4f(u.uGeo, v.Ri, v.Ro, v.H, v.y0); gl.drawArrays(gl.LINES, 0, borde.n);
    }
    gl.uniform4f(u.uColorL, 0.85, 0.88, 0.9, 0.07);
    for (const pl of placas) { gl.uniform4f(u.uGeo, pl.Ri, pl.Ro, pl.H, pl.y0); gl.drawArrays(gl.LINES, 0, borde.n); }
    gl.uniform4f(u.uGeo, R_FOSA, R_BASE, H_BASE, -H_BASE); gl.drawArrays(gl.LINES, 0, borde.n);

    // Campanas translúcidas y gases (de afuera hacia adentro las caras traseras, luego al revés las delanteras)
    const mostrar = estado.capas.campanas;
    const alfa = (lv) => 1 - suave(Math.min(1, lv * 1.25));
    const despl = (lv) => suave(lv) * 8.5;
    const brilloInt = Math.max(0, Math.min(1, (tGas - 450) / 330));
    const capasVidrio = [
      { c: campanas.calentamiento, lv: levante.cal, col: hex('#5b5552'), emi: [0.5 * fuego + 0.2 * calor, 0.13 * fuego + 0.05 * calor, 0.02], base: 0.07 },
      { c: campanas.enfriamiento, lv: levante.enf, col: hex('#4f6a78'), emi: [0.03 * aire, 0.07 * aire, 0.1 * aire], base: 0.06 },
      { c: campanas.interior, lv: levante.int, col: hex('#8d999e'), emi: [0.42 * brilloInt, 0.07 * brilloInt, 0.01], base: 0.05 },
    ];
    const vidrio = (cv, cara) => {
      if (!mostrar || cv.lv > 0.99) return;
      const uv = usar(pr.vidrio); comunes(uv);
      gl.uniform3f(uv.uDesp, 0, despl(cv.lv), 0); gl.uniform3fv(uv.uColor, cv.col); gl.uniform3fv(uv.uEmisivo, cv.emi);
      gl.uniform1f(uv.uAlfa, alfa(cv.lv)); gl.uniform1f(uv.uBase, cv.base);
      gl.enable(gl.CULL_FACE); gl.cullFace(cara);
      gl.bindVertexArray(cv.c.vao); gl.drawArrays(gl.TRIANGLES, 0, cv.c.n);
      gl.disable(gl.CULL_FACE);
    };
    const lineasCampana = (cv) => {
      if (!mostrar || cv.lv > 0.99) return;
      const ul = usar(pr.lineaE); comunes(ul);
      gl.uniform3f(ul.uDesp, 0, despl(cv.lv), 0); gl.uniform4f(ul.uColorL, 0.83, 0.85, 0.86, 0.16 * alfa(cv.lv));
      gl.bindVertexArray(cv.c.lineas.vao); gl.drawArrays(gl.LINES, 0, cv.c.lineas.n);
    };
    const dibujarPuntos = (desde, n) => {
      const up = usar(pr.puntos); gl.uniformMatrix4fv(up.uVP, false, VP); gl.uniform1f(up.uEscala, (lienzo.height / 2) / Math.tan(FOV / 2));
      gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(puntos.vao); gl.drawArrays(gl.POINTS, desde, n); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    };
    vidrio(capasVidrio[0], gl.FRONT); vidrio(capasVidrio[1], gl.FRONT); vidrio(capasVidrio[2], gl.FRONT);
    dibujarPuntos(0, N_GAS);
    vidrio(capasVidrio[2], gl.BACK); lineasCampana(capasVidrio[2]);
    if (mostrar && levante.cal < 0.99) {
      u = usar(pr.caja); comunes(u); gl.uniform3f(u.uDesp, 0, despl(levante.cal), 0); gl.uniform1f(u.uGiro, 0); gl.uniform1f(u.uAlfa, alfa(levante.cal)); gl.uniform1f(u.uFuego, fuego);
      gl.bindVertexArray(quemadores.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, quemadores.n);
    }
    dibujarPuntos(N_GAS, N_COMB + N_AIRE + N_LLAMA);
    vidrio(capasVidrio[1], gl.BACK); lineasCampana(capasVidrio[1]);
    vidrio(capasVidrio[0], gl.BACK); lineasCampana(capasVidrio[0]);
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    actualizarEtiquetas();
  }
  raf = requestAnimationFrame(cuadro);

  // Lectura del campo que se dibuja ahora (pruebas y diagnóstico): por rollo, de dónde sale y su T media (°C), y la T
  // media del modelo planeado en el mismo instante. No toca la GPU.
  const media = (a) => { let x = 0; for (const v of a) x += v; return a.length ? x / a.length : null; };
  // t: instante a leer (por defecto el que se muestra). fuente: 'gemelo' | 'proyeccion' (motor desde el gemelo) | 'modelo'.
  function lectura(t = estado.tiempo()) {
    return vista.map((v) => {
      const modelo = v.sim ? media(muestrear(v.sim, t, 'T', new Float32Array(v.sim.N), (x) => x)) : null;
      const gemelo = v.vivo && cubre(v.vivo, t) ? media(muestrearVivo(v.vivo, t, 'T', new Float32Array(v.vivo.N))) : null;
      const pr = gemelo === null ? proyeccionEn(v, t) : null, proy = pr ? media(muestrear(pr, t, 'T', new Float32Array(pr.N), (x) => x)) : null;
      return { id: v.id, t, fuente: gemelo !== null ? 'gemelo' : proy !== null ? 'proyeccion' : v.sim ? 'modelo' : null, mediaT: gemelo ?? proy ?? modelo, mediaModelo: modelo,
        tFinGemelo: v.vivo ? v.vivo.tFin : null, t0Proyeccion: v.proy ? v.proy.t0 : null };
    });
  }

  return {
    estado, reiniciarVista, proyectar, lectura,
    destruir() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); etiquetas.frio.remove(); etiquetas.pos.forEach((e) => e.remove()); const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); },
  };
}
