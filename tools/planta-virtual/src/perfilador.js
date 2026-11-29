// Perfilador de termopares de prueba (EJEMPLO). Simula 3 termopares enterrados en la carga de UNA base a la vez:
// punto frío (celda de menor dosis del rollo de abajo), medio (centro del rollo) y borde (esquina exterior de arriba).
// La T sale del modelo térmico de la carga de la planta (PlantaFisica.modeloCarga: motor r–z con el gas de alimentación
// del ciclo y h = h_nom · factorHVentilador(rpm), src/ventilador.js), más ruido de medición. Se publica por MQTT como nodo de borde Sparkplug aparte (Perfilador1), con el
// dispositivo = base, a menor cadencia (radio/telemetría de prueba).
//
// Con base fija (--perfilador B07) el dispositivo vive mientras el ciclo esté activo (calentamiento, saturación o
// enfriamiento); sin base, el perfilador elige una base en saturación (o calentamiento) y salta a otra al terminar.

import { crearRng } from '../../../gateway/src/rng.js';
import { METRICAS_PERFILADOR } from './catalogo.js';

const SIGMA = 0.5;                    // °C, ruido del termopar de prueba (ejemplo)
const r1 = (v) => Math.round(v * 10) / 10;

export class Perfilador {
  constructor({ planta, nodo, baseFija = null, semilla = 42 }) {
    this.planta = planta; this.nodo = nodo; this.baseFija = baseFija;
    this.base = baseFija; this.cicloId = null; this.gemelo = null;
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

  // Motor del rollo de abajo (posición 1) en el modelo de la carga de la planta, puesto al día
  _avanzar(ciclo) {
    this.gemelo = this.planta.modeloCarga(this.base).gemelos[0];
    this.cicloId = ciclo.id;
  }

  // Un ciclo de publicación. Devuelve las lecturas publicadas o null.
  async tick() {
    const elegida = this._elegir();
    if (elegida !== this.base) { await this._apagar(); this.base = elegida; }
    if (!this.base) return null;
    const info = this.planta.info(this.base);
    if (!this.planta.activa(this.base) || this.planta.detenida(this.base)) { await this._apagar(); return null; }
    this._avanzar(info.ciclo);

    const { Nr, Nz } = this.gemelo, T = this.gemelo.T;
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
