// Normalizador: calidad, rango físico, datos viejos y alarmas con histéresis (sin spam: solo se emite
// al cambiar activa true <-> false). Es independiente del conector y del servidor; el reloj se inyecta.

import { RANGOS, REGLAS, SEVERIDAD } from './reglas.js';

const FASES_CON_CAMPANA = new Set(['calentamiento', 'saturacion', 'enfriamiento']);

export class Normalizador {
  // alAlarma(alarma): { base, t, codigo, severidad, variable, mensaje, activa }  (t en ms)
  constructor({ reglas = {}, rangos = {}, alAlarma = () => {} } = {}) {
    this.reglas = { ...REGLAS, ...reglas };
    this.rangos = { ...RANGOS, ...rangos };
    this.alAlarma = alAlarma;
    this.bases = new Map();     // base -> { horno, gas, fase, vars: Map }
    this.alarmas = new Map();   // clave -> { activa, lado? }
  }

  _b(base) {
    let b = this.bases.get(base);
    if (!b) { b = { horno: null, gas: null, fase: 'inactiva', vars: new Map(), desvDesde: null }; this.bases.set(base, b); }
    return b;
  }

  // Contexto que viene del ciclo (campana puesta o no) y del tipo de horno.
  fijarBase(base, { fase, gas, horno } = {}, t = 0) {
    const b = this._b(base);
    if (fase !== undefined) b.fase = fase;
    if (gas !== undefined) b.gas = gas;
    if (horno !== undefined) b.horno = horno;
    for (const variable of ['vent_rpm', 'H2_pct', 'punto_rocio']) {
      const v = b.vars.get(variable);
      if (v) this._reglasDeProceso(base, b, variable, v.valor, t);
    }
  }

  alarmasActivas() {
    return [...this.alarmas.entries()].filter(([, a]) => a.activa).map(([k]) => k);
  }

  _setAlarma(base, codigo, variable, activa, t, mensaje, lado) {
    const clave = `${base}|${codigo}|${variable || ''}`;
    const previa = this.alarmas.get(clave);
    if ((previa?.activa || false) === activa) return;     // sin cambio: no se repite
    this.alarmas.set(clave, { activa, lado });
    this.alAlarma({ base, t, codigo, severidad: SEVERIDAD[codigo], variable: variable || null, mensaje, activa });
  }

  // Procesa una lectura del conector; devuelve la lectura con la calidad final.
  procesar(lec) {
    const { base, variable, valor, t } = lec;
    const b = this._b(base);
    let calidad = lec.calidad;
    const num = typeof valor === 'number' && Number.isFinite(valor);
    let v = b.vars.get(variable);
    if (!v) { v = { valor, t, tCambio: t, calidad, congelada: false }; b.vars.set(variable, v); }
    else {
      if (valor !== v.valor) { v.tCambio = t; }
      v.valor = valor; v.t = t;
    }
    v.periodoMs = this._periodo(variable, lec.origen);

    // Rango físico
    const rango = this.rangos[variable];
    if (num && rango) {
      const [lo, hi] = rango, m = this.reglas.histeresisRangoPct * (hi - lo);
      const clave = `${base}|SENSOR_FUERA_RANGO|${variable}`;
      const previa = this.alarmas.get(clave);
      if (valor < lo || valor > hi) {
        calidad = 'bad';
        this._setAlarma(base, 'SENSOR_FUERA_RANGO', variable, true, t,
          `${variable} = ${valor} fuera del rango físico [${lo}, ${hi}]`, valor < lo ? 'bajo' : 'alto');
      } else if (previa?.activa) {
        const limpio = previa.lado === 'alto' ? valor <= hi - m : valor >= lo + m;
        if (limpio) this._setAlarma(base, 'SENSOR_FUERA_RANGO', variable, false, t, `${variable} de vuelta en rango`);
        else calidad = 'bad';
      }
    }

    // Datos viejos / congelados
    if (num && this._puedeCongelarse(variable, valor)) {
      const limite = this.reglas.factorCongelado * v.periodoMs;
      if (t - v.tCambio > limite) {
        v.congelada = true;
        if (calidad === 'good') calidad = 'uncertain';
        this._setAlarma(base, 'SENSOR_CONGELADO', variable, true, t, `Sin cambio en ${Math.round((t - v.tCambio) / 1000)} s`);
      } else if (v.congelada) {
        v.congelada = false;
        this._setAlarma(base, 'SENSOR_CONGELADO', variable, false, t, `${variable} volvió a cambiar`);
      }
    }
    v.calidad = calidad;

    if (num) {
      this._reglasDeProceso(base, b, variable, valor, t);
      if (variable === 'T_gas_pv' || variable === 'T_gas_sp') this._desviacion(base, b, t);
    }
    return { ...lec, calidad };
  }

