r"""Modelos de la sección 5 con los datos de Ternium, fuera del notebook.

1. riesgo:       BART, regresión logística bayesiana y XGBoost con las 11 variables físicas, con predicciones
                 fuera de muestra (validación cruzada por carga, la misma de la Tabla 4) -> fig_riesgo_modelos.png
2. propiedades:  un BART por propiedad (cedencia, resistencia y elongación) con R², RMSE y MAE de entrenamiento
                 y de prueba, y la cobertura del intervalo de 90 % -> modelo_propiedades.tex y fig_predreal.png
                 Si junto al Excel está dosis_historial.csv (Material, dosis), usa espesor, ancho, peso,
                 reducción y dosis, como el modelo del reporte; si no, usa las 11 variables físicas.

Entorno (pymc 6.4 necesita Python 3.12 a 3.14):
    conda env create -f environment.yml   y   conda activate bart-recocido
  o sin conda:
    py -3.12 -m venv .venv312   y   .\.venv312\Scripts\Activate.ps1   y   pip install -r requirements.txt
Correr (busca solo el Excel Recocido*.xlsx en datos/ o junto a este archivo):
    python test.py                 las dos partes
    python test.py riesgo          sólo la figura de los tres modelos
    python test.py propiedades     sólo las métricas por propiedad
    python test.py propiedades "C:/ruta/al/Excel.xlsx"
En Colab: !pip install -q "pymc==6.4.0" "pymc-bart==0.13.1" openpyxl   y   !python test.py propiedades "/content/Recocido -Tec.xlsx"
Todo lo que genera se guarda junto al Excel (datos/ está en .gitignore). Tarda: cada BART se ajusta 5 veces.
"""
import sys
from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib import font_manager
from scipy.ndimage import gaussian_filter1d
from sklearn.decomposition import PCA
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score, log_loss, r2_score, mean_squared_error, mean_absolute_error
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.preprocessing import StandardScaler

COLUMNAS = ['RH-Eficiencia', 'RH-Tiempo Neto carga', 'RH- Temperatura Saturacion', 'RH- Tiempo Saturacion ',
            'RH- Ancho', 'RH- Espesor', 'RH- Peso Entrada', 'RH- Peso Carga',
            'Reducción en frío', 'RH- Posicion', 'Elongación Temple']
NOMBRES = ['eficiencia', 'tiempo_neto', 'temp_sat', 'tiempo_sat', 'ancho', 'espesor', 'peso',
           'peso_carga', 'reduccion', 'posicion', 'temple']
# (columna del laboratorio, nombre, unidad, unidad en LaTeX, límite del criterio, tipo de límite)
PROPIEDADES = [('Tensión L - Punto de cedencia', 'Cedencia', 'ksi', 'ksi', 40, 'max'),
               ('Tensión L - Resistencia', 'Resistencia', 'ksi', 'ksi', None, None),
               ('Tensión L - Elongación', 'Elongación', '%', r'\%', 30, 'min')]
NUCLEOS = 1 if sys.platform == 'win32' else 2   # en Windows, cadenas en serie para evitar errores de procesos
AZUL, NARANJA, VERDE, GRIS, ROJO = '#2a78d6', '#eb6834', '#1baf7a', '#52514e', '#d03b3b'
CM = 1 / 2.54


# ----------------------------------------------------------------------------------------- datos

