# [extractor] ARCHIVO GENERADO por tools/extraer_fisica.py desde
# [extractor] notebooks/modelo_termico_y_optimizacion_FINAL.ipynb (Paulina). NO SE EDITA A MANO:
# [extractor] test/fisica_congelada.mjs lo vigila. Cambios a la física: docs/CAMBIOS_FISICA.md.

from fisica.modelo_termico import *  # [extractor] enlace entre módulos


# ── [extractor] celda 35 · líneas 1-272 ──
# ══════════════════════════════════════════════════════════════════════════════
#  10. OPTIMIZACIÓN
# ══════════════════════════════════════════════════════════════════════════════
# Estos cuatro los fija el PANEL DE ENTRADAS; aquí solo hay respaldo por si
# corres esta celda suelta.
POTENCIA_W   = globals().get('POTENCIA_W', 369e3)
T_SAT_MAX    = globals().get('T_SAT_MAX', 715.0)
DELTA_MAX    = globals().get('DELTA_MAX', 130.0)
TAU_ENF      = globals().get('TAU_ENF', 4.0)


def _malla(rollo, Nr, Nz):
    """Mallas, volúmenes y áreas de un rollo. Lo mismo que hace simular_rollo."""
    r = np.linspace(rollo.r1, rollo.r2, Nr)
    z = np.linspace(0.0, rollo.ancho, Nz)
    dr, dz = r[1]-r[0], z[1]-z[0]
    wr = np.full(Nr, dr); wr[0] = wr[-1] = dr/2
    wz = np.full(Nz, dz); wz[0] = wz[-1] = dz/2
    V = (2*np.pi*r[:, None]*wr[:, None]) * wz[None, :]
    A_rp = 2*np.pi*np.minimum(r+dr/2, rollo.r2)[:, None] * wz[None, :]
    A_rm = 2*np.pi*np.maximum(r-dr/2, rollo.r1)[:, None] * wz[None, :]
    A_z  = 2*np.pi*r[:, None]*wr[:, None] * np.ones((1, Nz))
    return dict(r=r, z=z, dr=dr, dz=dz, V=V, A_rp=A_rp, A_rm=A_rm, A_z=A_z)


