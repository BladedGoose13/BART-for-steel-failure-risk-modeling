r"""BART del recocido — copia en .py de notebooks/BART_recocido.ipynb (respaldo por si el notebook falla).

Mismo modelo y mismos pasos que el notebook de Max: un BART por propiedad (cedencia, resistencia, elongación; m = 50),
entradas espesor, ancho, peso, reducción y DOSIS del punto frío (física de Paulina, datos/dosis_historial.csv de
tools/dosis_historial.py), benchmark ASTM A1008 provisional (cedencia ≤ 40 ksi, elongación ≥ 30 %).

Correcciones mínimas respecto al notebook (por pymc 6.4, donde `mu` salía congelado al predecir con datos nuevos):
  1. predecir(): pide re-muestrear `mu` con los datos nuevos (sample_vars=['mu'], sugerencia del agente de la noche; en
     pymc 5 ese argumento no existe y se omite), verifica que `mu` tenga una columna por rollo nuevo y, si pymc lo
     devolvió congelado, usa los árboles guardados por pymc-bart como último recurso.
  2. `y` ~ Normal(mu, sigma) se muestrea con numpy a partir de los draws de `mu` y `sigma`: es la misma verosimilitud
     del modelo y ya no depende de la forma del observado.
  3. En Windows las cadenas corren en serie (cores=1), como en test.py.
  4. Orden: primero exporta la tabla de la app y la curva de riesgo contra dosis; la validación cruzada (15 BART) va al
     final, así un fallo o una espera larga no deja a la app sin tabla.

Uso (desde la raíz del repo, con el entorno de pymc):
    python notebooks/bart_recocido.py              # entrena, exporta, curva de riesgo y validación cruzada
    python notebooks/bart_recocido.py --sin-cv     # solo lo que necesita la app (más rápido)
    python notebooks/bart_recocido.py --rapido     # 2 cadenas × 500 draws (prueba rápida)
Entradas (datos/, no se suben): 'Recocido -Tec.xlsx' (o Recocido*.xlsx) y dosis_historial.csv.
Salidas (datos/, no se suben): modelo_tabla.json, riesgo_dosis.json, riesgo_dosis.png, bart_metricas.json.
"""
import argparse
import inspect
import json
import sys
import time
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import pymc as pm
import pymc_bart as pmb
from scipy.stats import norm
from sklearn.metrics import brier_score_loss, log_loss, mean_squared_error, r2_score, roc_auc_score
from sklearn.model_selection import GroupKFold

RAIZ = Path(__file__).resolve().parent.parent
DATOS = RAIZ / 'datos'

# 1. Entradas, salidas y benchmark (igual que el notebook)
entradas = ['RH- Espesor', 'RH- Ancho', 'RH- Peso Entrada', 'Reducción en frío', 'dosis']
salidas = ['Tensión L - Punto de cedencia', 'Tensión L - Resistencia', 'Tensión L - Elongación']
nombres = ['cedencia', 'resistencia', 'elongacion']
CEDENCIA_MAX = 40     # ksi
ELONGACION_MIN = 30   # %

X_ENTRENAMIENTO = {}  # id(modelo) → X con que se entrenó (para detectar mu congelado)


def cargar():
    """2. Datos: misma limpieza que el notebook."""
    xlsx = DATOS / 'Recocido -Tec.xlsx'
    if not xlsx.exists():
        candidatos = sorted(DATOS.glob('Recocido*.xlsx')) + sorted(RAIZ.glob('Recocido*.xlsx'))
        if not candidatos:
            sys.exit('No encuentro el Excel Recocido*.xlsx en datos/ ni en la raíz del repo')
        xlsx = candidatos[0]
    if not (DATOS / 'dosis_historial.csv').exists():
        sys.exit('Falta datos/dosis_historial.csv: corre antes python tools/dosis_historial.py')
    df = pd.read_excel(xlsx, header=1)
    dosis = pd.read_csv(DATOS / 'dosis_historial.csv', dtype={'Material': str})
    df = df.drop_duplicates('Material')
    df['Reducción en frío'] = 100 * (1 - df['RH- Espesor'] / df['TDM- Espesor Entrada'])
    df = df[(df['RH- Temperatura Saturacion'] > 1150) & (df['RH-Tiempo Neto carga'] < 4000)]
    df['Material'] = df['Material'].astype(str)
    hist = df.merge(dosis[['Material', 'dosis']], on='Material').dropna(subset=entradas + salidas)
    print(f'Excel: {xlsx.name} · rollos con dosis y laboratorio: {len(hist)}', flush=True)
    return hist