def cargar_datos(ruta):
    """La misma limpieza del notebook: 2,240 rollos, de los cuales 815 tienen laboratorio."""
    df = pd.read_excel(ruta, header=1).drop_duplicates('Material')
    df['Material'] = df['Material'].astype(str)
    df['Reducción en frío'] = 100 * (1 - df['RH- Espesor'] / df['TDM- Espesor Entrada'])
    df['Falla'] = 'Conforme'
    df.loc[(df['Tensión L - Punto de cedencia'] > 40) | (df['Tensión L - Elongación'] < 30), 'Falla'] = 'Fuera de rango'
    df.loc[df['Tensión L - Punto de cedencia'].isna(), 'Falla'] = 'Sin muestra'
    u = df.sort_values(by=['RH- Fecha Produccion', 'RH- Horno'])
    u = u[(u['RH- Temperatura Saturacion'] > 1150) & (u['RH-Tiempo Neto carga'] < 4000)].dropna(subset=COLUMNAS)
    u = u.assign(PC1=PCA().fit_transform(StandardScaler().fit_transform(u[COLUMNAS]))[:, 0])
    datos = u[u['Falla'] != 'Sin muestra'].rename(columns=dict(zip(COLUMNAS, NOMBRES))).reset_index(drop=True)
    datos['falla'] = (datos['Falla'] == 'Fuera de rango').astype(int)
    return datos


def pliegues_de(datos, X):
    """Cinco grupos separados por carga y con la misma proporción de fallas, como en la Tabla 4."""
    return list(StratifiedGroupKFold(5, shuffle=True, random_state=0)
                .split(X, datos['falla'].values, datos['RH- Fecha Produccion'].values))


def estilo():
    fuentes = {f.name for f in font_manager.fontManager.ttflist}
    fuente = next((f for f in ['Liberation Sans', 'Arial'] if f in fuentes), 'DejaVu Sans')
    mpl.rcParams.update({'font.family': fuente, 'font.size': 7, 'axes.labelsize': 7.5,
                         'axes.spines.top': False, 'axes.spines.right': False, 'axes.linewidth': 0.6,
                         'axes.edgecolor': GRIS, 'xtick.color': GRIS, 'ytick.color': GRIS,
                         'xtick.labelcolor': '#0b0b0b', 'ytick.labelcolor': '#0b0b0b',
                         'xtick.major.width': 0.6, 'ytick.major.width': 0.6, 'xtick.major.size': 2.5,
                         'ytick.major.size': 2.5, 'legend.frameon': False, 'legend.fontsize': 7,
                         'savefig.dpi': 600, 'savefig.bbox': 'tight'})


def wilson(k, n, z=1.96):
    q = k / n
    c = (q + z**2 / (2 * n)) / (1 + z**2 / n)
    h = z * np.sqrt(q * (1 - q) / n + z**2 / (4 * n**2)) / (1 + z**2 / n)
    return c - h, c + h


# ----------------------------------------------------------------------------- 1. riesgo de falla

def bart_oof(X, y, pliegues):
    """Draws del posterior de P(falla) de cada rollo, predicha por un BART que no lo vio."""
    import pymc as pm, pymc_bart as pmb
    D = np.zeros((1000, len(y)))
    for tr, te in pliegues:
        with pm.Model():
            Xd = pm.Data('Xd', X[tr])
            f = pmb.BART('f', Xd, y[tr], m=50)
            p = pm.Deterministic('p', pm.math.sigmoid(f))
            pm.Bernoulli('y', p=p, observed=y[tr], shape=f.shape)
            idata = pm.sample(draws=500, tune=500, chains=2, cores=NUCLEOS, random_seed=0, progressbar=False)
            pm.set_data({'Xd': X[te]})
            pred = pm.sample_posterior_predictive(idata, var_names=['p'], sample_vars=['f'],
                                                  random_seed=0, progressbar=False)
        D[:, te] = pred.posterior_predictive['p'].values.reshape(-1, len(te))
    return D


def logistica_oof(X, y, pliegues):
    """Lo mismo con una regresión logística bayesiana sobre las variables estandarizadas."""
    import pymc as pm
    D = np.zeros((1000, len(y)))
    for tr, te in pliegues:
        sc = StandardScaler().fit(X[tr])
        Xtr, Xte = sc.transform(X[tr]), sc.transform(X[te])
        with pm.Model():
            a = pm.Normal('a', 0, 2.5)
            b = pm.Normal('b', 0, 1, shape=X.shape[1])
            pm.Bernoulli('y', logit_p=a + pm.math.dot(Xtr, b), observed=y[tr])
            idata = pm.sample(draws=500, tune=500, chains=2, cores=NUCLEOS, random_seed=0, progressbar=False)
        A = idata.posterior['a'].values.reshape(-1)
        B = idata.posterior['b'].values.reshape(-1, X.shape[1])
        D[:, te] = 1 / (1 + np.exp(-(A[:, None] + B @ Xte.T)))
    return D