def curva_libre(rollos, t_apagado_h, Nr=16, Nz=12, h_ref_lat=None,
                potencia_W=POTENCIA_W, T_max=T_SAT_MAX, delta_max=DELTA_MAX,
                seguridad=0.8, t_enf_h=8.0, dt_salida_h=0.05, t_tope_h=80.0):
    """La curva de gas TEÓRICA: la más rápida que las restricciones permiten.

    No se busca, se calcula. En cada instante el gas sube tanto como lo dejen:

      · la POTENCIA del horno.  Σ h·A·(Tg − Ts) = P  se despeja en Tg, exacto.
      · el TOPE metalúrgico T_max.
      · el GRADIENTE interno: si algún rollo pasa de delta_max, el gas no sube más.

    Es la frontera de lo posible, no una receta programable: ninguna consola de horno
    acepta una curva punto a punto. Sirve como COTA contra la cual medir la receta real.

    Se le da el instante de apagado y devuelve el ciclo completo, enfriamiento incluido.
    `buscar_apagado` encuentra el más temprano que entrega la dosis pedida.
    """
    n = len(rollos)
    caras = h_de_la_pila(n, h_ref_lat)
    M = [_malla(r, Nr, Nz) for r in rollos]
    T = [np.full((Nr, Nz), T_AMB) for _ in rollos]
    D = [np.zeros((Nr, Nz)) for _ in rollos]

    t = 0.0                                   # segundos
    Tg = T_AMB
    salida = [0.0]; curva = [T_AMB]
    hist = [{"t": [0.0], "frio": [T_AMB], "caliente": [T_AMB], "dosis": [0.0]}
            for _ in rollos]
    t_apagado = None
    t_off_s = t_apagado_h * 3600.0
    prox = dt_salida_h

    while t < t_tope_h * 3600.0:
        TgK = Tg + K0
        hs = [[float(h_canal(f, TgK, hr)) for f, hr in caras[k]] for k in range(n)]

        if t_apagado is None:
            # ── el gas más caliente que la POTENCIA permite ──────────────────────
            num = potencia_W; den = 0.0
            for k in range(n):
                hi, he, hsu, hin = hs[k]; m = M[k]
                for h, A, Ts in ((hi, m["A_rm"][0, :],  T[k][0, :]),
                                 (he, m["A_rp"][-1, :], T[k][-1, :]),
                                 (hsu, m["A_z"][:, -1], T[k][:, -1]),
                                 (hin, m["A_z"][:, 0],  T[k][:, 0])):
                    num += float(np.sum(h*A*Ts)); den += float(np.sum(h*A))
            Tg_pot = num / max(den, 1e-9)
            Tg_obj = min(Tg_pot, T_max)
            # ── el GRADIENTE interno frena la subida ────────────────────────────
            if max(float(T[k].max() - T[k].min()) for k in range(n)) > delta_max:
                Tg_obj = min(Tg_obj, Tg)
            Tg = max(T_AMB, Tg_obj)
        else:
            Tg = T_AMB + (curva[np.searchsorted(salida, t_apagado/3600.0) - 1] - T_AMB) \
                 * math.exp(-(t/3600.0 - t_apagado/3600.0) / TAU_ENF)

        # ── avanzar todos los rollos con el mismo paso ─────────────────────────
        dts = []
        campos = []
        for k in range(n):
            m = M[k]; hi, he, hsu, hin = hs[k]
            lam_rad = lambda_r(T[k], rollos[k].espesor, T_gas_K=Tg+K0)
            lam_ax = lam_acero(T[k]); rc = RHO*cp_acero(T[k])
            G_r = 0.5*(lam_rad[:-1,:]+lam_rad[1:,:]) * m["A_rp"][:-1,:] / m["dr"]
            G_z = 0.5*(lam_ax[:,:-1]+lam_ax[:,1:])   * m["A_z"][:,:-1]  / m["dz"]
            fl = np.zeros_like(T[k])
            fl[:-1,:] += G_r*(T[k][1:,:]-T[k][:-1,:]); fl[1:,:] += G_r*(T[k][:-1,:]-T[k][1:,:])
            fl[:,:-1] += G_z*(T[k][:,1:]-T[k][:,:-1]); fl[:,1:] += G_z*(T[k][:,:-1]-T[k][:,1:])
            cv = np.zeros_like(T[k])
            cv[0,:]  += hi *m["A_rm"][0,:] *(Tg-T[k][0,:])
            cv[-1,:] += he *m["A_rp"][-1,:]*(Tg-T[k][-1,:])
            cv[:,0]  += hin*m["A_z"][:,0]  *(Tg-T[k][:,0])
            cv[:,-1] += hsu*m["A_z"][:,-1] *(Tg-T[k][:,-1])
            su = np.zeros_like(T[k])
            su[:-1,:] += G_r; su[1:,:] += G_r; su[:,:-1] += G_z; su[:,1:] += G_z
            su[0,:]  += hi *m["A_rm"][0,:];  su[-1,:] += he *m["A_rp"][-1,:]
            su[:,0]  += hin*m["A_z"][:,0];   su[:,-1] += hsu*m["A_z"][:,-1]
            dts.append(seguridad*float(np.min(rc*m["V"]/np.maximum(su,1e-12))))
            campos.append((fl, cv, rc))
        dt = min(dts)

        for k in range(n):
            fl, cv, rc = campos[k]
            T[k] = T[k] + dt*(fl+cv)/(rc*M[k]["V"])
            D[k] += dt*np.exp(-(Q_ARRHENIUS/R_GAS) *
                              (1.0/np.maximum(T[k]+K0,1.0) - 1.0/T_REF_DOSIS)) / 3600.0
        t += dt

        if t/3600.0 >= prox:
            salida.append(t/3600.0); curva.append(Tg); prox += dt_salida_h
            for k in range(n):
                hist[k]["t"].append(t/3600.0)
                hist[k]["frio"].append(float(T[k].min()))
                hist[k]["caliente"].append(float(T[k].max()))
                hist[k]["dosis"].append(float(D[k].min()))

        if t_apagado is None and t >= t_off_s:
            t_apagado = t
        if t_apagado is not None and t > t_apagado + t_enf_h*3600.0:
            break

    res = []
    for k in range(n):
        for key in hist[k]: hist[k][key] = np.array(hist[k][key])
        i = np.unravel_index(np.argmin(D[k]), D[k].shape)
        res.append(dict(r=M[k]["r"], z=M[k]["z"], T=T[k], D=D[k], hist=hist[k],
                        dosis=float(D[k][i]),
                        punto_frio=(float(M[k]["r"][i[0]]), float(M[k]["z"][i[1]])),
                        T_frio_max=float(hist[k]["frio"].max()),
                        spread_max=float(np.max(hist[k]["caliente"]-hist[k]["frio"]))))
    return np.array(salida), np.array(curva), res, (t_apagado or t)/3600.0


