r"""Cuánto oxígeno necesita el salmón a cada temperatura, y cuánto cabe en el agua.

El agua caliente aprieta por los dos lados: disuelve menos oxígeno y el pez necesita más.

Umbral de alimentación (Remen et al. 2016, Aquaculture 464:582-592,
doi:10.1016/j.aquaculture.2016.07.037): el oxígeno mínimo con que el salmón atlántico
post-smolt mantiene su consumo máximo de alimento sube de 42 % de saturación a 7 °C hasta
76 % a 19 °C. El resumen publicado da esos dos extremos; entre ellos aquí se interpola
en línea recta, y fuera de ese rango no se extrapola.
"""

from __future__ import annotations

import numpy as np

T_MIN, T_MAX = 7.0, 19.0
SAT_MIN, SAT_MAX = 42.0, 76.0

# Garcia y Gordon (1992), Limnol. Oceanogr. 37(6):1307-1312, ajuste a los datos de
# Benson y Krause, en µmol/kg.
_A = (5.80871, 3.20291, 4.17887, 5.10006, -9.86643e-2, 3.80369)
_B = (-7.01577e-3, -7.70028e-3, -1.13864e-2, -9.51519e-3)
_C0 = -2.75915e-7
_G_POR_UMOL = 31.998e-3  # mg de O2 por µmol


def densidad(t, s):
    """Densidad del agua de mar a presión atmosférica, kg/m³ (UNESCO, EOS-80)."""
    t, s = np.asarray(t, float), np.asarray(s, float)
    pura = (999.842594 + 6.793952e-2 * t - 9.095290e-3 * t**2 + 1.001685e-4 * t**3
            - 1.120083e-6 * t**4 + 6.536332e-9 * t**5)
    return (pura
            + s * (0.824493 - 4.0899e-3 * t + 7.6438e-5 * t**2 - 8.2467e-7 * t**3 + 5.3875e-9 * t**4)
            + s**1.5 * (-5.72466e-3 + 1.0227e-4 * t - 1.6546e-6 * t**2)
            + 4.8314e-4 * s**2)


def solubilidad_mg_l(t, s):
    r"""Oxígeno disuelto con el agua en equilibrio con el aire (100 % de saturación), mg/L.

    $\ln C = \sum A_i T_s^i + S \sum B_i T_s^i + C_0 S^2$, con
    $T_s = \ln\frac{298.15 - t}{273.15 + t}$.
    """
    t, s = np.asarray(t, float), np.asarray(s, float)
    ts = np.log((298.15 - t) / (273.15 + t))
    ln_c = (sum(a * ts**i for i, a in enumerate(_A))
            + s * sum(b * ts**i for i, b in enumerate(_B)) + _C0 * s**2)
    return np.exp(ln_c) * _G_POR_UMOL * densidad(t, s) / 1000


def saturacion_minima(t):
    """% de saturación con que el salmón deja de comer a su máximo (recta entre 7 y 19 °C)."""
    return np.interp(np.asarray(t, float), [T_MIN, T_MAX], [SAT_MIN, SAT_MAX])


def oxigeno_minimo_mg_l(t, s):
    """El mismo umbral en mg/L, que es lo que marca el sensor."""
    return saturacion_minima(t) / 100 * solubilidad_mg_l(t, s)


def fuera_de_rango(t) -> np.ndarray:
    """Temperaturas que el estudio no midió: el umbral queda fijo en el extremo."""
    t = np.asarray(t, float)
    return (t < T_MIN) | (t > T_MAX)