def xgboost_oof(X, y, pliegues):
    """Boosting de scikit-learn con los hiperparámetros por defecto de XGBoost (como en la Tabla 4)."""
    p = np.zeros(len(y))
    for tr, te in pliegues:
        m = HistGradientBoostingClassifier(learning_rate=0.3, max_iter=100, max_depth=6, max_leaf_nodes=None,
                                           min_samples_leaf=1, l2_regularization=1.0, early_stopping=False,
                                           random_state=0)
        p[te] = m.fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
    return p


def graficar_riesgo(datos, y, D_bart, D_log, p_xgb, salida):
    estilo()
    pc1 = datos['PC1'].values
    orden = np.argsort(pc1)
    x = pc1[orden]
    suave = lambda m: gaussian_filter1d(m[..., orden], sigma=20, axis=-1, mode='nearest')  # unos 80 rollos vecinos
    fig, ax = plt.subplots(figsize=(12 * CM, 7 * CM))
    for nombre, D, color in [('BART', D_bart, AZUL), ('Logística bayesiana', D_log, NARANJA)]:
        S = suave(D)
        ax.fill_between(x, 100 * np.percentile(S, 5, 0), 100 * np.percentile(S, 95, 0), color=color, alpha=0.15, lw=0)
        ax.plot(x, 100 * S.mean(0), color=color, lw=1.3, label=f'{nombre} (intervalo de 90 %)')
    ax.plot(x, 100 * suave(p_xgb), color=VERDE, lw=1.3, label='XGBoost (sin intervalo)')
    decil = pd.qcut(pc1, 10, labels=False)
    for d in range(10):
        sel = decil == d
        k, n = y[sel].sum(), sel.sum()
        lo, hi = wilson(k, n)
        ax.errorbar(pc1[sel].mean(), 100 * k / n, yerr=[[100 * (k / n - lo)], [100 * (hi - k / n)]], fmt='o',
                    color=GRIS, ms=3.5, mec='white', mew=0.6, elinewidth=0.8, capsize=0,
                    label='Tasa observada por decil (intervalo de 95 %)' if d == 0 else None)
    ax.set(xlabel='PC1, de rollos delgados a gruesos', ylabel='Probabilidad de falla (%)', ylim=(0, None))
    ax.legend(loc='lower left', bbox_to_anchor=(0, 1.01), ncol=2, handlelength=1.6, columnspacing=1.2)
    fig.savefig(salida)
    plt.close(fig)
    print('Guardada:', salida)


def correr_riesgo(datos, carpeta):
    print('\n=== 1. Riesgo de falla: BART, logística bayesiana y XGBoost (11 variables físicas)')
    y = datos['falla'].values
    X = datos[NOMBRES].values.astype(float)
    pliegues = pliegues_de(datos, X)
    p_xgb = xgboost_oof(X, y, pliegues)
    D_log = logistica_oof(X, y, pliegues)
    D_bart = bart_oof(X, y, pliegues)
    n10 = int(np.ceil(0.1 * len(y)))
    medias = {'BART': D_bart.mean(0), 'Logística bayesiana': D_log.mean(0), 'XGBoost por defecto': p_xgb}
    print(pd.DataFrame({k: {'Captura al 10 %': y[np.argsort(-p)[:n10]].sum() / y.sum(),
                            'LogLoss': log_loss(y, np.clip(p, 1e-6, 1 - 1e-6)), 'AUC': roc_auc_score(y, p)}
                        for k, p in medias.items()}).T.round(3))
    graficar_riesgo(datos, y, D_bart, D_log, p_xgb, carpeta / 'fig_riesgo_modelos.png')


# -------------------------------------------------------------------------- 2. propiedades