def buscar_apagado(rollos, dosis_objetivo, lo=4.0, hi=60.0, tol=0.05, **kw):
    """El apagado más temprano cuya dosis FINAL alcanza el objetivo en todos los rollos.

    Hace falta buscar porque el enfriamiento añade entre un tercio y la mitad de la dosis:
    si se apagara en el instante en que la dosis corriente llega al objetivo, la carga
    quedaría sobre-tratada. Bisección: cada corrida tarda ~1 s.
    """
    def final(t_off):
        _, _, r, _ = curva_libre(rollos, t_off, **kw)
        return min(s["dosis"] for s in r)
    if final(hi) < dosis_objetivo:
        raise ValueError("ni apagando en el tope se alcanza la dosis objetivo")
    while hi - lo > tol:
        mid = 0.5*(lo+hi)
        if final(mid) >= dosis_objetivo: hi = mid
        else: lo = mid
    return hi


def curva_con_tope(rollos, rec, t_apagado_h, Nr=16, Nz=12, h_ref_lat=None,
                   potencia_W=POTENCIA_W, T_max=T_SAT_MAX, delta_max=DELTA_MAX,
                   seguridad=0.8, t_enf_h=8.0, dt_salida_h=0.05, t_tope_h=80.0):
    """La receta EJECUTADA en un horno de potencia finita.

    `evaluar_receta` supone que el gas sigue la receta al pie de la letra, cueste la
    potencia que cueste. No es cierto: la receta de dos tramos pide hasta 479 kW contra
    los 369 del panel, durante unas 4 h del arranque.

    El motivo es al revés de lo que parece. La receta no se pasa por ir más caliente que
    la cota, sino por ir más FRÍA antes: el tope de rampa la deja ~100 °C por debajo de la
    cota las primeras dos horas, el acero se queda atrás, y cuando la receta lo alcanza la
    brecha gas-acero es más ancha de lo que la cota tuvo nunca. Más brecha, más kilowatts.

    Aquí el gas sigue la receta mientras la potencia alcance, y cuando no alcanza sube lo
    que la potencia deje: Tg = mín(receta, Tg_potencia, T_max). Es lo que hace un horno real
    a fuego pleno, y convierte la receta en una envolvente superior en vez de una promesa.
    """
    n = len(rollos)
    caras = h_de_la_pila(n, h_ref_lat)
    M = [_malla(r, Nr, Nz) for r in rollos]
    T = [np.full((Nr, Nz), T_AMB) for _ in rollos]
    D = [np.zeros((Nr, Nz)) for _ in rollos]
    t = 0.0; Tg = T_AMB
    salida = [0.0]; curva = [T_AMB]; prox = dt_salida_h
    hist = [{"t": [0.0], "frio": [T_AMB], "caliente": [T_AMB], "dosis": [0.0]}
            for _ in rollos]
    t_ap = None; t_off_s = t_apagado_h * 3600.0; horas_al_tope = 0.0

    while t < t_tope_h * 3600.0:
        TgK = Tg + K0
        hs = [[float(h_canal(f, TgK, hr)) for f, hr in caras[k]] for k in range(n)]
        if t_ap is None:
            num = potencia_W; den = 0.0
            for k in range(n):
                hi, he, hsu, hin = hs[k]; m = M[k]
                for h, A, Ts in ((hi, m["A_rm"][0, :],  T[k][0, :]),
                                 (he, m["A_rp"][-1, :], T[k][-1, :]),
                                 (hsu, m["A_z"][:, -1], T[k][:, -1]),
                                 (hin, m["A_z"][:, 0],  T[k][:, 0])):
                    num += float(np.sum(h*A*Ts)); den += float(np.sum(h*A))
            Tg_pot = num / max(den, 1e-9)
            Tg_rec = float(rec.evaluar(t/3600.0))
            Tg_obj = min(Tg_rec, Tg_pot, T_max)
            if max(float(T[k].max() - T[k].min()) for k in range(n)) > delta_max:
                Tg_obj = min(Tg_obj, Tg)
            Tg = max(T_AMB, Tg_obj)
        else:
            Tg = T_AMB + (curva[np.searchsorted(salida, t_ap/3600.0) - 1] - T_AMB) \
                 * math.exp(-(t/3600.0 - t_ap/3600.0) / TAU_ENF)

        dts = []; campos = []
        for k in range(n):
            m = M[k]; hi, he, hsu, hin = hs[k]
            lam_rad = lambda_r(T[k], rollos[k].espesor, T_gas_K=Tg+K0)
            lam_ax = lam_acero(T[k]); rc = RHO*cp_acero(T[k])
            G_r = 0.5*(lam_rad[:-1,:]+lam_rad[1:,:]) * m["A_rp"][:-1,:] / m["dr"]
            G_z = 0.5*(lam_ax[:,:-1]+lam_ax[:,1:])   * m["A_z"][:,:-1]  / m["dz"]
            fl = np.zeros_like(T[k])
            fl[:-1,:] += G_r*(T[k][1:,:]-T[k][:-1,:]); fl[1:,:] += G_r*(T[k][:-1,:]-T[k][1:,:])
            fl[:,:-1] += G_z*(T[k][:,1:]-T[k][:,:-1]); fl[:,1:] += G_z*(T[k][:,:-1]-T[k][:,1:])
            cv = np.zeros_like(T[k])
            cv[0,:]  += hi *m["A_rm"][0,:] *(Tg-T[k][0,:])
            cv[-1,:] += he *m["A_rp"][-1,:]*(Tg-T[k][-1,:])
            cv[:,0]  += hin*m["A_z"][:,0]  *(Tg-T[k][:,0])
            cv[:,-1] += hsu*m["A_z"][:,-1] *(Tg-T[k][:,-1])
            su = np.zeros_like(T[k])
            su[:-1,:] += G_r; su[1:,:] += G_r; su[:,:-1] += G_z; su[:,1:] += G_z
            su[0,:]  += hi *m["A_rm"][0,:];  su[-1,:] += he *m["A_rp"][-1,:]
            su[:,0]  += hin*m["A_z"][:,0];   su[:,-1] += hsu*m["A_z"][:,-1]
            dts.append(seguridad*float(np.min(rc*m["V"]/np.maximum(su,1e-12))))
            campos.append((fl, cv, rc))
        dt = min(dts)
        if t_ap is None and float(rec.evaluar(t/3600.0)) > Tg + 0.5:
            horas_al_tope += dt/3600.0
        for k in range(n):
            fl, cv, rc = campos[k]
            T[k] = T[k] + dt*(fl+cv)/(rc*M[k]["V"])
            D[k] += dt*np.exp(-(Q_ARRHENIUS/R_GAS) *
                              (1.0/np.maximum(T[k]+K0,1.0) - 1.0/T_REF_DOSIS)) / 3600.0
        t += dt
        if t/3600.0 >= prox:
            salida.append(t/3600.0); curva.append(Tg); prox += dt_salida_h
            for k in range(n):
                hist[k]["t"].append(t/3600.0)
                hist[k]["frio"].append(float(T[k].min()))
                hist[k]["caliente"].append(float(T[k].max()))
                hist[k]["dosis"].append(float(D[k].min()))
        if t_ap is None and t >= t_off_s: t_ap = t
        if t_ap is not None and t > t_ap + t_enf_h*3600.0: break

    res = []
    for k in range(n):
        for key in hist[k]: hist[k][key] = np.array(hist[k][key])
        i = np.unravel_index(np.argmin(D[k]), D[k].shape)
        res.append(dict(r=M[k]["r"], z=M[k]["z"], T=T[k], D=D[k], hist=hist[k],
                        dosis=float(D[k][i]),
                        punto_frio=(float(M[k]["r"][i[0]]), float(M[k]["z"][i[1]])),
                        T_frio_max=float(hist[k]["frio"].max()),
                        spread_max=float(np.max(hist[k]["caliente"]-hist[k]["frio"]))))
    return np.array(salida), np.array(curva), res, (t_ap or t)/3600.0, horas_al_tope


