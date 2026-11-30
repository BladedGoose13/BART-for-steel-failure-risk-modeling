# Recocido en campana — simulador y modelo de riesgo

Prototipo académico del reto Ternium (F2007B, Tec de Monterrey). Simula el recocido en campana de una carga de
hasta 4 rollos, estima la dosis térmica del punto frío de cada rollo, la probabilidad de que salga de
especificación según su destino y el tiempo de saturación óptimo `t*` con su incertidumbre. Incluye una sección
**Planta en vivo** que funciona con datos simulados y se conecta a un gateway real si se configura su URL.

> Estado: **v0.3**. Los tipos de horno, costos, especificaciones por destino, nombres de tags y umbrales de
> alarma son **ejemplos** (marcados así en la interfaz y el código) y se pueden configurar. El modelo de
> propiedades es de demostración (JMAK) hasta conectar los BART del notebook.

## Capturas

| Horno 3D (Carga, Receta, Rollo) | Dashboard (Optimización) |
|---|---|
| ![Horno 3D](docs/capturas/v4_horno.png) | ![Dashboard](docs/capturas/v4_dashboard.png) |

## Navegación

Tres niveles: **proceso** (arriba del menú lateral: Recocido; Laminado en frío aparece como «próximamente»),
**vista** (menú lateral, atajos `1`–`3`) y **pestaña** (arriba del contenido). La URL guarda los tres en el hash,
por ejemplo `#/recocido/dashboard/termico`, así que se puede compartir un enlace directo y usar atrás/adelante.

- **Horno 3D** (`horno`): pestañas Carga (pila y patio, arrastrar y soltar), Receta (temperatura, tiempo y tipo de
  horno) y Rollo (ajustes del rollo elegido). El visor 3D y la animación del ciclo quedan visibles en las tres.
- **Dashboard** (`dashboard`): Optimización (t*, costo, mapa de riesgo), Rollos, Térmico y Tablas.
- **En vivo** (`en-vivo`): Bases (tabla y detalle con gemelo digital), Alarmas (activas), Tendencias (una base) y
  Eventos (registro).
- **En vivo → Horno 3D:** clic en el id de una base o en un rollo de la tabla abre el horno en modo en vivo (carga,
  receta y tiempo de la planta, solo lectura). El chip «En vivo · Bxx» regresa a la tabla. Detalle en
  `docs/09_navegacion.md`.
- **Conexión** (pie del menú, `conexion`): punto verde/ámbar/rojo con el estado de la fuente; abre Datos y conexión
  (fuente demo, gateway o CSV histórico, mapeo de tags, costos y especificaciones de ejemplo, importar rollos).

## Correr

Este deberia funcionar independiente del path pero si no me dicen y lo checo xoxo
atte: max



### Requerimientos:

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


Powershell:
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
o
```powershell
powershell -ExecutionPolicy Bypass -File $HOME\termo\demo.ps1
```

deberia salir en ```http://localhost:8765/dist/index.html``` u otro puerto de localhost.

## Notebook (PCA + BART)

`notebooks/PCA_extendido_v11.ipynb` hace el PCA, entrena el BART por propiedad y exporta
`src/modelo_tabla.json`, la tabla que usa la app. Corre en tu computadora, no en Colab.

### 1. Crear el entorno

**Opción A: conda (recomendada).** Funciona con Anaconda, Miniconda o Miniforge.

```bash
conda env create -f environment.yml
conda activate bart-recocido
```

- Si `environment.yml` cambia, actualiza con `conda env update -f environment.yml --prune`.
- En PowerShell, si `conda activate` no funciona, corre `conda init powershell` una vez y vuelve a abrir la terminal.

**Opción B: pip.** Necesitas Python 3.12 a 3.14.

Windows (PowerShell):

```powershell
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Linux o macOS:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

- Si PowerShell bloquea `Activate.ps1`, corre `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- Si al importar PyMC aparece `g++ not detected`, PyMC va a correr mucho más lento. Usa la opción A.

### 2. Datos (nunca se suben)

Copia `Recocido -Tec.xlsx` a la carpeta `datos/`. Git la ignora, así que ni el Excel ni nada de lo que
pongas ahí llega a GitHub.

### 3. Abrir el notebook

En VS Code, con las extensiones Python y Jupyter:

1. Abre la carpeta del repo (File → Open Folder) y luego `notebooks/PCA_extendido_v11.ipynb`.
2. Select Kernel → Python Environments → `bart-recocido` (o `.venv` si usaste pip).
3. Una vez por clon, en la terminal: `nbstripout --install` (git quita las salidas del notebook en cada commit).

Para confirmar el entorno: `import sys; print(sys.executable)` debe apuntar a `bart-recocido` o `.venv`.

## Gateway y en vivo

Con la fuente Gateway, el Horno 3D en vivo de una base (clic en su id en En vivo → Bases) dibuja hasta «ahora» el campo
térmico del gemelo del gateway (calculado con la T medida) y después la proyección atenuada: el motor sigue con la receta
desde el estado del gemelo en «ahora» (sin salto de color). El ventilador entra con física (h ∝ rpm^0.8 con piso de
convección natural, valores de ejemplo en `config/ventilador.json`); un aviso en el
visor dice de dónde sale el campo y si está degradado. Con la demo, el 3D usa el modelo con la receta planeada. Contrato
(`ver` → `campo`) en `docs/02_arquitectura.md`.

Prueba de punta a punta con la planta virtual (arranca y cierra `npm run planta` sola; necesita los puertos de
`config/puertos.json` libres, `npm run planta:instalar`, `npm run build` y `npm run serve` en otra terminal):

```bash
npm run test:e2e:planta    # conecta la app al gateway, abre el 3D de una base, inyecta ventilador_detenido y compara su campo y su T medida con otra base
```

Arquitectura, variables de entorno, puertos y cómo apuntar a servidores reales en `docs/10_conexiones.md`.

## Estructura

```
src/            motor (engine), hornos y pila (furnace), worker, modelo de riesgo (model), escena 3D WebGL2
                (scene3d), vistas (horno, tablero, planta, datos, lateral), gráficas, UI, excel y estilos
src/datos/      capa de fuentes de datos: interfaz, store, demo, repetición de CSV, gateway, mapeo de tags
gateway/        gateway on-prem de ejemplo (Node, solo lectura) con su propio package.json y pruebas
test/           pruebas en Node y Playwright (capturas en test/capturas)
notebooks/      notebook del equipo: PCA + BART por propiedad y t* de una carga
config/         ejemplo de mapeo de tags de sensores (ejemplo, configurable)
docs/           producto, arquitectura, física y modelo, diseño, planta en vivo, backlog, datos, capturas
```

Capturas de la versión actual en `docs/capturas/v4_*` (Horno 3D, Dashboard, En vivo → 3D y móvil); las `final_*` y `v3_*` son de versiones anteriores.

## Documentación

- `CLAUDE.md`: instrucciones para Claude Code (empieza aquí).
- `docs/00_PROMPT_NOCHE.md`: prompt para la sesión autónoma.
- `docs/01_producto.md` … `docs/08_datos.md`: especificaciones.
- `docs/09_navegacion.md`: navegación en 3 niveles, hash, atajos, modo en vivo → 3D y cómo agregar un proceso o una vista.
- `docs/11_ideas.md`: roadmap de ideas con sus referencias.
- `docs/BITACORA.md`: registro de cambios y decisiones.