def ajustar(X, y, rapido=False):
    """3. El modelo: la propiedad es la suma de 50 árboles más un ruido normal (sigma)."""
    kw = dict(random_seed=0, progressbar=False)
    if rapido:
        kw.update(draws=500, tune=500, chains=2)
    if sys.platform == 'win32':
        kw['cores'] = 1
    with pm.Model() as modelo:
        x = pm.Data('x', X)
        mu = pmb.BART('mu', x, y, m=50)                  # valor esperado de la propiedad
        sigma = pm.HalfNormal('sigma', y.std())          # dispersión entre rollos iguales
        pm.Normal('y', mu, sigma, observed=y, shape=mu.shape)
        idata = pm.sample(**kw)
    X_ENTRENAMIENTO[id(modelo)] = np.asarray(X, float)
    return modelo, idata


# ---------------------------------------------------------------------------------- 4. predicción (corregida)

def _congelado(modelo, idata, X, mu):
    """True si pymc devolvió los mu del entrenamiento aunque X sea otro (el error de pymc 6.4)."""
    Xe = X_ENTRENAMIENTO.get(id(modelo))
    X = np.asarray(X, float)
    if Xe is None or (Xe.shape == X.shape and np.allclose(Xe, X)):
        return False
    post = np.asarray(idata.posterior['mu'].values)
    post = post.reshape(-1, post.shape[-1])
    return post.shape == mu.shape and np.allclose(post, mu)


def _mu_con_arboles(modelo, idata, X):
    """Último recurso: la suma de árboles que guardó pymc-bart (API interna, puede cambiar entre versiones)."""
    try:
        from pymc_bart.utils import _sample_posterior
        arboles = modelo['mu'].owner.op.all_trees
        n = idata.posterior.sizes['chain'] * idata.posterior.sizes['draw']
        pred = np.asarray(_sample_posterior(arboles, X=np.asarray(X, float), rng=np.random.default_rng(0), size=n))
        pred = pred.reshape(-1, pred.shape[-1])
        if pred.shape[-1] == len(X):
            print('  [aviso] mu predicho con los árboles de pymc-bart', flush=True)
            return pred
        print(f'  [aviso] los árboles dieron forma {pred.shape} para {len(X)} rollos', flush=True)
    except Exception as e:  # noqa: BLE001
        print(f'  [aviso] tampoco funcionó con los árboles de pymc-bart: {type(e).__name__}: {e}'[:300], flush=True)
    return None


def _mu_nuevo(modelo, idata, X):
    """Draws de mu (draws × rollos) para X nuevo."""
    base = dict(var_names=['mu'], random_seed=0, progressbar=False)
    intentos = []
    if 'sample_vars' in inspect.signature(pm.sample_posterior_predictive).parameters:
        intentos.append(dict(base, sample_vars=['mu']))   # pymc ≥ 6: re-muestrear mu con los datos nuevos
    intentos.append(base)                                 # pymc 5
    errores = []
    with modelo:
        pm.set_data({'x': np.asarray(X, float)})
        for kw in intentos:
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter('ignore')
                    pp = pm.sample_posterior_predictive(idata, **kw)
                mu = np.asarray(pp.posterior_predictive['mu'].values)
                mu = mu.reshape(-1, mu.shape[-1])
                if mu.shape[1] == len(X) and not _congelado(modelo, idata, X, mu):
                    return mu
                errores.append(f'{sorted(kw)}: mu con forma {mu.shape} para {len(X)} rollos (congelado)')
            except Exception as e:  # noqa: BLE001
                errores.append(f'{sorted(kw)}: {type(e).__name__}: {e}'[:300])
    mu = _mu_con_arboles(modelo, idata, X)
    if mu is not None:
        return mu
    raise RuntimeError('No se pudo predecir mu con datos nuevos:\n  ' + '\n  '.join(errores))


def predecir(modelos, X):
    """Para cualquier rollo: draws de mu (valor esperado), de y (lo que mediría el laboratorio) y de sigma."""
    rng = np.random.default_rng(0)
    mus, sigmas = [], []
    for modelo, idata in modelos:
        mus.append(_mu_nuevo(modelo, idata, X))
        sigmas.append(np.asarray(idata.posterior['sigma'].values).ravel())
    k = min(min(len(m) for m in mus), min(len(s) for s in sigmas))   # mismos draws en las 3 propiedades
    mu = np.stack([m[:k] for m in mus], -1)                           # (draws, rollos, 3)
    sigma = np.stack([s[:k] for s in sigmas], -1)                     # (draws, 3)
    y = mu + sigma[:, None, :] * rng.standard_normal(mu.shape)        # y ~ Normal(mu, sigma), la verosimilitud del modelo
    return mu, y, sigma


