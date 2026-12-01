# [extractor] ARCHIVO GENERADO por tools/extraer_fisica.py desde
# [extractor] notebooks/modelo_termico_y_optimizacion_FINAL.ipynb (Paulina). NO SE EDITA A MANO:
# [extractor] test/fisica_congelada.mjs lo vigila. Cambios a la física: docs/CAMBIOS_FISICA.md.

from fisica.modelo_termico import *  # [extractor] enlace entre módulos


# ── [extractor] celda 6 · líneas 1-55 ──
# ══════════════════════════════════════════════════════════════════════════════
#  CELDA NUEVA · ponla justo después del panel de entradas (0.1)
#  Formato LaTeX para todas las figuras
# ══════════════════════════════════════════════════════════════════════════════
import matplotlib as mpl
import matplotlib.pyplot as plt


def estilo_latex(usetex=False, base=10):
    """Tipografía de LaTeX para todas las figuras del notebook.

    usetex=False (por omisión) usa el motor de fórmulas propio de matplotlib con la
    fuente Computer Modern, la misma de LaTeX. Se ve igual en lo que importa y NO
    necesita LaTeX instalado, así que corre en Colab y en cualquier máquina.

    usetex=True manda el texto a un LaTeX de verdad. Sale idéntico a tu documento,
    pero exige una instalación de LaTeX con dvipng; si no está, matplotlib truena.
    Úsalo solo si vas a insertar las figuras en un .tex y te importa el calce exacto.
    """
    mpl.rcParams.update({
        "text.usetex":        usetex,
        "font.family":        "serif",
        "font.serif":         ["Computer Modern Roman", "CMU Serif", "DejaVu Serif"],
        "mathtext.fontset":   "cm",
        "axes.titlesize":     base + 1,
        "axes.labelsize":     base,
        "xtick.labelsize":    base - 1,
        "ytick.labelsize":    base - 1,
        "legend.fontsize":    base - 1,
        "figure.titlesize":   base + 2,
        "axes.spines.top":    False,
        "axes.spines.right":  False,
        "axes.grid":          True,
        "grid.alpha":         0.25,
        "grid.linewidth":     0.5,
        "lines.linewidth":    1.6,
        "figure.dpi":         120,
        "savefig.dpi":        300,
        "savefig.bbox":       "tight",
        "pdf.fonttype":       42,
        "ps.fonttype":        42,
    })
    if usetex:
        mpl.rcParams["text.latex.preamble"] = r"\usepackage{amsmath}\usepackage[spanish]{babel}"


estilo_latex()          # cámbialo a estilo_latex(usetex=True) si tienes LaTeX instalado

# Etiquetas con fórmula, para reusar en las figuras.
EJE_T     = r"tiempo [$\mathrm{h}$]"
EJE_TEMP  = r"temperatura [$^\circ\mathrm{C}$]"
EJE_GAS   = r"temperatura del gas [$^\circ\mathrm{C}$]"
EJE_FRIO  = r"punto frío del rollo [$^\circ\mathrm{C}$]"
EJE_DT    = r"$\Delta T$ caliente $-$ frío [$^\circ\mathrm{C}$]"
EJE_DOSIS = r"dosis térmica [$\mathrm{h}_{\mathrm{eq}}$]"


# ── [extractor] celda 22 · líneas 1-144 ──
NEGRO = "#000000"

def rollos_extremos(rollos, resultados, t_cal_h, t_sat_h):
    """Velocidad máxima del punto frío en cada fase, y los dos rollos a señalar.

    Devuelve (k_rapido, k_lento, v_cal, v_enf).

    Un rollo bien acoplado al gas lo está en las dos direcciones, así que el que se calienta
    más rápido suele ser también el que se enfría más rápido: es el mismo h el que manda.
    Por eso se señalan **el más rápido y el más lento** en vez de "el que calienta" y "el que
    enfría", que serían el mismo rollo. Así las dos marcas acotan el rango de la pila.
    """
    v_cal, v_enf = [], []
    for s in resultados:
        t = s["hist"]["t"]; T = s["hist"]["frio"]
        dT = np.gradient(T, t)
        cal = t <= t_cal_h
        enf = t >= t_cal_h + t_sat_h
        v_cal.append(float(np.max(dT[cal])) if cal.any() else 0.0)
        v_enf.append(float(-np.min(dT[enf])) if enf.any() else 0.0)
    return int(np.argmax(v_cal)), int(np.argmin(v_cal)), v_cal, v_enf


