// Interfaz única de fuentes de datos (docs/02_arquitectura.md). La UI no sabe de dónde vienen los mensajes.
//
//   FuenteDatos {
//     nombre: 'demo' | 'repeticion' | 'gateway'
//     conectar(opciones): Promise<void>
//     desconectar(): void
//     suscribir(alRecibir: (mensaje) => void): () => void
//     estado(): { conectado, ultimoMensaje, latenciaMs, error? }
//     ver(base | null): opcional; qué base observa la app (el gateway le manda el campo del gemelo solo de esa base)
//   }
//
// Tipos de mensaje del contrato: estado_inicial · muestras · ciclo · estimacion · alarma · latido · campo (opcional).

export const TIPOS_MENSAJE = ['estado_inicial', 'muestras', 'ciclo', 'estimacion', 'alarma', 'latido', 'campo'];
export const EVENTOS_CICLO = ['carga_lista', 'campana_interior_puesta', 'purga', 'campana_calentamiento_puesta',
  'inicio_saturacion', 'fin_saturacion', 'campana_enfriamiento_puesta', 'fin_ciclo', 'descarga'];

// Base común: manejo de suscriptores y estado. Las fuentes concretas llaman a emitir(mensaje).
export class FuenteBase {
  constructor(nombre) {
    this.nombre = nombre;
    this._subs = new Set();
    this._estado = { conectado: false, ultimoMensaje: null, latenciaMs: null };
  }
  suscribir(f) { this._subs.add(f); return () => this._subs.delete(f); }
  estado() { return { ...this._estado }; }
  _poner(parcial) { Object.assign(this._estado, parcial); }
  emitir(m) {
    this._estado.ultimoMensaje = m.t || this._estado.ultimoMensaje;
    for (const f of this._subs) { try { f(m); } catch (e) { console.error('suscriptor', e); } }
  }
  async conectar() { throw new Error('no implementado'); }
  ver() { /* la demo y la repetición no mandan el campo del gemelo: el 3D usa el modelo con la receta planeada */ }
  desconectar() { this._poner({ conectado: false }); }
}