def metricas(real, pred):
    return {'R2': r2_score(real, pred), 'RMSE': np.sqrt(mean_squared_error(real, pred)),
            'MAE': mean_absolute_error(real, pred)}


def propiedad_cv(X, yp, pliegues):
    """BART de una propiedad en cada pliegue. Devuelve la predicción de prueba (media e intervalo de 90 %
    para un rollo nuevo, que incluye la dispersión sigma) y las métricas de entrenamiento promediadas."""
    import pymc as pm, pymc_bart as pmb
    media, q05, q95 = np.zeros(len(yp)), np.zeros(len(yp)), np.zeros(len(yp))
    entreno = []
    for tr, te in pliegues:
        with pm.Model():
            x = pm.Data('x', X[tr])
            mu = pmb.BART('mu', x, yp[tr], m=50)                 # valor esperado de la propiedad
            sigma = pm.HalfNormal('sigma', yp[tr].std())         # dispersión entre rollos iguales
            pm.Normal('y', mu, sigma, observed=yp[tr], shape=mu.shape)
            idata = pm.sample(draws=500, tune=500, chains=2, cores=NUCLEOS, random_seed=0, progressbar=False)
            entreno.append(metricas(yp[tr], idata.posterior['mu'].values.reshape(-1, len(tr)).mean(0)))
            pm.set_data({'x': X[te]})
            pp = pm.sample_posterior_predictive(idata, var_names=['mu', 'y'], sample_vars=['mu'],
                                                random_seed=0, progressbar=False)
        media[te] = pp.posterior_predictive['mu'].values.reshape(-1, len(te)).mean(0)
        q05[te], q95[te] = np.quantile(pp.posterior_predictive['y'].values.reshape(-1, len(te)), [0.05, 0.95], axis=0)
    return media, q05, q95, {k: np.mean([e[k] for e in entreno]) for k in entreno[0]}


def graficar_predreal(resultados, salida):
    estilo()
    fig, ejes = plt.subplots(1, 3, figsize=(17 * CM, 5.8 * CM), gridspec_kw=dict(wspace=0.38))
    for ax, r, letra in zip(ejes, resultados, 'abc'):
        real, pred = r['real'], r['media']
        ax.vlines(real, r['q05'], r['q95'], color=AZUL, lw=0.3, alpha=0.2)
        ax.plot(real, pred, 'o', color=AZUL, ms=2.2, mew=0)
        lo = min(real.min(), r['q05'].min()); hi = max(real.max(), r['q95'].max())
        ax.plot([lo, hi], [lo, hi], color=GRIS, lw=0.8)
        if r['limite'] is not None:
            ax.axvline(r['limite'], color=ROJO, lw=0.7)
            ax.axhline(r['limite'], color=ROJO, lw=0.7, ls=(0, (3, 2)))
        ax.set(xlim=(lo, hi), ylim=(lo, hi), aspect='equal',
               xlabel=f"{r['nombre']} medida ({r['unidad']})", ylabel=f"{r['nombre']} predicha ({r['unidad']})")
        ax.text(0.03, 0.97, f"$R^2$ = {r['prueba']['R2']:.2f}\nRMSE = {r['prueba']['RMSE']:.1f} {r['unidad']}",
                transform=ax.transAxes, va='top', fontsize=6.5)
        ax.text(-0.3, 1.04, letra, transform=ax.transAxes, fontsize=9, fontweight='bold')
    fig.savefig(salida)
    plt.close(fig)
    print('Guardada:', salida)