def figura_pila(rollos, resultados, instantes, t_h, Tg_C, cmap="inferno",
                figsize=None, archivo=None, modo="propia", marcar=(), escala_real=True):
    """Campo de temperatura de la sección de la pila, un panel por instante.

    modo = "propia"   cada panel con su escala. Se ve el gradiente DENTRO de cada rollo,
                      pero no se pueden comparar dos instantes entre sí.
    modo = "comun"    una sola escala para todos. Se ve el calentamiento global, pero del
                      panel de 20 h en adelante todo queda rojo y el gradiente desaparece.
    modo = "deficit"  dibuja T_gas - T con un mapa divergente centrado en cero: rojo = el rollo
                      va por detrás del gas, azul = por delante, blanco = alcanzado.

    marcar  índices de los rollos en los que se señalan el punto caliente (▲) y el frío (▼).
            Las dos posiciones se recalculan en cada instante, porque se mueven: durante el
            calentamiento el punto caliente está en la superficie, y durante el enfriamiento
            pasa al núcleo.
    """
    n = len(rollos)
    z0 = []; z = E_BASE
    for r in rollos:
        z0.append(z); z += r.ancho + E_PLACA
    z_tope = z - E_PLACA

    def campo(s, ti):
        c = s["cortes"][ti]
        return (np.interp(ti, t_h, Tg_C) - c) if modo == "deficit" else c

    uno_solo = modo in ("comun", "deficit")          # una sola barra para toda la figura
    if uno_solo:
        todos = [campo(s, ti) for s in resultados for ti in instantes]
        vmin_g, vmax_g = min(c.min() for c in todos), max(c.max() for c in todos)
        if modo == "deficit":                        # cero = "ya alcanzó al gas": escala simétrica
            vmax_g = float(np.ceil(max(abs(vmin_g), abs(vmax_g)) / 50) * 50)
            vmin_g = -vmax_g

    # A escala real el ancho del panel NO se elige: lo fija la geometría. Un metro en r
    # tiene que medir lo mismo que un metro en z, o el gradiente radial se ve más suave
    # de lo que es (la versión estirada lo aplanaba 3x).
    rango_r = max(r.r2 for r in rollos) + 0.05 - (D_INT/2 - 0.05)
    if escala_real:
        alto = 9.0
        pulg_por_m = 0.80 * alto / (z_tope + 0.05)
        ancho_panel = rango_r * pulg_por_m + (0.30 if uno_solo else 0.75)
    else:
        alto = 5.0
        ancho_panel = 1.55 if uno_solo else 1.95
    figsize = figsize or (ancho_panel*len(instantes) + 1.6, alto)
    fig, axes = plt.subplots(1, len(instantes), figsize=figsize, sharey=True,
                             layout=("constrained" if uno_solo else None))
    axes = np.atleast_1d(axes)
    mapa = "RdBu_r" if modo == "deficit" else cmap

    for ax, ti in zip(axes, instantes):
        campos = [campo(s, ti) for s in resultados]
        if uno_solo:
            vmin, vmax = vmin_g, vmax_g
        else:
            vmin, vmax = min(c.min() for c in campos), max(c.max() for c in campos)
            if vmax - vmin < 2:                      # evita una barra degenerada
                vmin, vmax = vmin - 1, vmax + 1

        for s, zb in zip(resultados, z0):
            malla = ax.pcolormesh(s["r"], zb + s["z"], campo(s, ti).T,
                                  cmap=mapa, vmin=vmin, vmax=vmax,
                                  shading="gouraud", rasterized=True)

        # placas convectoras y difusor, en negro
        ancho_placa = max(r.r2 for r in rollos) - D_INT/2 + 0.05
        ax.add_patch(Rectangle((D_INT/2 - 0.025, 0.0), ancho_placa, E_BASE,
                               fc=NEGRO, ec="none", zorder=3))
        for zb in z0[1:]:
            ax.add_patch(Rectangle((D_INT/2 - 0.025, zb - E_PLACA), ancho_placa, E_PLACA,
                                   fc=NEGRO, ec="none", zorder=3))

        # puntos caliente y frío de los rollos señalados
        for k in marcar:
            s = resultados[k]; T = s["cortes"][ti]
            i_cal = np.unravel_index(np.argmax(T), T.shape)
            i_fri = np.unravel_index(np.argmin(T), T.shape)
            for idx, marca in ((i_cal, "^"), (i_fri, "v")):
                # el punto se separa un poco del borde para que la marca no quede a medias
                # sobre la placa; la posición real es la del nodo extremo
                rr = float(np.clip(s["r"][idx[0]], s["r"][0] + 0.015, s["r"][-1] - 0.015))
                zz = float(np.clip(s["z"][idx[1]], 0.055, rollos[k].ancho - 0.055))
                ax.plot(rr, z0[k] + zz, marca, ms=5.0, mfc="white", mec="black",
                        mew=1.0, zorder=6)

        ax.set_xlim(D_INT/2 - 0.05, max(r.r2 for r in rollos) + 0.05)
        ax.set_ylim(0, z_tope + 0.05)
        if escala_real:
            ax.set_aspect("equal")
        ax.set_title(f"{ti:.0f} h\ngas {np.interp(ti, t_h, Tg_C):.0f} °C", fontsize=9)
        ax.set_xlabel("r [m]", fontsize=8)
        ax.tick_params(labelsize=7)
        if not uno_solo:                             # una barra vertical por panel
            cb = fig.colorbar(malla, ax=ax, orientation="vertical", fraction=0.10, pad=0.04)
            cb.ax.tick_params(labelsize=6)
            cb.set_label("T [°C]", fontsize=7)

    if uno_solo:                                     # una sola barra vertical a la derecha
        cb = fig.colorbar(malla, ax=axes.tolist(), orientation="vertical",
                          fraction=0.035, pad=0.02)
        cb.ax.tick_params(labelsize=7)
        cb.set_label("T$_{gas}$ − T [°C]" if modo == "deficit" else "T [°C]", fontsize=8)

    # etiquetas de los rollos, DENTRO del primer panel para que nunca choquen con el eje
    for k, (r, zb) in enumerate(zip(rollos, z0)):
        etq = r.id + (" ▲▼" if k in marcar else "")
        axes[0].text(D_INT/2 + 0.02, zb + r.ancho - 0.10, etq, fontsize=8, color="white",
                     ha="left", va="top", zorder=7,
                     path_effects=[pe.withStroke(linewidth=2.0, foreground="black")])
    axes[0].set_ylabel("z en la pila [m]", fontsize=9, labelpad=4)
    titulo = ("Rojo: por detrás del gas · azul: por delante · blanco: alcanzado"
              if modo == "deficit" else "Campo de temperatura de la pila")
    sub = " · ▲ punto caliente, ▼ punto frío" if marcar else ""
    fig.suptitle(titulo + " · placas en negro" + sub, fontsize=11)
    if not uno_solo:                 # con barra por panel, tight_layout basta
        fig.tight_layout(rect=[0.02, 0, 1, 0.93])
    # con barra única, el layout "constrained" ya le reservó su espacio: no tocar nada más
    if archivo:
        fig.savefig(archivo, dpi=200, bbox_inches="tight")
    return fig


