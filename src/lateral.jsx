// Menú lateral: secciones de la app, sub-vistas del dashboard y paneles desplegables (acordeón, uno a la vez)
// con los controles de la vista actual. Colapsado (56 px) muestra solo iconos; un clic en un icono de panel
// expande el menú y abre ese panel.
import { Icono } from './ui.jsx';
import { EstadoFuente } from './planta.jsx';

export const SECCIONES = [
  { id: 'horno', nombre: 'Horno 3D', Ic: Icono.horno },
  { id: 'dashboard', nombre: 'Dashboard', Ic: Icono.tablero },
  { id: 'planta', nombre: 'Planta en vivo', Ic: Icono.planta },
  { id: 'datos', nombre: 'Datos y conexión', Ic: Icono.datos },
];
export const SUBVISTAS = [
  { id: 'optimizacion', nombre: 'Optimización' },
  { id: 'rollos', nombre: 'Rollos' },
  { id: 'termico', nombre: 'Térmico' },
  { id: 'tablas', nombre: 'Tablas' },
];

// paneles: [{ id, nombre, Ic, resumen, contenido, deshabilitado }]
export function Lateral({ colapsada, alternar, seccion, setSeccion, sub, setSub, paneles, abierto, abrir }) {
  return (
    <aside className={`lateral ${colapsada ? 'colapsada' : ''}`} aria-label="Menú">
      <div className="lat-cab">
        <button className="lat-alternar" onClick={alternar} aria-label={colapsada ? 'Expandir menú' : 'Colapsar menú'} title={`${colapsada ? 'Expandir' : 'Colapsar'} menú ( [ )`}><Icono.barra /></button>
        <b className="lat-titulo">Recocido en campana</b>
      </div>

      <nav className="lat-nav" aria-label="Secciones">
        {SECCIONES.map(({ id, nombre, Ic }, i) => (
          <div key={id}>
            <button className="lat-item" data-seccion={id} aria-current={seccion === id ? 'page' : undefined} onClick={() => setSeccion(id)} title={`${nombre} (${i + 1})`}>
              <Ic /><span>{nombre}</span>
            </button>
            {id === 'dashboard' && seccion === 'dashboard' && !colapsada && (
              <div className="lat-sub" role="tablist" aria-label="Sub-vistas del dashboard">
                {SUBVISTAS.map((s) => <button key={s.id} role="tab" data-sub={s.id} aria-selected={sub === s.id} onClick={() => setSub(s.id)}>{s.nombre}</button>)}
              </div>
            )}
          </div>
        ))}
      </nav>

      {paneles && (
        <div className="lat-paneles">
          {paneles.map(({ id, nombre, Ic, resumen, contenido, deshabilitado }) => {
            const si = abierto === id && !colapsada;
            return (
              <section key={id} className={`acordeon ${si ? 'abierto' : ''}`} data-panel={id}>
                <button className="ac-cab" aria-expanded={si} disabled={deshabilitado} onClick={() => abrir(si ? null : id)} title={nombre}>
                  <Ic /><span className="ac-nombre">{nombre}</span><span className="ac-resumen">{resumen}</span><Icono.abajo t={14} />
                </button>
                {si && <div className="ac-cuerpo"><div className="hoja-cab"><b>{nombre}</b><button className="icono" aria-label="Cerrar panel" onClick={() => abrir(null)}><Icono.cerrar /></button></div>{contenido}</div>}
                {si && <div className="hoja-fondo" onClick={() => abrir(null)} />}
              </section>
            );
          })}
        </div>
      )}

      <div className="lat-pie">
        <EstadoFuente />
        <img src="ternium-logo.svg" alt="Ternium" className="logo" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        <span className="lat-nota">Prototipo académico · reto Ternium</span>
      </div>
    </aside>
  );
}
