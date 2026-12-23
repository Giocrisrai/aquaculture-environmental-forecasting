"""Lo que comparten el panel, la API y el servidor para agentes."""

from __future__ import annotations

import datetime as dt
from functools import lru_cache

import numpy as np
import pandas as pd

from . import datos, oxigeno, pronostico

MAX_PROFUNDIDADES = 100  # cada una se recorre aparte: sin tope, un archivo podría bloquear el servidor
SALINIDAD = 32.0  # psu; en un fiordo con mucho río es menor y hay que indicarla
AVISO = (
    "Sea surface temperature for a cell of about 8 km, from a satellite and model product, not a "
    "sensor at the farm. Accuracy near the coast is limited. Do not use it as the only basis for a decision."
)
ATRIBUCION = "Open-Meteo (CC BY 4.0), with MeteoFrance and Copernicus Marine data, doi:10.48670/moi-00016 and moi-00017"


def _redondear(valores, n: int = 2) -> list[float | None]:
    return [round(float(v), n) if np.isfinite(v) else None for v in np.asarray(valores, float)]


def comprobar_salinidad(s: float) -> None:
    if not 0 <= s <= 42:
        raise ValueError("Salinity out of range: 0 to 42 psu")


def analizar(historia: pd.Series, proveedor: pd.Series, salinidad: float = SALINIDAD, modelos=None) -> dict:
    """Pronóstico a 7 días, su margen, su error medido y el oxígeno que exigirá esa temperatura."""
    comprobar_salinidad(salinidad)
    modelos = modelos or pronostico.CLASICOS
    evaluacion = pronostico.resumir(pronostico.evaluar(historia, modelos))
    y = pronostico.sin_huecos(historia)
    centro = modelos[evaluacion["model"]](y)
    margen = np.array(evaluacion["margin"])
    dias = pd.date_range(y.index[-1] + pd.Timedelta(days=1), periods=pronostico.HORIZONTE)
    return {
        "last_observed": {"date": str(y.index[-1].date()), "temperature_c": round(float(y.iloc[-1]), 2)},
        "salinity_psu": salinidad,
        "forecast": {
            "date": [str(d.date()) for d in dias],
            "temperature_c": _redondear(centro),
            "low": _redondear(centro - margen),
            "high": _redondear(centro + margen),
            "provider_temperature_c": _redondear(proveedor.reindex(dias)),
            # Con el extremo cálido, que es el que más oxígeno exige: del lado seguro.
            "minimum_oxygen_mg_l": _redondear(oxigeno.oxigeno_minimo_mg_l(centro + margen, salinidad)),
            "oxygen_at_saturation_mg_l": _redondear(oxigeno.solubilidad_mg_l(centro, salinidad)),
        },
        "evaluation": evaluacion,
    }


@lru_cache(maxsize=64)
def _analizar_punto(lat: float, lon: float, salinidad: float, _dia: dt.date) -> dict:
    return analizar(*datos.temperatura_diaria(lat, lon), salinidad)


def pronosticar_punto(lat: float, lon: float, salinidad: float = SALINIDAD) -> dict:
    """Pronóstico para cualquier punto de mar. Se guarda un día: los datos no cambian antes."""
    datos.comprobar_coordenadas(lat, lon)
    comprobar_salinidad(salinidad)
    hoy = dt.datetime.now(dt.UTC).date()
    resultado = _analizar_punto(round(lat, 2), round(lon, 2), round(salinidad, 1), hoy)
    return {**resultado, "notice": AVISO, "attribution": ATRIBUCION}


def evaluar_oxigeno(temperatura_c: float, salinidad_psu: float, oxigeno_mg_l: float) -> dict:
    """Compara una medida de oxígeno con lo que el salmón necesita a esa temperatura."""
    if not -2 <= temperatura_c <= 35:
        raise ValueError("Temperature out of range: -2 to 35 °C")
    comprobar_salinidad(salinidad_psu)
    if not 0 <= oxigeno_mg_l <= 25:
        raise ValueError("Oxygen out of range: 0 to 25 mg/L")
    minimo = float(oxigeno.oxigeno_minimo_mg_l(temperatura_c, salinidad_psu))
    lleno = float(oxigeno.solubilidad_mg_l(temperatura_c, salinidad_psu))
    estado = "low" if oxigeno_mg_l < minimo else "watch" if oxigeno_mg_l < 1.15 * minimo else "ok"
    return {
        "status": estado,
        "saturation_pct": round(100 * oxigeno_mg_l / lleno, 1),
        "minimum_oxygen_mg_l": round(minimo, 2),
        "margin_mg_l": round(oxigeno_mg_l - minimo, 2),
        "outside_studied_range": bool(oxigeno.fuera_de_rango(temperatura_c)),
    }


def revisar_sensores(tabla: pd.DataFrame) -> dict:
    """Resumen de un CSV del centro: cuánto tiempo estuvo bajo el mínimo, y los episodios."""
    completas = tabla.dropna(subset=["temperature_c", "salinity_psu", "oxygen_mg_l"])
    if completas.empty:
        raise ValueError("No complete readings in the file")
    if "depth_m" in completas and completas["depth_m"].nunique() > MAX_PROFUNDIDADES:
        raise ValueError(f"More than {MAX_PROFUNDIDADES} different depths: is depth_m the right column?")
    minimo = oxigeno.oxigeno_minimo_mg_l(completas["temperature_c"], completas["salinity_psu"])
    margen = completas["oxygen_mg_l"].to_numpy() - minimo
    por_sensor = completas["depth_m"].to_numpy() if "depth_m" in completas else np.zeros(len(completas))
    tiempo = completas["time"].dt.strftime("%Y-%m-%d %H:%M").to_numpy()
    episodios = []
    for profundidad in pd.unique(por_sensor):
        cual = por_sensor == profundidad
        bajo, horas, m = margen[cual] < 0, tiempo[cual], margen[cual]
        cambios = np.flatnonzero(np.diff(np.concatenate([[0], bajo.astype(int), [0]])))
        for a, b in zip(cambios[::2], cambios[1::2], strict=True):
            episodios.append({
                "depth_m": float(profundidad) if "depth_m" in completas else None,
                "start": str(horas[a]), "end": str(horas[b - 1]),
                "readings": int(b - a), "worst_margin_mg_l": round(float(m[a:b].min()), 2),
            })
    peor = int(np.argmin(margen))
    avisos = []
    if "depth_m" in completas:
        # Así se descubrió el error de 2021: 30 «capas» que eran la misma repetida.
        perfiles: dict[int, list[float]] = {}
        for profundidad, grupo in completas.groupby("depth_m"):
            huella = int(pd.util.hash_pandas_object(
                grupo[["time", "temperature_c", "salinity_psu", "oxygen_mg_l"]], index=False).sum())
            perfiles.setdefault(huella, []).append(float(profundidad))
        avisos = [f"Depths {', '.join(f'{p:g} m' for p in iguales)} have identical readings: check the export"
                  for iguales in perfiles.values() if len(iguales) > 1]
    return {
        "readings": len(tabla), "complete_readings": len(completas),
        "below_minimum_pct": round(100 * float((margen < 0).mean()), 1),
        "worst": {"time": str(tiempo[peor]), "margin_mg_l": round(float(margen[peor]), 2)},
        "warnings": avisos,
        "episodes": sorted(episodios, key=lambda e: e["worst_margin_mg_l"])[:50],
    }
