"""De dónde salen los datos: el servicio marino de Open-Meteo y el CSV de un centro."""

from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
import requests

URL = "https://marine-api.open-meteo.com/v1/marine"
# Antes de esta fecha el servicio solo tiene unas semanas sueltas de 2022.
INICIO = dt.date(2024, 1, 15)


@dataclass(frozen=True)
class Zona:
    clave: str
    nombre: str
    lat: float
    lon: float


# Puntos de agua representativos de zonas de cultivo. No son centros de ninguna empresa.
ZONAS = {
    z.clave: z
    for z in (
        Zona("reloncavi", "Reloncaví Sound", -41.65, -72.75),
        Zona("quellon", "Quellón, Chiloé", -43.15, -73.55),
        Zona("melinka", "Melinka, Guaitecas", -43.90, -73.75),
        Zona("aysen", "Aysén channels", -45.30, -73.60),
        Zona("clarence", "Clarence Island, Magallanes", -54.13, -71.75),
    )
}


def comprobar_coordenadas(lat: float, lon: float) -> None:
    if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("Coordinates out of range: latitude -90..90, longitude -180..180")


def temperatura_diaria(lat: float, lon: float, dias_futuro: int = 7) -> tuple[pd.Series, pd.Series]:
    """Temperatura superficial media de cada día: (historia hasta ayer, pronóstico del proveedor).

    Los días que el proveedor no publicó quedan como `NaN`; se rellenan al pronosticar,
    donde se puede hacer sin mirar el futuro.

    El producto original tiene un valor cada 6 horas y el servicio lo interpola a cada
    hora. Tratar esas horas como datos independientes haría ver fácil el pronóstico, así
    que se trabaja con la media del día.
    """
    comprobar_coordenadas(lat, lon)
    hoy = dt.datetime.now(dt.UTC).date()
    respuesta = requests.get(
        URL,
        params={
            "latitude": lat, "longitude": lon, "hourly": "sea_surface_temperature",
            "start_date": INICIO.isoformat(), "end_date": (hoy + dt.timedelta(days=dias_futuro)).isoformat(),
            "cell_selection": "sea", "timezone": "GMT",
        },
        timeout=60,
    )
    respuesta.raise_for_status()
    horas = respuesta.json()["hourly"]
    serie = pd.Series(horas["sea_surface_temperature"], index=pd.to_datetime(horas["time"]), dtype=float)
    diaria = serie.resample("D").mean()
    hoy_ts = pd.Timestamp(hoy)
    historia = diaria[diaria.index < hoy_ts]
    historia = historia[historia.first_valid_index():] if historia.notna().any() else historia.iloc[:0]
    if len(historia) < 400:
        raise ValueError("No sea temperature history at this point: is it on land or in a narrow fjord?")
    return historia, diaria[diaria.index >= hoy_ts]


COLUMNAS = {"time", "temperature_c", "salinity_psu", "oxygen_mg_l"}


def leer_sensores(origen: str | Path) -> pd.DataFrame:
    """CSV de un centro con las tres variables que exige la norma chilena.

    Columnas: `time`, `temperature_c`, `salinity_psu`, `oxygen_mg_l` y, si se quiere, `depth_m`.
    """
    tabla = pd.read_csv(origen)
    faltan = COLUMNAS - set(tabla.columns)
    if faltan:
        raise ValueError(f"Missing columns: {', '.join(sorted(faltan))}")
    tabla["time"] = pd.to_datetime(tabla["time"], utc=True)
    for columna, (minimo, maximo) in {
        "temperature_c": (-2, 35), "salinity_psu": (0, 42), "oxygen_mg_l": (0, 25),
    }.items():
        valores = pd.to_numeric(tabla[columna], errors="coerce")
        # Un sensor desconectado suele escribir -99 o 9999: eso es un hueco, no una medida.
        tabla[columna] = valores.where(np.isfinite(valores) & valores.between(minimo, maximo))
    return tabla.sort_values("time").reset_index(drop=True)