def apagado_con_tope(rollos, rec, dosis_objetivo, lo=4.0, hi=60.0, tol=0.05, **kw):
    """El apagado más temprano que entrega la dosis, con la receta limitada por potencia."""
    def final(t_off):
        _, _, r, _, _ = curva_con_tope(rollos, rec, t_off, **kw)
        return min(s["dosis"] for s in r)
    if final(hi) < dosis_objetivo:
        raise ValueError("ni apagando en el tope se alcanza la dosis objetivo")
    while hi - lo > tol:
        mid = 0.5*(lo+hi)
        if final(mid) >= dosis_objetivo: hi = mid
        else: lo = mid
    return hi


# ── [extractor] celda 37 · líneas 1-126 ──
# ══════════════════════════════════════════════════════════════════════════════
#  10.2  La receta por tramos: traducir la cota a algo programable
# ══════════════════════════════════════════════════════════════════════════════
#  La curva teórica es punto a punto y ninguna consola de horno la acepta. Lo que sí
#  se programa son rampas a tasa constante y mesetas. Aquí el recocido simulado busca
#  los cuatro números de una receta de dos rampas que más se pegue a la cota.
#
#  El SA trabaja sobre la DISTANCIA a la curva teórica, no sobre simulaciones: cada
#  evaluación es aritmética y tarda microsegundos. Por eso puede dar miles de pasos.
# ──────────────────────────────────────────────────────────────────────────────

