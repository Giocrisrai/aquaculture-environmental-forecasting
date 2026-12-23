"""API REST.  uvicorn fjordwatch.api:app"""

from __future__ import annotations

import io
import logging
from pathlib import Path
from typing import Annotated

import requests
from fastapi import FastAPI, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import __version__, datos, servicio

LIMITE = 5 * 1024 * 1024
registro = logging.getLogger(__name__)
app = FastAPI(title="Fjordwatch", version=__version__,
              description="Early warning of temperature and oxygen for salmon farms.")


@app.exception_handler(ValueError)
async def _entrada_invalida(_: Request, error: ValueError) -> JSONResponse:
    return JSONResponse({"detail": str(error)}, 422)


@app.exception_handler(requests.RequestException)
async def _proveedor_caido(_: Request, error: requests.RequestException) -> JSONResponse:
    registro.warning("proveedor de datos: %s", error)  # el detalle queda en el registro, no en la respuesta
    return JSONResponse({"detail": "The ocean data provider did not answer. Try again later."}, 502)


@app.middleware("http")
async def _cabeceras(peticion: Request, seguir):
    respuesta = await seguir(peticion)
    respuesta.headers["X-Content-Type-Options"] = "nosniff"
    respuesta.headers["X-Frame-Options"] = "DENY"
    respuesta.headers["Referrer-Policy"] = "no-referrer"
    return respuesta


class LimiteCuerpo:
    """Corta la petición según los bytes que llegan de verdad, no según lo que declare la cabecera."""

    def __init__(self, siguiente, maximo: int = LIMITE + 65536) -> None:  # 64 KB para el formulario
        self.siguiente, self.maximo = siguiente, maximo

    async def __call__(self, ambito, recibir, enviar) -> None:
        recibidos, excedido, respondido = 0, False, False

        async def contar():
            nonlocal recibidos, excedido
            mensaje = await recibir()
            recibidos += len(mensaje.get("body", b""))
            if recibidos > self.maximo:
                excedido = True
                raise HTTPException(413, "File over 5 MB")
            return mensaje

        async def responder(mensaje):
            nonlocal respondido
            if not excedido:  # si se cortó, el lector del formulario respondería un 400 confuso
                respondido = True
                await enviar(mensaje)

        try:
            await self.siguiente(ambito, contar, responder)
        except HTTPException:
            if not excedido:
                raise
        if excedido and not respondido:
            await JSONResponse({"detail": "File over 5 MB"}, 413)(ambito, recibir, enviar)


app.add_middleware(LimiteCuerpo)


@app.get("/health")
def salud() -> dict:
    return {"status": "ok", "version": __version__}


@app.get("/zones")
def zonas() -> list[dict]:
    return [{"id": z.clave, "name": z.nombre, "lat": z.lat, "lon": z.lon} for z in datos.ZONAS.values()]


Salinidad = Annotated[float, Query(ge=0, le=42, description="psu")]


@app.get("/forecast")
def pronostico(lat: Annotated[float, Query(ge=-90, le=90)], lon: Annotated[float, Query(ge=-180, le=180)],
               salinity: Salinidad = servicio.SALINIDAD) -> dict:
    """Temperatura a 7 días en cualquier punto de mar, con margen y error medido."""
    return servicio.pronosticar_punto(lat, lon, salinity)


@app.get("/oxygen")
def oxigeno(temperature: Annotated[float, Query(ge=-2, le=35)], oxygen: Annotated[float, Query(ge=0, le=25)],
            salinity: Salinidad = servicio.SALINIDAD) -> dict:
    """¿Alcanza este oxígeno para que el salmón coma a su máximo?"""
    return servicio.evaluar_oxigeno(temperature, salinity, oxygen)


@app.post("/sensors")
def sensores(file: UploadFile) -> dict:
    """Revisa el CSV de un centro. El archivo no se guarda."""
    contenido = file.file.read(LIMITE + 1)
    if len(contenido) > LIMITE:
        raise HTTPException(413, "File over 5 MB")
    return servicio.revisar_sensores(datos.leer_sensores(io.BytesIO(contenido)))


# El panel ya generado, si está: `python -m fjordwatch.panel sitio`.
_sitio = Path("sitio")
if _sitio.is_dir():
    app.mount("/", StaticFiles(directory=_sitio, html=True))