def latex_propiedades(resultados, descripcion, n):
    """Párrafo, tabla y figura listos para la subsección «Modelo de propiedades» del reporte."""
    c, r_, e = resultados
    filas = '\n'.join(
        f"    {r['nombre']} ({r['unidad_tex']}) & {r['entreno']['R2']:.2f} & {r['entreno']['RMSE']:.1f} & "
        f"{r['entreno']['MAE']:.1f} & {r['prueba']['R2']:.2f} & {r['prueba']['RMSE']:.1f} & "
        f"{r['prueba']['MAE']:.1f} & {r['cobertura']:.0f}~\\% \\\\" for r in resultados)
    cob = [r['cobertura'] for r in resultados]
    lo, hi = min(cob), max(cob)
    rango = f'entre {lo:.0f} y {hi:.0f}~\\% de los valores medidos'
    if lo >= 85 and hi <= 95:
        nota_tabla = f'Nótese que el intervalo de 90~\\% contiene {rango}, así que la incertidumbre está bien calibrada.'
    elif hi < 85:
        nota_tabla = f'Nótese que el intervalo de 90~\\% contiene sólo {rango}: el modelo es más seguro de lo que debería.'
    elif lo > 95:
        nota_tabla = f'Nótese que el intervalo de 90~\\% contiene {rango}: los intervalos son más anchos de lo necesario.'
    elif hi <= 95:
        nota_tabla = (f'Nótese que el intervalo de 90~\\% contiene {rango}, algo menos de lo que promete: '
                      'los intervalos son un poco estrechos.')
    elif lo >= 85:
        nota_tabla = (f'Nótese que el intervalo de 90~\\% contiene {rango}, algo más de lo que promete: '
                      'los intervalos son un poco anchos.')
    else:
        nota_tabla = f'Nótese que el intervalo de 90~\\% contiene {rango}: la calibración cambia según la propiedad.'
    nc = int((c['real'] > 40).sum()); dc = int(((c['real'] > 40) & (c['media'] > 40)).sum())
    ne = int((e['real'] < 30).sum()); de = int(((e['real'] < 30) & (e['media'] < 30)).sum())
    nota_fig = (f'Nótese que de los {nc} rollos con cedencia mayor a 40~ksi el modelo predice más de 40 en {dc}, '
                f'y de los {ne} con elongación menor a 30~\\% predice menos de 30 en {de}')
    nota_fig += (': el valor esperado se queda corto en las colas, y por eso el riesgo se calcula con toda la '
                 'distribución de cada rollo y no sólo con su valor esperado.'
                 if dc < nc / 2 and de < ne / 2 else '.')
    return rf"""\subsection{{Modelo de propiedades}}
Para conectar el riesgo con la receta entrenamos un BART por propiedad (cedencia, resistencia y
elongación) con {descripcion}, en los {n} rollos con laboratorio y con la misma validación cruzada
por carga de la Tabla~\ref{{tab:metricas}}. En prueba, el $R^2$ es de {c['prueba']['R2']:.2f} para la
cedencia, {r_['prueba']['R2']:.2f} para la resistencia y {e['prueba']['R2']:.2f} para la elongación, con errores
típicos de {c['prueba']['RMSE']:.1f}~ksi, {r_['prueba']['RMSE']:.1f}~ksi y {e['prueba']['RMSE']:.1f}~\%, y el intervalo de 90~\% de cada
rollo contiene al {c['cobertura']:.0f}, {r_['cobertura']:.0f} y {e['cobertura']:.0f}~\% de los valores medidos
(Tabla~\ref{{tab:metricas-prop}} y Figura~\ref{{fig:predreal}}).

\begin{{table}}[H]
  \centering
  \caption{{Desempeño del BART por propiedad en entrenamiento y en prueba (validación cruzada por
  carga, {n} rollos). La cobertura es la fracción de valores medidos dentro del intervalo de 90~\%
  de su predicción. {nota_tabla}}}
  \label{{tab:metricas-prop}}
  \resizebox{{\linewidth}}{{!}}{{%
  \begin{{tabular}}{{l c c c c c c c}}
    \toprule
    & \multicolumn{{3}}{{c}}{{Entrenamiento}} & \multicolumn{{3}}{{c}}{{Prueba}} & \\
    \cmidrule(lr){{2-4}} \cmidrule(lr){{5-7}}
    Propiedad & $R^2$ & RMSE & MAE & $R^2$ & RMSE & MAE & Cobertura 90~\% \\
    \midrule
{filas}
    \bottomrule
  \end{{tabular}}}}
\end{{table}}

\begin{{figure}}[H]
  \centering
  \includegraphics[width=\linewidth]{{fig_predreal.png}}
  \caption{{Propiedades predichas contra medidas en la validación cruzada por carga, con el intervalo
  de 90~\% de cada rollo. La línea gris es la igualdad y las rojas, los límites del criterio.
  {nota_fig}}}
  \label{{fig:predreal}}
\end{{figure}}
"""