# ── [extractor] celda 23 · líneas 1-30 ──
def figura_historias(rollos, resultados, t_h, Tg_C, archivo=None):
    """Izquierda: gas, punto caliente y punto frío de cada rollo.
       Derecha: diferencia punto caliente − punto frío, que es la restricción de calidad."""
    colores = plt.cm.inferno(np.linspace(0.15, 0.85, len(rollos)))
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.5, 4.0))

    ax1.plot(t_h, Tg_C, color="0.25", lw=2.0, label="gas", zorder=5)
    for r, s, c in zip(rollos, resultados, colores):
        ax1.plot(s["hist"]["t"], s["hist"]["frio"], color=c, lw=1.4,
                 label=f"{r.id} punto frío ({r.espesor*1e3:.1f} mm)")
        ax1.plot(s["hist"]["t"], s["hist"]["caliente"], color=c, lw=0.8, ls=":")
    ax1.set_xlabel("tiempo [h]"); ax1.set_ylabel("temperatura [°C]")
    ax1.set_title("Gas, punto frío (línea) y punto caliente (punteada)", loc="left", fontsize=10)
    ax1.legend(fontsize=7, frameon=False, loc="lower right")
    ax1.margins(x=0.02)

    for r, s, c in zip(rollos, resultados, colores):
        ax2.plot(s["hist"]["t"], s["hist"]["caliente"] - s["hist"]["frio"],
                 color=c, lw=1.4, label=r.id)
    ax2.set_xlabel("tiempo [h]"); ax2.set_ylabel("ΔT caliente − frío [°C]")
    ax2.set_title("El gradiente interno: la restricción de calidad", loc="left", fontsize=10)
    ax2.legend(fontsize=7, frameon=False)
    ax2.margins(x=0.02)

    for ax in (ax1, ax2):
        ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    if archivo:
        fig.savefig(archivo, dpi=200, bbox_inches="tight")
    return fig