class Receta:
    """Dos rampas y una meseta. Lo que un operador puede teclear."""

    def __init__(self, rampa_1, T_quiebre, rampa_2, T_sat):
        self.rampa_1, self.T_quiebre = float(rampa_1), float(T_quiebre)
        self.rampa_2, self.T_sat = float(rampa_2), float(T_sat)

    @property
    def t_quiebre(self):
        return (self.T_quiebre - T_AMB) / self.rampa_1

    @property
    def t_calentamiento(self):
        return self.t_quiebre + (self.T_sat - self.T_quiebre) / self.rampa_2

    def valida(self, rampa_max=90.0):
        return (2.0 <= self.rampa_1 <= rampa_max and 2.0 <= self.rampa_2 <= rampa_max
                and T_AMB + 50 <= self.T_quiebre <= self.T_sat - 20
                and 600.0 <= self.T_sat <= T_SAT_MAX)

    def evaluar(self, t):
        """Temperatura del gas en los instantes t, durante calentamiento y meseta."""
        t = np.asarray(t, float)
        return np.where(t < self.t_quiebre,
                        T_AMB + self.rampa_1 * t,
                        np.minimum(self.T_quiebre + self.rampa_2*(t - self.t_quiebre),
                                   self.T_sat))

    def curva(self, t_apagado_h, t_enf_h=8.0, dt_h=0.02):
        """La curva completa, con el enfriamiento pegado al final."""
        t1 = np.arange(0.0, t_apagado_h, dt_h)
        T1 = self.evaluar(t1)
        t2 = np.arange(t_apagado_h, t_apagado_h + t_enf_h + dt_h, dt_h)
        T2 = T_AMB + (T1[-1] - T_AMB) * np.exp(-(t2 - t_apagado_h) / TAU_ENF)
        return np.concatenate([t1, t2]), np.concatenate([T1, T2])

    def __repr__(self):
        return (f"rampa {self.rampa_1:.0f} °C/h hasta {self.T_quiebre:.0f} °C "
                f"({self.t_quiebre:.1f} h), luego {self.rampa_2:.0f} °C/h hasta "
                f"{self.T_sat:.0f} °C ({self.t_calentamiento:.1f} h), y mantener")


