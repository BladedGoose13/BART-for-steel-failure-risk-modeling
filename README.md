# Annealing Time Optimization and Mechanical Failure Risk Modeling in Industrial Steels Using BART
![Ternium](https://img.shields.io/badge/socio%20formador-Ternium-F26522) ![Tec](https://img.shields.io/badge/Tec%20de%20Monterrey-F2007B-0039A6) ![sueño](https://img.shields.io/badge/horas%20de%20sueño-404%20not%20found-red) ![café](https://img.shields.io/badge/combustible-café%20☕-6F4E37) ![entropía](https://img.shields.io/badge/entropía%20del%20repo-en%20aumento%20📈-orange)
> **Language note:** this README is in English, but the rest of the project is in Spanish (es-MX): the app
> interface, the source code (identifiers and comments), the notebooks, the configuration files, the commit
> history and all the documentation in `docs/`. Interface labels are quoted below in Spanish, exactly as they
> appear in the app, with an English gloss. A few notes from the team are kept in their original Spanish.

Academic prototype with support and data provided by Ternium on the Statistical Mechanics course (F2007B, Tecnológico de Monterrey). It simulates the bell-type
annealing of a load of up to 4 coils and estimates the thermal dose at each coil's cold spot, the probability
that each coil falls out of specification for its destination, and the optimal soaking time `t*` with its
uncertainty. It includes a **Planta en vivo** (live plant) section that runs on simulated data and connects to
a real gateway once its URL is configured. Ternium xfa dame jale que no llego a fin de mes

## Screenshots

| Modelo · Mapas de calor (Paulina's heat maps, animated) | Modelo · Acomodo (old vs new stacking) |
|---|---|
| ![Modelo](docs/capturas/v5_modelo_mapas.png) | ![Acomodo](docs/capturas/v5_modelo_acomodo.png) |

| Horno 3D (Carga, Receta, Rollo) | Dashboard (Rollos) |
|---|---|
| ![Horno 3D](docs/capturas/v5_horno.png) | ![Dashboard](docs/capturas/v5_dashboard_rollos.png) |

## The real code: Paulina's physics + Max's BART

- **Thermal model:** `notebooks/modelo_termico_y_optimizacion_FINAL.ipynb` (Paulina) is the reference and is frozen.
  `python tools/extraer_fisica.py` copies its functions verbatim into `fisica/` (Python, with a sha256 manifest;
  `test/fisica_congelada.mjs` fails if anyone edits `fisica/` by hand). `src/fisica/` is the line-by-line JS
  translation that runs in the app's Web Worker; `test/paridad_fisica.mjs` checks it against the notebook (worst
  error: dose 0.008 %, temperature 0.005 °C). `python tools/referencia_fisica.py` re-runs the notebook unchanged
  (every printed output matches) and exports the reference. Any change to the physics goes first in
  `docs/CAMBIOS_FISICA.md`.
- **Heat maps are inferno** everywhere (Paulina's request).
- **BART (local only, never committed):** `python tools/dosis_historial.py` computes the cold-spot dose of every
  historical coil with Paulina's physics → `datos/dosis_historial.csv`; `python tools/correr_bart.py` runs Max's
  `notebooks/BART_recocido.ipynb` unchanged to export `datos/modelo_tabla.json`. If that file exists, `npm run build`
  embeds it (that `dist/` must not be published; `TABLA_EJEMPLO=1 npm run build` builds the public one). Status and
  open assumptions in `docs/12_codigo_real.md` §7.

## Navigation

Three levels: **process** (top of the side menu: Recocido; Laminado en frío, cold rolling, appears as
«próximamente», coming soon), **view** (side menu, shortcuts `1`–`4`) and **tab** (above the content). The URL
stores all three in the hash, for example `#/recocido/dashboard/termico`, so you can share a direct link and
use back/forward. A mode switch above the menu groups the views: **Simulación individual** (single simulation:
Horno 3D, Dashboard, Modelo) and **En vivo** (live).

- **Horno 3D** (`horno`, 3D furnace): tabs Carga (load: stack and yard, drag and drop), Receta (recipe:
  temperature, time and furnace type) and Rollo (settings for the selected coil). The 3D viewer and the cycle
  animation stay visible in all three.
- **Dashboard** (`dashboard`): Optimización (t*, cost, risk map), Rollos (coils: risk and a simple
  interval chart of the mechanical properties against the destination limits), Térmico (thermal) and Tablas (tables).
- **Modelo** (`modelo`, Paulina's model): Mapas de calor (animated r–z heat maps of the whole stack at real scale:
  own / common / deficit / diametral cut), Acomodo (old vs optimal stacking, same color scale), Curva (old vs new gas
  curve, savings in minutes with the 715 °C caveat) and BART (properties and risk before vs after). Credits: Paulina ·
  Yang et al. 2025.
- **En vivo** (`en-vivo`, live): Bases (table and detail with digital twin), Alarmas (active alarms), Tendencias
  (trends for one base) and Eventos (event log).
- **En vivo → Horno 3D:** clicking a base id or a coil in the table opens the furnace in live mode (the plant's
  load, recipe and time; read-only). The «En vivo · Bxx» chip goes back to the table. Details in
  `docs/09_navegacion.md`.
- **Conexión** (connection; footer of the menu, `conexion`): green/amber/red dot with the status of the data
  source; opens Datos y conexión (data and connection: demo source, gateway or historical CSV, tag mapping,
  example costs and specifications, coil import).

## Running

Este deberia funcionar independiente del path pero si no me dicen y lo checo 

this should work regardless of path but if not pls send me a whatsapp so I can make my claude agent count to 1e27 digit by digit

atte: max

xoxo


### Requirements:

Node.js (despues reinicia kernel o alt f4 sale igual xd):

PowerShell:
```powershell
winget install OpenJS.NodeJS.LTS
```
Bash:
```bash
sudo apt install -y git tmux nodejs npm
```
### Ahora para el notebook:

Pip:
```
py -m pip install -r requirements.txt
```
Conda:
```
conda env create -f environment.yml
conda activate bart-recocido
```

### Deploy
Bash:
```bash
mkdir -p ~/termo
cat > ~/termo/demo.sh <<'EOF'
#!/usr/bin/env bash
# Levanta la app y la planta virtual en localhost desde una copia aparte (~/termo/demo, rama main),
# para no chocar con los agentes que trabajan en ~/termo/recocido-campana.
# Uso: bash ~/termo/demo.sh                                    (planta normal)
#      bash ~/termo/demo.sh --falla B07:ventilador_detenido     (planta con una falla)
set -e
[ -d "$HOME/.local/node/bin" ] && export PATH="$HOME/.local/node/bin:$PATH"
D="$HOME/termo/demo"

# 1. Código: clona la primera vez; después solo trae lo nuevo de main
if [ -d "$D/.git" ]; then git -C "$D" pull --ff-only
else git clone https://github.com/BladedGoose13/BART-for-steel-failure-risk-modeling.git "$D"; fi
cd "$D"

# 2. Dependencias: reinstala solo si falta node_modules o cambió el lockfile
instalar() { [ -d "$1/node_modules" ] && [ ! "$1/package-lock.json" -nt "$1/node_modules/.package-lock.json" ] || npm ci --prefix "$1"; }
instalar . && instalar gateway && instalar tools/planta-virtual
npm run build

# 3. Cierra la demo anterior y revisa que los puertos estén libres
tmux kill-session -t demo 2>/dev/null && sleep 6 || true
for p in 8765 8787 8788 4840 1883; do
  if ss -ltn | grep -q ":$p "; then echo "El puerto $p está ocupado. Cierra lo que lo usa (o corre: fuser -k $p/tcp) y vuelve a intentar."; exit 1; fi
done

# 4. App y planta virtual + gateway, cada una en su ventana de tmux
tmux new-session -d -s demo -n app -c "$D" "export PATH='$PATH'; npm run serve"
tmux new-window -t demo -n planta -c "$D" "export PATH='$PATH'; npm run planta -- $*"
echo "App:     http://localhost:8765/dist/index.html"
echo "Gateway: en la app, Datos y conexión → Gateway → ws://127.0.0.1:8787"
echo "Ver la planta o mandarle comandos: tmux attach -t demo   (Ctrl+b n cambia de ventana · Ctrl+b d sale)"
echo "Apagar todo: tmux kill-session -t demo"
EOF
```


PowerShell:
```powershell
New-Item -ItemType Directory -Force "$HOME\termo" | Out-Null
@'
# demo.ps1 - Levanta la app y la planta virtual en localhost desde una copia aparte
# ($HOME\termo\demo, rama main), para no chocar con la copia en la que trabajas.
# Uso: powershell -ExecutionPolicy Bypass -File $HOME\termo\demo.ps1
#      powershell -ExecutionPolicy Bypass -File $HOME\termo\demo.ps1 -Falla B07:ventilador_detenido
param([string]$Falla)

$T = Join-Path $HOME 'termo'
$D = Join-Path $T 'demo'
$pidFile = Join-Path $T 'demo.pids'
function Check { if ($LASTEXITCODE -ne 0) { Write-Host 'Falló el paso anterior; revisa el error de arriba.'; exit 1 } }

# 1. Código: clona la primera vez; después solo trae lo nuevo de main
if (Test-Path (Join-Path $D '.git')) { git -C $D pull --ff-only; Check } else {
    git clone https://github.com/BladedGoose13/BART-for-steel-failure-risk-modeling.git $D; Check }
Set-Location $D

# 2. Dependencias: reinstala solo si falta node_modules o cambió el lockfile
function Instalar($dir) {
    $marca = Join-Path $dir 'node_modules\.package-lock.json'
    $lock  = Join-Path $dir 'package-lock.json'
    if (-not (Test-Path $marca) -or (Get-Item $lock).LastWriteTime -gt (Get-Item $marca).LastWriteTime) {
        npm ci --prefix $dir; Check
    }
}
Instalar '.'; Instalar 'gateway'; Instalar 'tools\planta-virtual'
npm run build; Check

# 3. Cierra la demo anterior y revisa que los puertos estén libres
if (Test-Path $pidFile) {
    foreach ($id in Get-Content $pidFile) { taskkill /PID $id /T /F 2>&1 | Out-Null }
    Remove-Item $pidFile
    Start-Sleep 6
}
foreach ($p in 8765, 8787, 8788, 4840, 1883) {
    $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
    if ($c) {
        Write-Host "El puerto $p está ocupado. Ciérralo con: Stop-Process -Id $($c[0].OwningProcess) -Force"
        exit 1
    }
}

# 4. App y planta virtual + gateway, cada una en su propia ventana
$planta = 'npm run planta'
if ($Falla) { $planta += " -- --falla $Falla" }
$w1 = Start-Process powershell -PassThru -WorkingDirectory $D -ArgumentList "-NoExit -ExecutionPolicy Bypass -Command `$host.UI.RawUI.WindowTitle='demo app'; npm run serve"
$w2 = Start-Process powershell -PassThru -WorkingDirectory $D -ArgumentList "-NoExit -ExecutionPolicy Bypass -Command `$host.UI.RawUI.WindowTitle='demo planta'; $planta"
$w1.Id, $w2.Id | Set-Content $pidFile

Write-Host 'App:     http://localhost:8765/dist/index.html'
Write-Host 'Gateway: en la app, Datos y conexión -> Gateway -> ws://127.0.0.1:8787'
Write-Host 'La planta corre en la ventana "demo planta"; ahí le puedes mandar comandos.'
Write-Host 'Apagar todo: cierra las dos ventanas (o vuelve a correr el script para reiniciar).'
'@ | Set-Content -Encoding UTF8 "$HOME\termo\demo.ps1"
```
### Despues de pegar eso en la terminal es esto`

```bash
bash ~/termo/demo.sh
```
or
```powershell
powershell -ExecutionPolicy Bypass -File $HOME\termo\demo.ps1
```

deberia salir en ```http://localhost:8765/dist/index.html``` u otro puerto de localhost.

## Notebook (PCA + BART)

`notebooks/PCA_extendido_v11.ipynb` runs the PCA, trains one BART per property and exports
`src/modelo_tabla.json`, the table the app uses. Run it on your own computer, not on Colab.

### 1. Create the environment

**Option A: conda (recommended).** Works with Anaconda, Miniconda or Miniforge.

```bash
conda env create -f environment.yml
conda activate bart-recocido
```

- If `environment.yml` changes, update with `conda env update -f environment.yml --prune`.
- In PowerShell, if `conda activate` doesn't work, run `conda init powershell` once and reopen the terminal.

**Option B: pip.** You need Python 3.12 to 3.14.

Windows (PowerShell):

```powershell
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Linux or macOS:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

- If PowerShell blocks `Activate.ps1`, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- If importing PyMC shows `g++ not detected`, PyMC will run much slower. Use option A.

### 2. Data (never committed)

Copy `Recocido -Tec.xlsx` into the `datos/` folder. Git ignores that folder, so neither the Excel file nor
anything else you put there reaches GitHub.

### 3. Open the notebook

In VS Code, with the Python and Jupyter extensions:

1. Open the repo folder (File → Open Folder) and then `notebooks/PCA_extendido_v11.ipynb`.
2. Select Kernel → Python Environments → `bart-recocido` (or `.venv` if you used pip).
3. Once per clone, in the terminal: `nbstripout --install` (git strips the notebook outputs on every commit).

To confirm the environment: `import sys; print(sys.executable)` should point to `bart-recocido` or `.venv`.

## Gateway and live mode

With the Gateway source, the live 3D furnace of a base (click its id in En vivo → Bases) draws the thermal field
of the gateway's digital twin up to "now" (computed from the measured temperature), followed by the dimmed
projection: the engine continues with the recipe from the twin's state at "now" (no color jump). The fan is
modeled physically (h ∝ rpm^0.8 with a natural-convection floor; example values in `config/ventilador.json`),
and a notice in the viewer says where the field comes from and whether it is degraded. With the demo source,
the 3D view uses the model with the planned recipe. Contract (`ver` → `campo`) in `docs/02_arquitectura.md`.

End-to-end test with the virtual plant (it starts and stops `npm run planta` by itself; it needs the ports in
`config/puertos.json` to be free, plus `npm run planta:instalar`, `npm run build` and `npm run serve` in another
terminal):

```bash
npm run test:e2e:planta    # connects the app to the gateway, opens the 3D view of one base, injects ventilador_detenido (stopped fan) and compares its field and measured temperature with another base
```

Architecture, environment variables, ports and how to point to real servers in `docs/10_conexiones.md`.

## Structure

```
fisica/         Paulina's physics extracted verbatim from her notebook (generated; never edited by hand)
src/fisica/     JS translation of Paulina's physics (with numerical parity) + app glue and Modelo-view computations
src/            v0.3 engine (still used by the live mode), furnaces and stack (furnace), worker, risk model (model),
                WebGL2 3D scene (scene3d), views (horno, tablero, modelo, planta, datos, lateral), charts, UI, styles
tools/          extractor, notebook reference, historical dose driver, BART runner, virtual plant
src/datos/      data-source layer: interface, store, demo, CSV replay, gateway, tag mapping
gateway/        example on-prem gateway (Node, read-only) with its own package.json and tests
test/           Node and Playwright tests (screenshots in test/capturas)
notebooks/      team notebook: PCA + BART per property and t* for one load
config/         example sensor tag mapping (example, configurable)
docs/           product, architecture, physics and model, design, live plant, backlog, data, screenshots
```

Screenshots of the current version are in `docs/capturas/v5_*` (Modelo view, 3D furnace, Dashboard and mobile);
the `v4_*`, `final_*` and `v3_*` ones are from earlier versions. Night log: `docs/BITACORA.md`.

## Documentation

- my brain and pain