  // Periodo esperado entre lecturas: los nodos de ingesta y algunas variables lentas (T_carga) publican menos seguido
  _periodo(variable, origen) {
    if (origen === 'ingesta') return this.reglas.periodoIngestaMs;
    return this.reglas.periodoVariableMs?.[variable] ?? this.reglas.periodoEsperadoMs;
  }

  _puedeCongelarse(variable, valor) {
    if (this.reglas.exentasCongelado.includes(variable)) return false;
    return !(this.reglas.valoresEstables[variable] || []).includes(valor);   // p. ej. ventilador parado = 0 rpm
  }

  _reglasDeProceso(base, b, variable, valor, t) {
    const conCampana = FASES_CON_CAMPANA.has(b.fase);
    if (variable === 'vent_rpm') {
      const min = this.reglas.ventiladorMinRpm;
      const activa = conCampana && valor < min;
      const limpiar = !conCampana || valor >= min * 1.5;
      if (activa) this._setAlarma(base, 'VENTILADOR_DETENIDO', 'vent_rpm', true, t, `Ventilador a ${Math.round(valor)} rpm con campana puesta`);
      else if (limpiar) this._setAlarma(base, 'VENTILADOR_DETENIDO', 'vent_rpm', false, t, 'Ventilador restablecido');
    } else if (variable === 'H2_pct') {
      const min = this.reglas.h2MinPct[b.gas];
      if (min === undefined) return;
      if (conCampana && valor < min) this._setAlarma(base, 'ATMOSFERA', 'H2_pct', true, t, `H₂ en ${valor.toFixed(1)} % (mínimo ${min} %, ejemplo)`);
      else if (!conCampana || valor >= min + 1) this._setAlarma(base, 'ATMOSFERA', 'H2_pct', false, t, 'H₂ restablecido');
    } else if (variable === 'punto_rocio') {
      const max = this.reglas.puntoRocioMax;
      if (conCampana && valor > max) this._setAlarma(base, 'ATMOSFERA', 'punto_rocio', true, t, `Punto de rocío ${valor.toFixed(1)} °C (máximo ${max} °C, ejemplo)`);
      else if (!conCampana || valor <= max - 3) this._setAlarma(base, 'ATMOSFERA', 'punto_rocio', false, t, 'Punto de rocío restablecido');
    }
  }

  _desviacion(base, b, t) {
    const pv = b.vars.get('T_gas_pv'), sp = b.vars.get('T_gas_sp');
    if (!pv || !sp || pv.calidad === 'bad' || typeof pv.valor !== 'number' || typeof sp.valor !== 'number') return;
    const { umbral, histeresis, duracionMs } = this.reglas.desviacion;
    const d = Math.abs(pv.valor - sp.valor);
    if (d > umbral) {
      if (b.desvDesde === null) b.desvDesde = t;
      if (t - b.desvDesde > duracionMs) {
        this._setAlarma(base, 'DESVIACION_CONSIGNA', 'T_gas_pv', true, t,
          `|PV − SP| = ${d.toFixed(1)} °C por más de ${Math.round(duracionMs / 60000)} min`);
      }
    } else if (d < umbral - histeresis) {
      b.desvDesde = null;
      this._setAlarma(base, 'DESVIACION_CONSIGNA', 'T_gas_pv', false, t, 'PV de vuelta cerca de la consigna');
    }
  }

  // Paso periódico: marca como viejas las variables que dejaron de cambiar (o de llegar) y reevalúa la
  // desviación con el tiempo transcurrido. Devuelve las lecturas degradadas (una vez por variable).
  revisar(t) {
    const degradadas = [];
    for (const [base, b] of this.bases) {
      for (const [variable, v] of b.vars) {
        if (typeof v.valor !== 'number' || !this._puedeCongelarse(variable, v.valor)) continue;
        if (!v.congelada && t - v.tCambio > this.reglas.factorCongelado * (v.periodoMs ?? this.reglas.periodoEsperadoMs)) {
          v.congelada = true;
          if (v.calidad === 'good') { v.calidad = 'uncertain'; degradadas.push({ base, variable, valor: v.valor, calidad: 'uncertain', t: v.t }); }
          this._setAlarma(base, 'SENSOR_CONGELADO', variable, true, t, `Sin cambio en ${Math.round((t - v.tCambio) / 1000)} s`);
        }
      }
      if (b.desvDesde !== null) this._desviacion(base, b, t);
    }
    return degradadas;
  }
}