def _distancia(rec, t_obj, Tg_obj):
    """Error cuadrático medio contra la curva teórica, en °C."""
    return float(np.sqrt(np.mean((rec.evaluar(t_obj) - Tg_obj) ** 2)))


def ajustar_receta(t_obj, Tg_obj, pasos=4000, semilla=0, enfriamiento=0.9985):
    """Recocido simulado sobre los cuatro parámetros de la receta.

    Metropolis con enfriamiento geométrico y paso que se encoge con la temperatura.
    T0 se calibra sobre movimientos VIABLES que empeoran: si se incluyeran los
    inviables, T0 se dispara y el buscador acepta casi todo sin converger.
    """
    rng = np.random.default_rng(semilla)

    def vecina(rec, paso):
        cual = rng.integers(4)
        v = [rec.rampa_1, rec.T_quiebre, rec.rampa_2, rec.T_sat]
        v[cual] += rng.normal(0, (5.0, 40.0, 4.0, 15.0)[cual] * paso)
        nueva = Receta(*v)
        return nueva if nueva.valida() else None

    actual = Receta(40.0, 450.0, 25.0, min(float(np.max(Tg_obj)), T_SAT_MAX))
    if not actual.valida():
        actual = Receta(40.0, 400.0, 25.0, 685.0)
    e_act = _distancia(actual, t_obj, Tg_obj)

    subidas = []
    for _ in range(40):
        v = vecina(actual, 1.0)
        if v is not None:
            d = _distancia(v, t_obj, Tg_obj) - e_act
            if d > 0: subidas.append(d)
    T0 = max(float(np.mean(subidas))/-math.log(0.6), 1e-6) if subidas else 1.0

    mejor, e_mejor = actual, e_act
    traza = []
    for i in range(pasos):
        temp = T0 * enfriamiento**i
        v = vecina(actual, max(0.05, temp/T0))
        if v is None:
            continue
        e = _distancia(v, t_obj, Tg_obj)
        if e <= e_act or rng.random() < math.exp(-(e - e_act)/max(temp, 1e-12)):
            actual, e_act = v, e
            if e < e_mejor:
                mejor, e_mejor = v, e
        traza.append(e_mejor)
    return mejor, e_mejor, np.array(traza)


def evaluar_receta(rollos, rec, dosis_objetivo, Nr=16, Nz=12, h_ref_lat=None,
                   t_enf_h=8.0, lo=4.0, hi=60.0, tol=0.05):
    """Simula la receta y busca su apagado más temprano que entregue la dosis.

    Mismo criterio que `buscar_apagado`, pero con la curva por tramos en vez de la
    teórica. Así las dos son comparables: mismo objetivo, misma forma de medir.
    """
    caras = h_de_la_pila(len(rollos), h_ref_lat)

    def corre(t_off):
        t_h, Tg = rec.curva(t_off, t_enf_h=t_enf_h)
        rs = [simular_rollo(r, t_h, Tg, caras[k], Nr=Nr, Nz=Nz)
              for k, r in enumerate(rollos)]
        return min(s["dosis"] for s in rs), rs, t_h, Tg

    if corre(hi)[0] < dosis_objetivo:
        raise ValueError("la receta no alcanza la dosis ni apagando en el tope")
    while hi - lo > tol:
        mid = 0.5*(lo+hi)
        if corre(mid)[0] >= dosis_objetivo: hi = mid
        else: lo = mid
    d, rs, t_h, Tg = corre(hi)
    return hi, t_h, Tg, rs