def prob_falla(mu, sigma):
    """P(cedencia > 40) o P(elongación < 30) en cada draw, con la normal de cada propiedad."""
    p_ced = norm.sf((CEDENCIA_MAX - mu[:, :, 0]) / sigma[:, [0]])
    p_elo = norm.cdf((ELONGACION_MIN - mu[:, :, 2]) / sigma[:, [2]])
    return 1 - (1 - p_ced) * (1 - p_elo)


def resumen(modelos, X):
    mu, y, sigma = predecir(modelos, X)
    tabla = pd.DataFrame()
    for k, nombre in enumerate(nombres):
        tabla[nombre] = mu[:, :, k].mean(0)
        tabla[nombre + '_p05'] = np.quantile(y[:, :, k], 0.05, axis=0)
        tabla[nombre + '_p95'] = np.quantile(y[:, :, k], 0.95, axis=0)
    p = prob_falla(mu, sigma)
    tabla['p_falla'] = p.mean(0)
    tabla['p90'] = np.quantile(p, 0.90, axis=0)
    return tabla


# ---------------------------------------------------------------------------------- 6. exportar a la app

def exportar_tabla(modelos, hist):
    K = 100
    d01, d99 = hist['dosis'].quantile([0.01, 0.99])
    ejes = {'dosis': np.geomspace(d01, d99, 10).round(3).tolist(),
            'espesor': np.unique(hist['RH- Espesor'].quantile([0, .1, .25, .5, .75, .9, 1]).round(3)).tolist(),
            'reduccion': np.unique(hist['Reducción en frío'].quantile([0, .25, .5, .75, 1]).round(1)).tolist()}
    ancho, peso = hist['RH- Ancho'].median(), hist['RH- Peso Entrada'].median()
    nodos = [[e, ancho, peso, r, d] for d in ejes['dosis'] for e in ejes['espesor'] for r in ejes['reduccion']]
    mu, y, sigma = predecir(modelos, np.array(nodos, float))
    mu = mu[np.linspace(0, len(mu) - 1, min(K, len(mu))).astype(int)]
    K = len(mu)
    nd, ne, nr = len(ejes['dosis']), len(ejes['espesor']), len(ejes['reduccion'])
    bloque = mu.round(2).reshape(K, nd, ne, nr, 3).transpose(1, 2, 3, 4, 0)
    tabla_app = {'ejemplo': False, 'version': 1, 'propiedades': ['ys', 'uts', 'el'],
                 'sigma': sigma.mean(0).round(3).tolist(), 'ejes': ejes,
                 'dominio': {'dMin': round(float(d01), 3), 'dMax': round(float(d99), 3)},
                 'familias': {'general': {'mu': bloque.tolist()}}}
    with open(DATOS / 'modelo_tabla.json', 'w', encoding='utf-8') as f:
        json.dump(tabla_app, f)
    print(f'escrito datos/modelo_tabla.json ({nd}×{ne}×{nr} nodos × {K} draws)', flush=True)


