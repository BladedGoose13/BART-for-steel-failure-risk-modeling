// Ayudas para las pruebas de conectores reales (simuladores locales, sin red externa).
import { createServer } from 'node:net';
import { crearMapeo } from '../src/mapeo.js';

export function puertoLibre() {
  return new Promise((ok, mal) => {
    const s = createServer();
    s.once('error', mal);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); });
  });
}

// Espera (polling) a que pred() sea verdadero.
export async function esperar(pred, ms = 8000, msg = 'condición') {
  const fin = Date.now() + ms;
  for (;;) {
    const r = await pred();
    if (r) return r;
    if (Date.now() > fin) throw new Error(`tiempo agotado esperando ${msg}`);
    await new Promise((ok) => setTimeout(ok, 25));
  }
}

// Configuración de tags de prueba (EJEMPLO): una base con °C, °F y un booleano.
export function configTagsPrueba(extra = {}) {
  return {
    ejemplo: true, _nota: 'EJEMPLO de prueba',
    bases: {
      B07: {
        horno: 'h2', gas: 'H2',
        variables: {
          T_gas_pv: { opcua: 'ns=2;s=Recocido.B07.PV', mqtt: 'B07/TC/PV', piwebapi: 'WEBID-PV', unidad: '°C' },
          T_gas_pv_F: { opcua: 'ns=2;s=Recocido.B07.PV_F', mqtt: 'B07/TC/PV_F', piwebapi: 'WEBID-PV-F', unidad: '°F', convertirA: '°C', destino: 'T_gas_sp' },
          vent_rpm: { opcua: 'ns=2;s=Recocido.B07.Vent', mqtt: 'B07/Vent/rpm', piwebapi: 'WEBID-VENT', unidad: 'rpm' },
          H2_pct: { opcua: 'ns=2;s=Recocido.B07.H2', mqtt: 'B07/Atm/H2', piwebapi: 'WEBID-H2', unidad: '%' },
        },
      },
      B08: { horno: 'hnx', variables: { T_gas_pv: { opcua: 'ns=2;s=Recocido.B08.PV', mqtt: 'B08/TC/PV', piwebapi: 'WEBID-B08-PV', unidad: '°C' } } },
    },
    ...extra,
  };
}

export const mapeoPrueba = (cfg = configTagsPrueba()) => crearMapeo(cfg);

// Colecciona lecturas de un conector
export function colectar(conector) {
  const lecturas = [];
  conector.alRecibir((l) => lecturas.push(l));
  return lecturas;
}
