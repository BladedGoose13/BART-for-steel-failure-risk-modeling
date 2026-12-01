// Menú lateral (nivel 1 y 2): logo, selector de proceso, las 3 vistas y, abajo, la conexión con el estado de la
// fuente. Las subsecciones (nivel 3) van como pestañas arriba del contenido de cada vista (Pestanas).
// Colapsado (56 px) muestra solo iconos; en móvil el menú se vuelve cabecera + barra inferior.
import { Icono } from './ui.jsx';
import { useFuente, nivelFuente, textoFuente } from './planta.jsx';
import { PROCESOS, VISTAS, CONEXION, MODOS, modoDe, vistaDe, pestanasDe } from './navegacion.js';
import logoTernium from '../assets/ternium-logo.png';   // logo oficial con fondo transparente (ver tools/logo_transparente.py)

const ICONOS = { horno: Icono.horno, dashboard: Icono.tablero, modelo: Icono.corte, 'en-vivo': Icono.planta };

export function Lateral({ colapsada, alternar, nav, ir, horno3dEnVivo = false }) {
  const fuente = useFuente(), nivel = nivelFuente(fuente), estado = textoFuente(fuente);
  const modo = modoDe(nav.vista, horno3dEnVivo);
  return (
    <aside className={`lateral ${colapsada ? 'colapsada' : ''}`} aria-label="Menú">
      <div className="lat-sup">
        <div className="lat-cab">
          <button className="lat-alternar" onClick={alternar} aria-label={colapsada ? 'Expandir menú' : 'Colapsar menú'} title={`${colapsada ? 'Expandir' : 'Colapsar'} menú ( [ )`}><Icono.barra /></button>
          <span className="logo-pastilla"><img src={logoTernium} alt="Ternium" width="642" height="223" /></span>
        </div>
        <div className="lat-proceso" role="radiogroup" aria-label="Proceso">
          {PROCESOS.map((p) => (
            <button key={p.id} role="radio" data-proceso={p.id} aria-checked={nav.proceso === p.id} disabled={p.proximamente}
              onClick={() => ir({ proceso: p.id })} title={p.proximamente ? `${p.nombre}: próximamente` : p.nombre}>
              <span className="lp-nombre">{p.nombre}</span>{p.proximamente && <em className="pronto">próximamente</em>}
            </button>
          ))}
        </div>
        <div className="lat-pie">
          <button className="lat-conexion" data-vista={CONEXION.id} aria-current={nav.vista === CONEXION.id ? 'page' : undefined} onClick={() => ir({ vista: CONEXION.id })}
            title={fuente?.error || `Conexión: ${estado}`} aria-label={`Conexión: ${estado}`}>
            <i className={`punto ${nivel}`} /><span className="lc-txt"><b>Conexión</b><small>{estado}</small></span>
          </button>
        </div>
      </div>

      <div className="lat-modo" role="radiogroup" aria-label="Modo">
        {MODOS.map((m) => (
          <button key={m.id} role="radio" data-modo={m.id} aria-checked={modo === m.id} title={m.nombre}
            onClick={() => { if (modo !== m.id) ir({ vista: m.vistas[0] }); }}>{m.corto}</button>
        ))}
      </div>
      <nav className="lat-nav" aria-label="Vistas">
        {MODOS.map((m) => (
          <div key={m.id} className={`lat-grupo ${modo === m.id ? 'activo' : ''}`} data-grupo={m.id}>
            <span className="lat-grupo-nom">{m.nombre}</span>
            {VISTAS.filter((v) => m.vistas.includes(v.id)).map(({ id, nombre }) => {
              const Ic = ICONOS[id], i = VISTAS.findIndex((v) => v.id === id);
              return (
                <button key={id} className="lat-item" data-vista={id} aria-current={nav.vista === id ? 'page' : undefined} onClick={() => ir({ vista: id })} title={`${nombre} (${i + 1})`}>
                  <Ic /><span>{nombre}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}

// Pestañas de la vista (nivel 3). resumenes: { [pestaña]: texto corto }; extra: controles a la derecha de la fila.
// Flechas ←/→, Inicio y Fin mueven entre pestañas (patrón ARIA de tabs).
export function Pestanas({ vista, pestana, ir, resumenes = {}, extra }) {
  const ps = pestanasDe(vista), nombre = vistaDe(vista)?.nombre || '';
  const teclas = (e) => {
    const i = ps.findIndex((p) => p.id === pestana);
    const j = e.key === 'ArrowRight' ? (i + 1) % ps.length : e.key === 'ArrowLeft' ? (i - 1 + ps.length) % ps.length : e.key === 'Home' ? 0 : e.key === 'End' ? ps.length - 1 : -1;
    if (j < 0) return;
    e.preventDefault();
    ir({ pestana: ps[j].id });
    requestAnimationFrame(() => document.getElementById(`pestana-${ps[j].id}`)?.focus());
  };
  return (
    <div className="pestanas-barra">
      <div className="pestanas" role="tablist" aria-label={`Secciones de ${nombre}`} onKeyDown={teclas}>
        {ps.map((p) => (
          <button key={p.id} id={`pestana-${p.id}`} role="tab" data-pestana={p.id} aria-selected={pestana === p.id} aria-controls="panel-pestana"
            tabIndex={pestana === p.id ? 0 : -1} onClick={() => ir({ pestana: p.id })}>
            <span>{p.nombre}</span>{resumenes[p.id] != null && resumenes[p.id] !== '' && <small>{resumenes[p.id]}</small>}
          </button>
        ))}
      </div>
      {extra && <div className="pestanas-extra">{extra}</div>}
    </div>
  );
}

// Atributos del panel de la pestaña activa
export const panelDe = (pestana) => ({ role: 'tabpanel', id: 'panel-pestana', 'aria-labelledby': `pestana-${pestana}`, 'data-pestana': pestana });