# ── [extractor] celda 25 · líneas 1-73 ──
def figura_corte_diametral(rollos, resultados, instantes, t_h, Tg_C, cmap="inferno",
                           ancho_canal=0.11, archivo=None, anotar_h=True,
                           h_ref_lat=None, escala_real=True,  figsize=(9, 6)):
    """Corte diametral de la pila con el gas dibujado, escala común.

    El acero se refleja respecto de r = 0 (el modelo es axisimétrico), y las zonas de gas —el
    ojo del rollo, el canal anular exterior y los huecos entre placas— se pintan a la
    temperatura del gas en ese instante, con la MISMA escala que el acero.
    """
    z0 = []; z = E_BASE
    for r in rollos:
        z0.append(z); z += r.ancho + E_PLACA
    z_tope = z - E_PLACA
    r1 = D_INT / 2
    r_max = max(r.r2 for r in rollos)
    r_canal = r_max + ancho_canal

    # escala común: acero y gas juntos
    v = [s["cortes"][ti] for s in resultados for ti in instantes]
    vmin = min(float(c.min()) for c in v); vmax = max(float(c.max()) for c in v)
    vmin = min(vmin, float(min(np.interp(ti, t_h, Tg_C) for ti in instantes)))
    vmax = max(vmax, float(max(np.interp(ti, t_h, Tg_C) for ti in instantes)))

    if escala_real:
        alto = 9.0
        pulg_por_m = 0.80 * alto / (z_tope + 0.03)
        ancho_panel = 2*r_canal * pulg_por_m + 0.18
    else:
        alto, ancho_panel = 5.0, 2.05
    figsize = figsize or (ancho_panel*len(instantes) + 1.7, alto)
    fig, axes = plt.subplots(1, len(instantes), figsize=figsize, sharey=True,
                             layout="constrained")
    axes = np.atleast_1d(axes)

    for ax, ti in zip(axes, instantes):
        Tg = float(np.interp(ti, t_h, Tg_C))

        # 1) el gas, de pared a pared y de piso a techo: es el fondo de todo
        ax.pcolormesh(np.array([-r_canal, r_canal]), np.array([0.0, z_tope]),
                      np.array([[Tg]]), cmap=cmap, vmin=vmin, vmax=vmax, zorder=0)

        # 2) el acero, reflejado respecto de r = 0
        for r, s, zb in zip(rollos, resultados, z0):
            T = s["cortes"][ti]
            ax.pcolormesh(s["r"], zb + s["z"], T.T, cmap=cmap, vmin=vmin, vmax=vmax,
                          shading="gouraud", rasterized=True, zorder=2)
            ax.pcolormesh(-s["r"][::-1], zb + s["z"], T.T[:, ::-1], cmap=cmap,
                          vmin=vmin, vmax=vmax, shading="gouraud", rasterized=True, zorder=2)

        # 3) placas y difusor, de pared a pared
        ax.add_patch(Rectangle((-r_canal, 0.0), 2*r_canal, E_BASE, fc=NEGRO, ec="none", zorder=4))
        for zb in z0[1:]:
            ax.add_patch(Rectangle((-r_canal, zb - E_PLACA), 2*r_canal, E_PLACA,
                                   fc=NEGRO, ec="none", zorder=4))

        ax.set_xlim(-r_canal, r_canal); ax.set_ylim(0, z_tope + 0.03)
        if escala_real:
            ax.set_aspect("equal")
        ax.set_title(f"{ti:.0f} h\ngas {Tg:.0f} °C", fontsize=9)
        ax.set_xlabel("r [m]", fontsize=8); ax.tick_params(labelsize=7)


    # El diámetro exterior va en la etiqueta: los rollos NO son iguales, y sin el dato
    # la diferencia de ancho entre uno y otro parece un error de dibujo.

    axes[0].set_ylabel("z en la pila [m]", fontsize=9)
    sm = plt.cm.ScalarMappable(cmap=cmap, norm=plt.Normalize(vmin, vmax))
    cb = fig.colorbar(sm, ax=axes.tolist(), orientation="vertical", fraction=0.03, pad=0.02)
    cb.ax.tick_params(labelsize=7); cb.set_label("T [°C] · acero y gas", fontsize=8)
    fig.suptitle("Corte diametral: el gas con la misma escala que el acero", fontsize=11)
    if archivo:
        fig.savefig(archivo, dpi=200, bbox_inches="tight")
    return fig