def correr_propiedades(datos, carpeta):
    print('\n=== 2. Propiedades: un BART por propiedad')
    archivo_dosis = carpeta / 'dosis_historial.csv'
    if archivo_dosis.exists():
        dosis = pd.read_csv(archivo_dosis, dtype={'Material': str})[['Material', 'dosis']]
        datos = datos.merge(dosis, on='Material')
        entradas = ['espesor', 'ancho', 'peso', 'reduccion', 'dosis']
        descripcion = 'cinco entradas: espesor, ancho, peso, reducción en frío y la dosis del punto frío'
    else:
        entradas = NOMBRES
        descripcion = 'las 11 variables físicas del proceso'
        print('No encontré dosis_historial.csv junto al Excel: uso las 11 variables físicas.')
    datos = datos.dropna(subset=entradas + [p[0] for p in PROPIEDADES]).reset_index(drop=True)
    X = datos[entradas].values.astype(float)
    pliegues = pliegues_de(datos, X)
    print(f'{len(datos)} rollos; entradas: {", ".join(entradas)}')
    resultados = []
    for col, nombre, unidad, unidad_tex, limite, _ in PROPIEDADES:
        real = datos[col].values.astype(float)
        media, q05, q95, entreno = propiedad_cv(X, real, pliegues)
        resultados.append(dict(nombre=nombre, unidad=unidad, unidad_tex=unidad_tex, limite=limite, real=real,
                               media=media, q05=q05, q95=q95, entreno=entreno, prueba=metricas(real, media),
                               cobertura=100 * ((real >= q05) & (real <= q95)).mean()))
        print(f'  {nombre} lista')
    tabla = pd.DataFrame([{'propiedad': r['nombre'], 'unidad': r['unidad'],
                           **{f'{k} ent': v for k, v in r['entreno'].items()},
                           **{f'{k} prueba': v for k, v in r['prueba'].items()},
                           'cobertura 90 %': r['cobertura']} for r in resultados])
    pd.set_option('display.width', 200)
    print(tabla.round(2).to_string(index=False))
    graficar_predreal(resultados, carpeta / 'fig_predreal.png')
    salida_tex = carpeta / 'modelo_propiedades.tex'
    salida_tex.write_text(latex_propiedades(resultados, descripcion, len(datos)), encoding='utf-8')
    print('Guardado:', salida_tex)


# ---------------------------------------------------------------------------------------- main

def buscar_excel():
    aqui = Path(__file__).resolve().parent
    for carpeta in [aqui / 'datos', aqui]:
        encontrados = sorted(carpeta.glob('Recocido*.xlsx'))
        if encontrados:
            return encontrados[0]
    sys.exit('No encontré el Excel. Pónganlo en datos/ o pasen la ruta: python test.py "ruta/al/archivo.xlsx"')


def main(argumentos):
    modos = [a for a in argumentos if a in ('riesgo', 'propiedades')] or ['riesgo', 'propiedades']
    rutas = [a for a in argumentos if a.lower().endswith('.xlsx')]
    ruta = Path(rutas[0]) if rutas else buscar_excel()
    print('Excel:', ruta)
    datos = cargar_datos(ruta)
    print(f'{len(datos)} rollos con laboratorio, {datos["falla"].sum()} fallas')   # deben salir 815 y 50
    if 'riesgo' in modos:
        correr_riesgo(datos, ruta.parent)
    if 'propiedades' in modos:
        correr_propiedades(datos, ruta.parent)


if __name__ == '__main__':                     # necesario en Windows: PyMC lanza procesos
    main(sys.argv[1:])