# ── [extractor] celda 39 · líneas 1-41 ──
# ══════════════════════════════════════════════════════════════════════════════
#  10.3  El orden de la pila: enumeración exacta
# ══════════════════════════════════════════════════════════════════════════════
#  Los rollos son térmicamente independientes: el h de cada uno depende de su posición
#  y de cuántos hay, no de quiénes son sus vecinos. Así que basta simular cada rollo en
#  cada posición (n × n) y después CUALQUIER orden es una consulta.
#
#  Con 4 rollos son 16 simulaciones para cubrir los 24 órdenes. Por eso aquí no hace
#  falta heurística: se enumera todo y se toma el mejor. Exacto, no aproximado.
# ──────────────────────────────────────────────────────────────────────────────
from itertools import permutations


def matriz_dosis(rollos, t_h, Tg_C, Nr=16, Nz=12, h_ref_lat=None):
    """M[i, p] = dosis del rollo i puesto en la posición p. n×n simulaciones."""
    n = len(rollos)
    caras = h_de_la_pila(n, h_ref_lat)
    M = np.zeros((n, n))
    for i, r in enumerate(rollos):
        for p in range(n):
            M[i, p] = simular_rollo(r, t_h, Tg_C, caras[p], Nr=Nr, Nz=Nz)["dosis"]
    return M


def mejor_orden(M):
    """El orden que maximiza la dosis del rollo PEOR tratado (maximin).

    Devuelve (orden, dosis_del_peor). El orden va de abajo hacia arriba.
    """
    n = M.shape[0]
    mejor, valor = None, -np.inf
    for orden in permutations(range(n)):
        v = min(M[r, p] for p, r in enumerate(orden))
        if v > valor:
            mejor, valor = orden, v
    return mejor, valor


def orden_convencional(rollos):
    """El criterio de planta: peso descendente de abajo hacia arriba."""
    return tuple(sorted(range(len(rollos)), key=lambda i: -rollos[i].peso))


# ── [extractor] celda 44 · líneas 1-47 ──
def exportar_resultados(t_h, t_lib, t_rec, t_lim, receta, D_REF, pila,
                        orden_opt, peor_opt, orden_conv, peor_conv,
                        carpeta="resultados"):
    """Escribe la tabla final en CSV, Markdown y LaTeX (booktabs).

    La misma tabla en tres formatos: CSV para Excel, Markdown para el README,
    LaTeX para el reporte. Así no hay que recapturar números a mano, que es
    por donde se cuelan los errores entre el notebook y el documento.
    """
    import os, pandas as pd
    os.makedirs(carpeta, exist_ok=True)
    base = t_h[-1]
    filas = [
        ("Práctica actual",                 base,       0.0,            ""),
        ("Cota teórica (no programable)",   t_lib[-1],  base-t_lib[-1], "límite físico"),
        ("Receta por tramos",               t_rec[-1],  base-t_rec[-1], "potencia infinita"),
        ("Receta con potencia real",        t_lim[-1],  base-t_lim[-1], "ENTREGABLE"),
    ]
    t = pd.DataFrame(filas, columns=["Escenario","Ciclo [h]","Ahorro [h]","Nota"])
    t["Ahorro [min]"] = (t["Ahorro [h]"]*60).round(0).astype(int)
    t["Ahorro [%]"]   = (100*t["Ahorro [h]"]/base).round(1)
    t = t[["Escenario","Ciclo [h]","Ahorro [min]","Ahorro [%]","Nota"]]
    t["Ciclo [h]"] = t["Ciclo [h]"].round(2)

    r = pd.DataFrame([{
        "rampa_1_C_h": receta.rampa_1, "T_quiebre_C": receta.T_quiebre,
        "rampa_2_C_h": receta.rampa_2, "T_saturacion_C": receta.T_sat,
        "t_calentamiento_h": receta.t_calentamiento,
        "dosis_objetivo_heq": D_REF,
        "orden_optimo": " | ".join(pila[i].id for i in orden_opt),
        "peor_rollo_optimo": peor_opt,
        "orden_convencional": " | ".join(pila[i].id for i in orden_conv),
        "peor_rollo_convencional": peor_conv,
        "margen": peor_opt/max(peor_conv,1e-9),
    }]).T.rename(columns={0:"valor"})

    t.to_csv(f"{carpeta}/tabla_resultados.csv", index=False)
    r.to_csv(f"{carpeta}/receta_optima.csv")
    with open(f"{carpeta}/tabla_resultados.md","w") as f:
        f.write(t.to_markdown(index=False))
    with open(f"{carpeta}/tabla_resultados.tex","w") as f:
        f.write(t.to_latex(index=False, escape=True, column_format="lrrrl",
                           float_format="%.2f",
                           caption="Tiempo de ciclo a dosis entregada constante.",
                           label="tab:resultados", position="htbp"))
    print(t.to_string(index=False)); print(f"\nescritos en {carpeta}/: .csv  .md  .tex")
    return t, r