# ── [extractor] celda 27 · líneas 1-3 ──
def instante_mas_cercano(d, t):
    """La clave guardada más próxima a t: INSTANTES va redondeado y T_CAL_H no."""
    return min(d, key=lambda k: abs(k - t))


# ── [extractor] celda 32 · líneas 1-162 ──
# ══════════════════════════════════════════════════════════════════════════════
#  REPORTE FINAL · todos los resultados de la carga en un solo lugar
# ══════════════════════════════════════════════════════════════════════════════
#  Corre esta celda al final. Usa lo que ya está en memoria: `pila`, `res`,
#  `t_h`, `Tg_C` y los tiempos del ciclo. No vuelve a simular nada.
# ──────────────────────────────────────────────────────────────────────────────

HITOS_C = (300, 400, 500, 600, 650)      # temperaturas de interés, °C
DOSIS_OBJ = None                          # pon un número para ver cuándo la alcanza


def _cruce(t, y, nivel):
    """Primer instante en que la serie y pasa de nivel, por interpolación."""
    y = np.asarray(y); t = np.asarray(t)
    i = np.argmax(y >= nivel)
    if not (y >= nivel).any():
        return None
    if i == 0:
        return float(t[0])
    y0, y1 = y[i-1], y[i]
    w = 0.0 if y1 == y0 else (nivel - y0) / (y1 - y0)
    return float(t[i-1] + w * (t[i] - t[i-1]))


