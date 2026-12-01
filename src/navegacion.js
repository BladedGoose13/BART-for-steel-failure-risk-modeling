// Navegación en 3 niveles: proceso → vista → pestaña, guardada en el hash de la URL (#/recocido/dashboard/termico).
// La lógica de lectura y escritura es pura (se prueba en Node); useNavegacion conecta el hash con React.

export const PROCESOS = [
  { id: 'recocido', nombre: 'Recocido' },
  { id: 'laminado', nombre: 'Laminado en frío', proximamente: true },
];

// Vistas del menú (en orden: atajos 1–4) y la vista de la conexión (se abre desde el pie del menú, sin pestañas)
export const VISTAS = [
  { id: 'horno', nombre: 'Horno 3D', pestanas: [{ id: 'carga', nombre: 'Carga' }, { id: 'receta', nombre: 'Receta' }, { id: 'rollo', nombre: 'Rollo' }] },
  { id: 'dashboard', nombre: 'Dashboard', pestanas: [{ id: 'optimizacion', nombre: 'Optimización' }, { id: 'rollos', nombre: 'Rollos' }, { id: 'termico', nombre: 'Térmico' }, { id: 'tablas', nombre: 'Tablas' }] },
  { id: 'modelo', nombre: 'Modelo', pestanas: [{ id: 'mapas', nombre: 'Mapas de calor' }, { id: 'acomodo', nombre: 'Acomodo' }, { id: 'curva', nombre: 'Curva' }, { id: 'bart', nombre: 'BART' }] },
  { id: 'en-vivo', nombre: 'En vivo', pestanas: [{ id: 'bases', nombre: 'Bases' }, { id: 'alarmas', nombre: 'Alarmas' }, { id: 'tendencias', nombre: 'Tendencias' }, { id: 'eventos', nombre: 'Eventos' }] },
];
export const CONEXION = { id: 'conexion', nombre: 'Conexión', pestanas: [] };
// Dos modos sobre las mismas vistas (docs/13_simulacion_y_vivo.md §1). El hash no cambia: el modo se deduce de la vista
// (y de si el Horno 3D muestra una base en vivo), así que los hashes viejos siguen funcionando.
export const MODOS = [
  { id: 'simulacion', nombre: 'Simulación individual', corto: 'Simulación', vistas: ['horno', 'dashboard', 'modelo'] },
  { id: 'vivo', nombre: 'En vivo', corto: 'En vivo', vistas: ['en-vivo'] },
];
export const modoDe = (vista, horno3dEnVivo = false) => (vista === 'en-vivo' || (vista === 'horno' && horno3dEnVivo) ? 'vivo' : 'simulacion');
const TODAS = [...VISTAS, CONEXION];
export const POR_DEFECTO = { proceso: 'recocido', vista: 'horno', pestana: 'carga' };

export const vistaDe = (id) => TODAS.find((v) => v.id === id) || null;
export const pestanasDe = (vista) => (vistaDe(vista) || VISTAS[0]).pestanas;

// Corrige cada nivel por separado: un valor inválido (o un proceso aún no disponible) cae al de por defecto
export function normalizar({ proceso, vista, pestana } = {}) {
  const p = PROCESOS.find((x) => x.id === proceso && !x.proximamente) ? proceso : POR_DEFECTO.proceso;
  const v = vistaDe(vista) ? vista : POR_DEFECTO.vista;
  const ps = pestanasDe(v);
  const t = ps.length ? (ps.some((x) => x.id === pestana) ? pestana : ps[0].id) : null;
  return { proceso: p, vista: v, pestana: t };
}

export function leerHash(hash = '') {
  const [proceso, vista, pestana] = String(hash).replace(/^#\/?/, '').split('/').map((s) => { try { return decodeURIComponent(s).trim().toLowerCase(); } catch { return ''; } });
  return normalizar({ proceso, vista, pestana });
}

export const hashDe = (nav) => { const { proceso, vista, pestana } = normalizar(nav); return `#/${proceso}/${vista}${pestana ? `/${pestana}` : ''}`; };

// Hook de React: { nav, ir }. ir({ vista, pestana }, { reemplazar }) cambia el hash; al cambiar de vista sin pestaña
// se vuelve a la última pestaña que se usó en esa vista. «reemplazar» no agrega una entrada al historial.
export function useNavegacion() {
  const { useState, useEffect, useRef } = React;
  const [nav, setNav] = useState(() => leerHash(location.hash));
  const navR = useRef(nav), ultimas = useRef({});
  navR.current = nav; ultimas.current[nav.vista] = nav.pestana;
  useEffect(() => {
    const leer = () => {
      const n = leerHash(location.hash), h = hashDe(n);
      if (location.hash !== h) history.replaceState(history.state, '', h);
      setNav((a) => (a.proceso === n.proceso && a.vista === n.vista && a.pestana === n.pestana ? a : n));
    };
    leer();
    addEventListener('hashchange', leer); addEventListener('popstate', leer);
    return () => { removeEventListener('hashchange', leer); removeEventListener('popstate', leer); };
  }, []);
  const ir = (cambio, { reemplazar = false } = {}) => {
    const a = navR.current, vista = cambio.vista || a.vista;
    const pestana = cambio.pestana || (vista === a.vista ? a.pestana : ultimas.current[vista]);
    const n = normalizar({ proceso: cambio.proceso || a.proceso, vista, pestana }), h = hashDe(n);
    if (h === location.hash) return;
    if (reemplazar) history.replaceState(history.state, '', h); else history.pushState(history.state, '', h);
    navR.current = n; setNav(n);
  };
  return { nav, ir };
}