# ── [extractor] celda 53 · líneas 1-5 ──
# ══════════════════════════════════════════════════════════════════════════════
#  CELDA NUEVA · sección 12. Entrega al modelo BART
#  Escribe los archivos que consume el notebook de riesgo.
# ══════════════════════════════════════════════════════════════════════════════
import pandas as pd, numpy as np, os


# ── [extractor] celda 53 · líneas 11-62 ──
#  Límites de especificación. Son los que ya usa el notebook de PCA para marcar
#  'Fuera de rango'. Resistencia no tiene límite declarado: va con ±inf para que
#  riesgo() le dé exactamente 0 en ambos lados y no invente un castigo.
LIMITES = {
    "Tensión L - Punto de cedencia": (-np.inf, 40.0),   # ksi
    "Tensión L - Elongación":        (30.0,  np.inf),   # %
    "Tensión L - Resistencia":       (-np.inf, np.inf), # ksi · [ABIERTO] Ternium no lo dio
}

ENTRADAS = ["RH- Espesor", "RH- Ancho", "RH- Peso Entrada",
            "Reducción en frío", "familia", "dosis"]


def tabla_bart(df_hist, dosis_csv="entrega_bart/dosis_historial.csv"):
    """El conjunto de entrenamiento: una fila por rollo histórico con su dosis."""
    d = df_hist.drop_duplicates("Material").copy()
    d["Reducción en frío"] = 100*(1 - d["RH- Espesor"]/d["TDM- Espesor Entrada"])
    d["familia"] = "CS"
    dos = pd.read_csv(dosis_csv)[["Material", "dosis"]]
    d = d.merge(dos, on="Material", how="inner")
    cols = ENTRADAS + list(LIMITES) + ["Material"]
    return d[[c for c in cols if c in d.columns]]


def tabla_receta(rollos, dosis_por_rollo, ids_material=None):
    """Los rollos de la carga a programar, con la dosis que entrega la receta óptima."""
    f = []
    for k, r in enumerate(rollos):
        f.append({
            "Material":          (ids_material[k] if ids_material else r.id),
            "RH- Espesor":       r.espesor*1e3,          # mm, como en el Excel
            "RH- Ancho":         r.ancho*1e3,            # mm
            "RH- Peso Entrada":  r.peso,                 # kg
            "Reducción en frío": 100*(1 - r.espesor/r.espesor_entrada),   # %
            "familia":           "CS",
            "dosis":             float(dosis_por_rollo[k]),
        })
    return pd.DataFrame(f)


def barrido_dosis(rollos, rec, t_sat_lista, D_objetivo, **kw):
    """Dosis de cada rollo para varios tiempos de saturación: con esto él busca t*.

    Devuelve formato largo (Material, t, dosis), que es lo que lee su notebook.
    """
    f = []
    for t_sat in t_sat_lista:
        t_off = rec.t_calentamiento + t_sat
        _, _, res, _, _ = curva_con_tope(rollos, rec, t_off, **kw)
        for r, s in zip(rollos, res):
            f.append({"Material": r.id, "t": float(t_sat), "dosis": float(s["dosis"])})
    return pd.DataFrame(f)