def fases_de_la_curva(t_h, Tg_C, tol=1.0):
    """Deduce (t_calentamiento, t_fin_saturación) de la propia curva del gas.

    Así el reporte no depende de ninguna variable externa: lee lo que de verdad se
    simuló. El calentamiento acaba cuando el gas llega por primera vez a su máximo;
    la saturación, cuando lo abandona.
    """
    t_h = np.asarray(t_h); Tg = np.asarray(Tg_C)
    meseta = Tg >= Tg.max() - tol
    i = int(np.argmax(meseta))
    j = len(meseta) - 1 - int(np.argmax(meseta[::-1]))
    return float(t_h[i]), float(t_h[j])


def reporte(rollos, resultados, t_h, Tg_C, hitos=HITOS_C):
    n = len(rollos)
    t_cal, t_fin_sat = fases_de_la_curva(t_h, Tg_C)
    t_sat = t_fin_sat - t_cal
    raya = "─" * 92

    print("═" * 92)
    print(f"  REPORTE DE LA CARGA · {n} rollos")
    print("═" * 92)

    # ── 1. la receta ──────────────────────────────────────────────────────────
    print(f"\n▌ RECETA")
    print(raya)
    print(f"  calentamiento  0 → {t_cal:5.2f} h     saturación {t_cal:5.2f} → {t_fin_sat:5.2f} h"
          f"     enfriamiento {t_fin_sat:5.2f} → {t_h[-1]:5.2f} h")
    print(f"  temperatura de saturación: {np.max(Tg_C):.0f} °C"
          f"     ciclo total: {t_h[-1]:.2f} h")
    alto = altura_pila(rollos)
    print(f"  pila: {alto*1000:.0f} mm de {H_UTIL*1000:.0f} disponibles"
          f"  ·  masa {sum(r.peso for r in rollos)/1000:.1f} t"
          f"  ·  {'CABE' if alto <= H_UTIL else '*** NO CABE ***'}")

    # ── 2. la carga ───────────────────────────────────────────────────────────
    print(f"\n▌ LOS ROLLOS")
    print(raya)
    print(f"  {'pos':>3} {'id':>5} {'espesor':>8} {'ancho':>7} {'peso':>7} {'d_ext':>7}"
          f" {'pared':>7} {'vueltas':>8} {'τ':>6} {'reducc':>7}")
    print(f"  {'':3} {'':5} {'mm':>8} {'mm':>7} {'t':>7} {'m':>7} {'mm':>7} {'':>8} {'h':>6} {'%':>7}")
    for k, r in enumerate(rollos):
        red = f"{100*r.reduccion:6.1f}" if r.reduccion is not None else "     —"
        print(f"  {k+1:3d} {r.id:>5} {r.espesor*1e3:8.2f} {r.ancho*1e3:7.0f}"
              f" {r.peso/1000:7.1f} {r.d_ext:7.3f} {r.pared*1e3:7.0f}"
              f" {r.n_vueltas:8.0f} {r.tau_difusion_h():6.0f} {red}")

    # ── 3. los coeficientes de película ───────────────────────────────────────
    print(f"\n▌ CONVECCIÓN · W/(m²·K) a saturación, con h_ref = {H_REF_LAT:.0f}")
    print(raya)
    caras = h_de_la_pila(n)
    anular, placa = reparto_caudal(n)
    print(f"  {'pos':>3} {'id':>5} {'caudal anular':>14} {'h interior':>11} {'h exterior':>11}"
          f" {'h arriba':>10} {'h abajo':>9}")
    for k, r in enumerate(rollos):
        v = [float(h_canal(f, T_SAT + K0, hr)) for f, hr in caras[k]]
        print(f"  {k+1:3d} {r.id:>5} {100*anular[k]:13.1f}% {v[0]:11.1f} {v[1]:11.1f}"
              f" {v[2]:10.1f} {v[3]:9.1f}")

    # ── 4. cuándo llega cada rollo a cada temperatura ─────────────────────────
    print(f"\n▌ CUÁNDO LLEGA EL PUNTO FRÍO A CADA TEMPERATURA · horas desde el arranque")
    print(raya)
    print(f"  {'pos':>3} {'id':>5}" + "".join(f"{h:>9d} °C" for h in hitos)
          + f" {'máximo':>9} {'a las':>8}")
    for k, (r, s) in enumerate(zip(rollos, resultados)):
        th = np.asarray(s["hist"]["t"]); fr = np.asarray(s["hist"]["frio"])
        fila = f"  {k+1:3d} {r.id:>5}"
        for H in hitos:
            c = _cruce(th, fr, H)
            fila += f"{c:12.2f}" if c is not None else f"{'nunca':>12}"
        i = int(fr.argmax())
        fila += f" {fr[i]:8.1f}°{th[i]:8.2f}"
        print(fila)
    print(f"  {'':3} {'':5}" + "  (el gas llega a esas temperaturas en: "
          + ", ".join(f"{H}°C→{_cruce(t_h, Tg_C, H):.1f}h" for H in hitos
                      if _cruce(t_h, Tg_C, H) is not None) + ")")

    # ── 5. el punto caliente ──────────────────────────────────────────────────
    print(f"\n▌ PUNTO CALIENTE Y GRADIENTE INTERNO")
    print(raya)
    print(f"  {'pos':>3} {'id':>5} {'T cal. máx':>11} {'a las':>7}"
          f" {'ΔT calent.':>11} {'ΔT satur.':>10} {'ΔT enfr.':>9} {'pico ΔT':>9}")
    for k, (r, s) in enumerate(zip(rollos, resultados)):
        th = np.asarray(s["hist"]["t"])
        ca = np.asarray(s["hist"]["caliente"]); fr = np.asarray(s["hist"]["frio"])
        dT = ca - fr
        cal = th <= t_cal; sat = (th > t_cal) & (th <= t_fin_sat); enf = th > t_fin_sat
        i = int(ca.argmax()); j = int(dT.argmax())
        print(f"  {k+1:3d} {r.id:>5} {ca[i]:10.1f}° {th[i]:7.2f}"
              f" {dT[cal].max():11.1f} {dT[sat].max():10.1f}"
              f" {dT[enf].max() if enf.any() else float('nan'):9.1f} {th[j]:8.2f}h")

    # ── 6. la dosis ───────────────────────────────────────────────────────────
    print(f"\n▌ DOSIS DEL PUNTO FRÍO · h-eq a {T_REF_DOSIS-K0:.0f} °C,"
          f" Q = {Q_ARRHENIUS/1000:.0f} kJ/mol")
    print(raya)
    tiene_split = "dosis_frio" in resultados[0]
    cab = f"  {'pos':>3} {'id':>5} {'dosis':>8} {'r':>7} {'z':>7} {'z/ancho':>8}"
    if tiene_split:
        cab += f" {'calent.':>9} {'satur.':>9} {'enfriam.':>9} {'% enfr.':>8}"
    print(cab)
    for k, (r, s) in enumerate(zip(rollos, resultados)):
        rf, zf = s["punto_frio"]
        fila = (f"  {k+1:3d} {r.id:>5} {s['dosis']:8.3f} {rf:7.3f} {zf:7.3f}"
                f" {zf/r.ancho:8.2f}")
        if tiene_split:
            d = s["dosis_frio"]
            ka = min(d, key=lambda k: abs(k - t_cal))
            kb = min(d, key=lambda k: abs(k - t_fin_sat))
            a, b, c = d[ka], d[kb], d[max(d)]
            if abs(ka - t_cal) < 1.5 and abs(kb - t_fin_sat) < 1.5:
                fila += f" {a:9.3f} {b-a:9.3f} {c-b:9.3f} {100*(c-b)/c:7.1f}%"
        print(fila)

    d = [s["dosis"] for s in resultados]
    k_min, k_max = int(np.argmin(d)), int(np.argmax(d))
    print(f"\n  manda {rollos[k_min].id} (posición {k_min+1}), con la dosis más baja: {d[k_min]:.3f}")
    print(f"  la más alta es {rollos[k_max].id} con {d[k_max]:.3f}"
          f"  →  razón dentro de la carga: {d[k_max]/d[k_min]:.2f}×")

    # ── 7. resumen de la carga ────────────────────────────────────────────────
    print(f"\n▌ RESUMEN")
    print(raya)
    sp = max(s["spread_max"] for s in resultados)
    print(f"  ciclo {t_h[-1]:.2f} h  ·  dosis mínima {min(d):.3f} h-eq"
          f"  ·  ΔT máximo de la carga {sp:.0f} °C")
    print(f"  punto frío más caliente alcanzado: "
          f"{max(s['T_frio_max'] for s in resultados):.1f} °C"
          f"  ·  más frío: {min(s['T_frio_max'] for s in resultados):.1f} °C")
    if DOSIS_OBJ is not None:
        print(f"\n  tiempo hasta dosis objetivo {DOSIS_OBJ}:")
        for k, (r, s) in enumerate(zip(rollos, resultados)):
            if "dosis_frio" in s:
                ks = sorted(s["dosis_frio"]); vs = [s["dosis_frio"][x] for x in ks]
                c = _cruce(ks, vs, DOSIS_OBJ)
                print(f"    {r.id}: " + (f"{c:.2f} h" if c else "no la alcanza"))
    print("═" * 92)


