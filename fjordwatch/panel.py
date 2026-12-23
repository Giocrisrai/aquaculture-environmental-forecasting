"""Genera el panel web estático y lleva la cuenta de los pronósticos ya publicados.

    python -m fjordwatch.panel sitio [--anterior https://.../data.json] [--chronos]

Cada día guarda lo que pronosticó y, cuando llega el dato, anota el error. Así el panel
muestra cómo le ha ido de verdad, además de la evaluación con datos pasados. El registro
viaja en el propio sitio publicado: por eso se lee el `data.json` anterior.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import requests

from . import datos, pronostico, servicio

WEB = Path(__file__).resolve().parents[1] / "web"
DIAS_VISIBLES = 90
MAX_REGISTRO = 400  # pronósticos guardados por zona


def leer_anterior(url: str) -> dict:
    """Registro del sitio publicado. Si todavía no existe (404), se empieza de cero."""
    respuesta = requests.get(url, timeout=60)
    if respuesta.status_code == 404:
        return {}
    # Cualquier otro fallo detiene la publicación: seguir borraría el registro.
    respuesta.raise_for_status()
    return {z["id"]: z["log"] for z in respuesta.json()["zones"]}


def anotar(registro: list[dict], analisis: dict) -> list[dict]:
    """Añade el pronóstico de hoy. Si ya hay uno del mismo día se conserva el primero."""
    ultimo = analisis["last_observed"]["date"]
    if any(r["from"] == ultimo for r in registro):
        return registro
    p = analisis["forecast"]
    nuevo = {"from": ultimo, "last": analisis["last_observed"]["temperature_c"],
             "forecast": p["temperature_c"], "provider": p["provider_temperature_c"],
             "margin": analisis["evaluation"]["margin"]}
    return [*registro, nuevo][-MAX_REGISTRO:]


def verificar(registro: list[dict], historia: pd.Series) -> dict:
    """Compara lo publicado con lo que llegó después, con «mañana como hoy» y con el proveedor."""
    errores, base, dentro, proveedor = [], [], [], []
    for r in registro:
        dias = pd.date_range(pd.Timestamp(r["from"]) + pd.Timedelta(days=1), periods=len(r["forecast"]))
        real = historia.reindex(dias).to_numpy()
        hay = np.isfinite(real)
        e = np.abs(real - np.array(r["forecast"], float))[hay]
        errores += list(e)
        ajeno = np.abs(real - np.array(r["provider"], float))
        proveedor += list(ajeno[np.isfinite(ajeno)])
        base += list(np.abs(real - r["last"])[hay])
        dentro += list(e <= np.array(r["margin"])[hay])
    if not errores:
        return {"checked": 0}
    return {"checked": len(errores), "mae": round(float(np.mean(errores)), 3),
            "persistence_mae": round(float(np.mean(base)), 3),
            "provider_mae": round(float(np.mean(proveedor)), 3) if proveedor else None,
            "coverage": round(float(np.mean(dentro)), 3)}


def generar(destino: Path, anterior: str | None = None, con_chronos: bool = False) -> dict:
    modelos = dict(pronostico.CLASICOS)
    if con_chronos:
        modelos["Chronos-3 mini"] = pronostico.chronos()
    registros = leer_anterior(anterior) if anterior else {}
    with ThreadPoolExecutor(4) as grupo:
        series = list(grupo.map(lambda z: datos.temperatura_diaria(z.lat, z.lon), datos.ZONAS.values()))
    zonas = []
    for zona, (historia, proveedor) in zip(datos.ZONAS.values(), series, strict=True):
        analisis = servicio.analizar(historia, proveedor, modelos=modelos)
        registro = anotar(registros.get(zona.clave, []), analisis)
        visible = historia[-DIAS_VISIBLES:]
        zonas.append({
            "id": zona.clave, "name": zona.nombre, "lat": zona.lat, "lon": zona.lon, **analisis,
            "history": {"date": [str(d.date()) for d in visible.index],
                        "temperature_c": servicio._redondear(visible)},
            "live": verificar(registro, historia), "log": registro,
        })
    salida = {"generated": dt.datetime.now(dt.UTC).isoformat(timespec="minutes"),
              "notice": servicio.AVISO, "attribution": servicio.ATRIBUCION, "zones": zonas}
    destino.mkdir(parents=True, exist_ok=True)
    shutil.copytree(WEB, destino, dirs_exist_ok=True)
    (destino / "data.json").write_text(json.dumps(salida, allow_nan=False, separators=(",", ":")))
    return salida


if __name__ == "__main__":
    opciones = argparse.ArgumentParser(description="Generate the static dashboard")
    opciones.add_argument("destino", type=Path)
    opciones.add_argument("--anterior", help="data.json already published, to keep its forecast log")
    opciones.add_argument("--chronos", action="store_true", help="also evaluate Chronos-3 mini")
    a = opciones.parse_args()
    for z in generar(a.destino, a.anterior, a.chronos)["zones"]:
        e = z["evaluation"]
        print(z["id"], e["model"], {k: round(float(np.mean(v)), 3) for k, v in e["mae"].items()},
              "coverage", e["coverage"], "live", z["live"])