def riesgo_vs_dosis(modelos, hist):
    """El modelo conjunto: dosis del punto frío (física de Paulina) → BART → P(fuera de especificación)."""
    d01, d99 = hist['dosis'].quantile([0.01, 0.99])
    dosis = np.geomspace(max(float(d01) / 2, 1e-3), float(d99) * 2, 40)
    ancho, peso = hist['RH- Ancho'].median(), hist['RH- Peso Entrada'].median()
    red = hist['Reducción en frío'].median()
    casos = {f'espesor p{int(q * 100)} ({hist["RH- Espesor"].quantile(q):.2f} mm)': hist['RH- Espesor'].quantile(q)
             for q in (0.25, 0.5, 0.9)}
    salida = {'dosis': dosis.round(4).tolist(), 'dominio': [float(d01), float(d99)],
              'fijos': {'ancho_mm': float(ancho), 'peso': float(peso), 'reduccion_pct': float(red)}, 'curvas': {}}
    for nombre, e in casos.items():
        X = np.array([[e, ancho, peso, red, d] for d in dosis], float)
        mu, _, sigma = predecir(modelos, X)
        p = prob_falla(mu, sigma)
        salida['curvas'][nombre] = {'media': p.mean(0).round(5).tolist(),
                                    'p10': np.quantile(p, 0.10, axis=0).round(5).tolist(),
                                    'p90': np.quantile(p, 0.90, axis=0).round(5).tolist()}
    with open(DATOS / 'riesgo_dosis.json', 'w', encoding='utf-8') as f:
        json.dump(salida, f)
    print('escrito datos/riesgo_dosis.json', flush=True)
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        fig, ax = plt.subplots(figsize=(7, 4.2))
        for nombre, c in salida['curvas'].items():
            ax.plot(dosis, 100 * np.array(c['media']), lw=2, label=nombre)
            ax.fill_between(dosis, 100 * np.array(c['p10']), 100 * np.array(c['p90']), alpha=0.18)
        ax.axvspan(dosis[0], d01, color='0.85', zorder=0)
        ax.axvspan(d99, dosis[-1], color='0.85', zorder=0)
        ax.set_xscale('log')
        ax.set_xlabel('dosis del punto frío [h-eq a 700 °C] · física de Paulina')
        ax.set_ylabel('P(fuera de especificación) [%]')
        ax.set_title('Riesgo contra dosis (modelo conjunto): media y banda P10–P90; gris = fuera del historial')
        ax.legend(frameon=False, fontsize=8)
        fig.tight_layout()
        fig.savefig(DATOS / 'riesgo_dosis.png', dpi=200)
        print('escrito datos/riesgo_dosis.png', flush=True)
    except Exception as e:  # noqa: BLE001
        print(f'  [aviso] sin figura: {type(e).__name__}: {e}', flush=True)


# ---------------------------------------------------------------------------------- 5. validación cruzada

def validar(hist, X, Y, rapido=False):
    grupos = hist['RH- Fecha Produccion'].values
    partes = []
    for i, (entrena, prueba) in enumerate(GroupKFold(n_splits=5).split(X, Y, grupos)):
        print(f'  pliegue {i + 1}/5', flush=True)
        modelos_cv = [ajustar(X[entrena], Y[entrena, k], rapido) for k in range(3)]
        parte = resumen(modelos_cv, X[prueba])
        parte.index = hist.index[prueba]
        partes.append(parte)
    cv = pd.concat(partes).loc[hist.index]
    metricas = {'propiedades': []}
    for k, nombre in enumerate(nombres):
        real = Y[:, k]
        dentro = (real >= cv[nombre + '_p05']) & (real <= cv[nombre + '_p95'])
        metricas['propiedades'].append({'propiedad': nombre, 'R2': float(r2_score(real, cv[nombre])),
                                        'RMSE': float(np.sqrt(mean_squared_error(real, cv[nombre]))),
                                        'cobertura_90': float(dentro.mean())})
    falla_real = (Y[:, 0] > CEDENCIA_MAX) | (Y[:, 2] < ELONGACION_MIN)
    p = cv['p_falla'].values
    n10 = int(np.ceil(0.10 * len(p)))
    metricas['falla'] = {'AUC': float(roc_auc_score(falla_real, p)),
                         'LogLoss': float(log_loss(falla_real, np.clip(p, 1e-6, 1 - 1e-6))),
                         'Brier': float(brier_score_loss(falla_real, p)),
                         'captura_10': float(falla_real[np.argsort(-p)[:n10]].sum() / falla_real.sum())}
    with open(DATOS / 'bart_metricas.json', 'w', encoding='utf-8') as f:
        json.dump(metricas, f, indent=1)
    print(pd.DataFrame(metricas['propiedades']).round(3).to_string(index=False))
    print(pd.Series(metricas['falla']).round(3).to_string())


def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:  # noqa: BLE001
        pass
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--sin-cv', action='store_true', help='no correr la validación cruzada')
    ap.add_argument('--rapido', action='store_true', help='2 cadenas × 500 draws')
    a = ap.parse_args()
    t0 = time.time()
    hist = cargar()
    X = hist[entradas].values.astype(float)
    Y = hist[salidas].values.astype(float)
    print('entrenando los 3 BART…', flush=True)
    modelos = [ajustar(X, Y[:, k], a.rapido) for k in range(3)]
    print(f'  listo en {time.time() - t0:.0f} s', flush=True)
    print(resumen(modelos, X).round(2).head().to_string(), flush=True)
    exportar_tabla(modelos, hist)
    riesgo_vs_dosis(modelos, hist)
    if not a.sin_cv:
        print('validación cruzada (15 BART)…', flush=True)
        validar(hist, X, Y, a.rapido)
    print(f'terminado en {time.time() - t0:.0f} s', flush=True)


if __name__ == '__main__':
    main()
