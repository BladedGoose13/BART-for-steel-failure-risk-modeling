// Datos y conexión: fuente de datos (demo, gateway o repetición de un CSV), mapeo de tags, costos y especificaciones
// por destino (persisten en localStorage) e importación de rollos desde Excel/CSV. Todos los valores son de EJEMPLO.
import { SECTORES, PROPIEDADES, FAMILIAS } from './model.js';
import { conectar, fuenteActual, ponerVelocidad, urlGuardada, VELOCIDADES } from './datos/conexion.js';
import { aplicarConfig, configActual, porDefecto, guardarTags, leerTags, validarTags } from './datos/config.js';
import { leerArchivo, COLUMNAS_ROLLO } from './datos/importar.js';
import { crearXlsx, descargar } from './excel.js';
import { useFuente, textoFuente, nivelFuente } from './planta.jsx';
import { Switch, n } from './ui.jsx';

const { useState, useRef } = React;
const SECTOR_CORTO = { general: 'General', automotriz: 'Automotriz', construccion: 'Construcción' };
const FILAS_SPEC = PROPIEDADES.flatMap((p, k) => [[`lo${k}`, `${p.nombre} mín.`, p.unidad], [`hi${k}`, `${p.nombre} máx.`, p.unidad]]);

// NaN = campo vacío (sin límite en las especificaciones)
function Campo({ valor, onChange, ...resto }) {
  const [borrador, setBorrador] = useState(null);
  const texto = borrador ?? (Number.isFinite(valor) ? String(valor) : '');
  return <input type="number" inputMode="decimal" value={texto} placeholder="—" {...resto}
    onChange={(e) => { setBorrador(e.target.value); onChange(e.target.value === '' ? NaN : +e.target.value); }}
    onBlur={() => setBorrador(null)} />;
}