# ── [extractor] celda 41 · líneas 1-37 ──
# ══════════════════════════════════════════════════════════════════════════════
#  10.4  La figura: la cota teórica contra la receta programable
# ══════════════════════════════════════════════════════════════════════════════

def figura_recetas(t_lib, Tg_lib, res_lib, t_rec, Tg_rec, res_rec, rollos,
                   t_off_lib, t_off_rec, archivo=None, figsize=(12, 5)):
    """Izquierda: las dos curvas de gas. Derecha: lo que les pasa a los rollos."""
    fig, (a1, a2) = plt.subplots(1, 2, figsize=figsize)
    col = plt.cm.plasma(np.linspace(0.15, 0.85, len(rollos)))

    a1.plot(t_lib, Tg_lib, lw=2.6, color="0.25", label="cota teórica (gas)")
    a1.plot(t_rec, Tg_rec, lw=2.0, color="#c0392b", ls="--",
            label="receta por tramos (gas)")
    a1.axvline(t_off_lib, color="0.25", lw=0.8, ls=":")
    a1.axvline(t_off_rec, color="#c0392b", lw=0.8, ls=":")
    a1.axhline(T_SAT_MAX, color="0.6", lw=0.8, ls="-.")
    a1.text(0.4, T_SAT_MAX+6, f"tope metalúrgico {T_SAT_MAX:.0f} °C",
            fontsize=7.5, color="0.4")
    a1.set_xlabel("tiempo [h]"); a1.set_ylabel("temperatura del gas [°C]")
    a1.set_title("La cota y su traducción programable", fontsize=10)
    a1.legend(fontsize=8, frameon=False, loc="lower right")

    for k, (r, sl, sr) in enumerate(zip(rollos, res_lib, res_rec)):
        a2.plot(sl["hist"]["t"], sl["hist"]["frio"], lw=1.6, color=col[k],
                label=f"{r.id} con la cota")
        a2.plot(sr["hist"]["t"], sr["hist"]["frio"], lw=1.2, color=col[k], ls="--")
    a2.plot(t_lib, Tg_lib, lw=1.0, color="0.6", alpha=0.7)
    a2.set_xlabel("tiempo [h]"); a2.set_ylabel("punto frío del rollo [°C]")
    a2.set_title("continua: cota · discontinua: receta", fontsize=10)
    a2.legend(fontsize=7.5, frameon=False, loc="lower right")

    for a in (a1, a2):
        a.spines[["top", "right"]].set_visible(False); a.tick_params(labelsize=8)
    fig.tight_layout()
    if archivo:
        fig.savefig(archivo, dpi=200, bbox_inches="tight")
    return fig
