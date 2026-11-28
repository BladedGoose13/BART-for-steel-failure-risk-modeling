// Perfilador de termopares de prueba (EJEMPLO). Simula 3 termopares enterrados en la carga de UNA base a la vez:
// punto frío (celda de menor dosis del rollo de abajo), medio (centro del rollo) y borde (esquina exterior de arriba).
// La T sale del motor r–z incremental (crearGemelo de src/engine.js) alimentado con la curva del gas del ciclo,
// más ruido de medición. Se publica por MQTT como nodo de borde Sparkplug aparte (Perfilador1), con el
// dispositivo = base, a menor cadencia (radio/telemetría de prueba).
//
// Con base fija (--perfilador B07) el dispositivo vive mientras el ciclo esté activo (calentamiento, saturación o
// enfriamiento); sin base, el perfilador elige una base en saturación (o calentamiento) y salta a otra al terminar.

import { crearGemelo, gas as gasPlan, T0 } from '../../../src/engine.js';
import { crearRng } from '../../../gateway/src/rng.js';
import { METRICAS_PERFILADOR } from './catalogo.js';
import { FACTOR_H_SIN_VENTILADOR } from './fisica.js';

const H = 3600 * 1000;
const PASO_SIM_S = 120;               // paso con el que se alimenta el gemelo (s simulados)
const MALLA = { Nr: 10, Nz: 10 };
const SIGMA = 0.5;                    // °C, ruido del termopar de prueba (ejemplo)
const r1 = (v) => Math.round(v * 10) / 10;

export class Perfilador {
  constructor({ planta, nodo, baseFija = null, semilla = 42 }) {
    this.planta = planta; this.nodo = nodo; this.baseFija = baseFija;
    this.base = baseFija; this.cicloId = null; this.gemelo = null; this.p = null; this.hOriginal = null; this.tSim = 0; this.tCalent = 0;
    this.rng = crearRng(semilla + 555);
    this.ultimo = null;
  }

  _elegir() {
    if (this.baseFija) return this.baseFija;
    if (this.base && this.planta.activa(this.base) && !this.planta.detenida(this.base)) return this.base;
    const libres = this.planta.nombres.filter((b) => !this.planta.detenida(b));
    return libres.find((b) => this.planta.fase(b) === 'saturacion') || libres.find((b) => this.planta.fase(b) === 'calentamiento')
      || libres.find((b) => this.planta.activa(b)) || null;
  }

  async cambiarBase(base) {
    if (base && !this.planta.existe(base)) throw new Error(`base desconocida: ${base}`);
    await this._apagar();
    this.baseFija = base; this.base = base;
  }

  async _apagar() {
    if (this.base && this.nodo.dispositivoVivo(this.base)) await this.nodo.muerteDispositivo(this.base);
    this.gemelo = null; this.cicloId = null; this.ultimo = null;
  }

  _crearGemelo(ciclo) {
    const { c } = this.planta.detalle(this.base);
    this.p = { ...c.params[0], hCaras: [...c.params[0].hCaras] };       // copia: el h se baja sin ventilador
    this.hOriginal = [...this.p.hCaras];
    this.tCalent = c.tInicioSat - this.p.tRampa;
    this.gemelo = crearGemelo(this.p, undefined, MALLA);
    this.tSim = c.inicio + this.tCalent * H;                           // el rollo arranca a T0 al inicio del calentamiento
    this.cicloId = ciclo.id;
  }

  // Avanza el gemelo hasta el reloj simulado actual
  _avanzar() {
    const { c } = this.planta.detalle(this.base);
    const ahora = this.planta.reloj.ahora();
    const sinVent = this.planta.tieneFalla(this.base, 'ventilador_detenido');
    this.p.hCaras = this.hOriginal.map((h) => (sinVent ? h * FACTOR_H_SIN_VENTILADOR : h));
    while (this.tSim < ahora - 1) {
      const dt = Math.min(PASO_SIM_S * 1000, ahora - this.tSim);
      const hMedio = (this.tSim + dt / 2 - c.inicio) / H - this.tCalent;            // h desde el inicio del calentamiento
      this.gemelo.avanzar(dt / 1000, hMedio < 0 ? T0 : gasPlan(hMedio, this.p));
      this.tSim += dt;
    }
  }

  // Un ciclo de publicación. Devuelve las lecturas publicadas o null.
  async tick() {
    const elegida = this._elegir();
    if (elegida !== this.base) { await this._apagar(); this.base = elegida; }
    if (!this.base) return null;
    const info = this.planta.info(this.base);
    if (!this.planta.activa(this.base) || this.planta.detenida(this.base)) { await this._apagar(); return null; }
    if (!this.gemelo || this.cicloId !== info.ciclo.id) this._crearGemelo(info.ciclo);
    this._avanzar();

    const { Nr, Nz } = MALLA, T = this.gemelo.T;
    const frio = this.gemelo.estado().Tfrio, medio = T[(Nz >> 1) * Nr + (Nr >> 1)], borde = T[(Nz - 1) * Nr + (Nr - 1)];
    const lecturas = {
      'TC_Carga/PuntoFrio': { v: r1(frio + SIGMA * this.rng.normal()), q: 'good' },
      'TC_Carga/Medio': { v: r1(medio + SIGMA * this.rng.normal()), q: 'good' },
      'TC_Carga/Borde': { v: r1(borde + SIGMA * this.rng.normal()), q: 'good' },
    };
    this.ultimo = { base: this.base, ...lecturas };
    if (!this.nodo.dispositivoVivo(this.base)) await this.nodo.nacerDispositivo(this.base, METRICAS_PERFILADOR, lecturas);
    else await this.nodo.datos(this.base, lecturas);
    return { base: this.base, lecturas };
  }

  // Tras un NCMD de rebirth
  async renacer() {
    if (this.base && this.ultimo && this.nodo.dispositivoVivo(this.base)) {
      const v = Object.fromEntries(Object.entries(this.ultimo).filter(([k]) => k !== 'base'));
      this.nodo.dispositivos.get(this.base).vivo = false;
      await this.nodo.nacerDispositivo(this.base, METRICAS_PERFILADOR, v);
    }
  }
}