export function DatosConexion({ costos, setCostos, importarRollos, avisar }) {
  const fuente = useFuente();
  const tipo = fuente?.nombre === 'gateway' ? 'gateway' : fuente?.nombre === 'repeticion' ? 'repeticion' : 'demo';
  const [url, setUrl] = useState(fuente?.url || urlGuardada());
  const [csv, setCsv] = useState(null);                      // { nombre, texto }
  const [tags, setTags] = useState(() => { const j = leerTags(); try { return j ? { json: j, ...validarTags(j) } : null; } catch { return null; } });
  const [errTags, setErrTags] = useState('');
  const [cfg, setCfg] = useState(configActual);
  const [imp, setImp] = useState(null);                      // { nombre, rollos, avisos } | { error }
  const [vel, setVel] = useState(60);

  const cambiarCfg = (sig) => { setCfg(sig); aplicarConfig(sig); setCostos({ ...sig.costos }); };
  const ponerCosto = (k, v) => !Number.isNaN(v) && cambiarCfg({ ...cfg, costos: { ...cfg.costos, [k]: Math.max(0.1, v) } });
  const ponerSpec = (clave, campo, v) => {
    const s = cfg.sectores[clave], tipoC = campo.slice(0, 2), ik = +campo[2];
    const arr = [...s[tipoC]]; arr[ik] = Number.isNaN(v) ? (tipoC === 'lo' ? -Infinity : Infinity) : v;
    cambiarCfg({ ...cfg, sectores: { ...cfg.sectores, [clave]: { ...s, [tipoC]: arr } } });
  };
  const ponerReclamo = (clave, v) => !Number.isNaN(v) && cambiarCfg({ ...cfg, sectores: { ...cfg.sectores, [clave]: { ...cfg.sectores[clave], reclamo: Math.max(cfg.costos.interno + 1, v) } } });
  const restaurar = () => { const p = porDefecto(); setCfg(p); aplicarConfig(p); setCostos({ ...p.costos }); avisar('Costos y especificaciones de ejemplo restaurados'); };

  const elegirTags = async (e) => {
    const a = e.target.files?.[0]; e.target.value = '';
    if (!a) return;
    try { const j = JSON.parse(await a.text()); const r = validarTags(j); guardarTags(j); setTags({ json: j, ...r }); setErrTags(''); avisar(`Mapeo cargado: ${n(r.bases)} bases, ${n(r.variables)} tags`); }
    catch (er) { setErrTags(er instanceof SyntaxError ? 'El archivo no es un JSON válido' : er.message); }
  };
  const elegirCsv = async (e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) setCsv({ nombre: a.name, texto: await a.text() }); };
  const elegirRollos = async (e) => {
    const a = e.target.files?.[0]; e.target.value = '';
    if (!a) return;
    try { setImp({ nombre: a.name, ...(await leerArchivo(a, { familias: Object.keys(FAMILIAS), destinos: SECTORES })) }); }
    catch (er) { setImp({ nombre: a.name, rollos: [], avisos: [], error: er.message || 'No se pudo leer el archivo' }); }
  };
  const plantilla = () => descargar(crearXlsx([{ nombre: 'Rollos', anchos: [14, 12, 12, 16, 18, 18, 14],
    filas: [Object.values(COLUMNAS_ROLLO), ['EJ-001', 1.0, 1220, 20, 62, 'CS', 'general'], ['EJ-002', 0.7, 1000, 18, 70, 'IF', 'automotriz']] }]), 'plantilla_rollos.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

  const conectado = fuente?.conectado, estado = fuente?.error ? 'error' : conectado ? 'conectado' : 'espera';
  return (
    <div className="datos">
      <section className="dt-tarjeta" data-tarjeta="fuente">
        <h3>Fuente de datos</h3>
        <Switch chico opciones={[['demo', 'Demo'], ['gateway', 'Gateway'], ['repeticion', 'Repetición']]} valor={tipo}
          onChange={(v) => v !== tipo && (v === 'demo' ? conectar('demo') : v === 'gateway' ? conectar('gateway', { url }) : csv ? conectar('repeticion', { csv: csv.texto, velocidad: vel }) : setCsv({ nombre: '', texto: '' }))} />
        {tipo === 'demo' && (<>
          <p className="tenue">24 bases simuladas (ejemplo). Velocidad:</p>
          <Switch chico opciones={VELOCIDADES.map((v) => [v, `×${v}`])} valor={fuente?.velocidad} onChange={ponerVelocidad} />
        </>)}
        {tipo === 'gateway' && (
          <form className="dt-fila" onSubmit={(e) => { e.preventDefault(); conectar('gateway', { url }); }}>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="wss://gateway.planta/ws" aria-label="URL del gateway" spellCheck={false} />
            <button className="boton chico primario" type="submit">Conectar</button>
          </form>
        )}
        {(tipo === 'repeticion' || csv) && (
          <div className="dt-fila">
            <label className="boton chico">Elegir CSV<input type="file" accept=".csv,text/csv" hidden onChange={elegirCsv} data-id="csv-repeticion" /></label>
            <span className="tenue dt-nombre">{csv?.nombre || 't_iso, base, variable, valor, calidad'}</span>
            <button className="boton chico primario" disabled={!csv?.texto} onClick={() => conectar('repeticion', { csv: csv.texto, velocidad: vel })}>Reproducir</button>
          </div>
        )}
        {tipo === 'repeticion' && <Switch chico opciones={VELOCIDADES.map((v) => [v, `×${v}`])} valor={fuente?.velocidad ?? vel} onChange={(v) => { setVel(v); ponerVelocidad(v); }} />}
        <div className="dt-estado" data-estado={estado}><i className={`punto ${nivelFuente(fuente)}`} />
          <span>{fuente?.error || textoFuente(fuente)}</span></div>
        <h4>Mapeo de tags <em className="badge naranja">ejemplo</em></h4>
        <p className="tenue">JSON con los tags reales de cada base (formato de <span className="mono">config/tags.ejemplo.json</span>). El gateway lo usa para traducirlos a los nombres de la app.</p>
        <div className="dt-fila">
          <label className="boton chico">Cargar JSON<input type="file" accept=".json,application/json" hidden onChange={elegirTags} data-id="tags" /></label>
          {tags && <button className="boton chico" onClick={() => { guardarTags(null); setTags(null); }}>Quitar</button>}
        </div>
        {errTags && <p className="dt-error" role="alert">{errTags}</p>}
        {tags && <p className="dt-ok" data-id="tags-resumen">Fuente {tags.fuente} · {n(tags.bases)} {tags.bases === 1 ? 'base' : 'bases'} · {n(tags.variables)} tags</p>}
      </section>

      <section className="dt-tarjeta" data-tarjeta="costos">
        <h3>Costos y especificaciones <em className="badge naranja">ejemplo</em></h3>
        <p className="tenue">pr = costo de una prueba de tensión. Se guardan en este navegador; vacío = sin límite.</p>
        <div className="dt-costos">
          <label className="num">Hora de horno<Campo valor={cfg.costos.hora} onChange={(v) => ponerCosto('hora', v)} data-id="costo-hora" /><em>pr</em></label>
          <label className="num">Re-recocer un rollo<Campo valor={cfg.costos.interno} onChange={(v) => ponerCosto('interno', v)} data-id="costo-interno" /><em>pr</em></label>
        </div>
        <table className="dt-tabla">
          <thead><tr><th>Por destino</th>{Object.keys(cfg.sectores).map((k) => <th key={k}>{SECTOR_CORTO[k] || cfg.sectores[k].nombre}</th>)}</tr></thead>
          <tbody>
            {FILAS_SPEC.map(([campo, nom, u]) => (
              <tr key={campo}><td>{nom} <em>{u}</em></td>
                {Object.keys(cfg.sectores).map((k) => { const t = campo.slice(0, 2), i = +campo[2]; return (
                  <td key={k}><Campo valor={cfg.sectores[k][t][i]} onChange={(v) => ponerSpec(k, campo, v)} data-id={`spec-${k}-${campo}`} aria-label={`${nom} ${k}`} /></td>); })}
              </tr>
            ))}
            <tr><td>Reclamo <em>pr</em></td>{Object.keys(cfg.sectores).map((k) => <td key={k}><Campo valor={cfg.sectores[k].reclamo} onChange={(v) => ponerReclamo(k, v)} data-id={`reclamo-${k}`} aria-label={`Reclamo ${k}`} /></td>)}</tr>
          </tbody>
        </table>
        <button className="boton chico" onClick={restaurar}>Restaurar ejemplo</button>
      </section>

      <section className="dt-tarjeta" data-tarjeta="importar">
        <h3>Importar rollos</h3>
        <p className="tenue">Excel (.xlsx) o CSV con las columnas del Excel de Ternium: {Object.values(COLUMNAS_ROLLO).join(', ')}.</p>
        <div className="dt-fila">
          <label className="boton chico primario">Elegir archivo<input type="file" accept=".xlsx,.csv,text/csv" hidden onChange={elegirRollos} data-id="rollos" /></label>
          <button className="boton chico" onClick={plantilla}>Plantilla .xlsx</button>
        </div>
        {imp?.error && <p className="dt-error" role="alert">{imp.error}</p>}
        {imp && !imp.error && (<>
          <p className="dt-ok" data-id="rollos-resumen">{imp.nombre}: {n(imp.rollos.length)} rollos leídos</p>
          {imp.avisos.map((a) => <p key={a} className="dt-aviso">{a}</p>)}
          {imp.rollos.length > 0 && (<>
            <table className="dt-tabla dt-vista">
              <thead><tr><th>Rollo</th><th>Fam.</th><th>Esp.</th><th>Ancho</th><th>Peso</th><th>Red.</th></tr></thead>
              <tbody>{imp.rollos.slice(0, 5).map((r, i) => <tr key={i}><td className="mono">{r.rollo}</td><td>{r.familia}</td><td>{n(r.espesor, 2)}</td><td>{n(r.ancho)}</td><td>{n(r.peso, 1)}</td><td>{n(r.reduccion)}</td></tr>)}</tbody>
            </table>
            <button className="boton chico primario" data-id="usar-rollos" onClick={() => importarRollos(imp.rollos)}>Usar en el simulador</button>
          </>)}
        </>)}
      </section>
    </div>
  );
}
