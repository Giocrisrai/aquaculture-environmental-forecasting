"""Servidor MCP: el pronóstico y el umbral de oxígeno como herramientas para un agente.

    python -m fjordwatch.mcp_server

Solo lee: ninguna herramienta escribe archivos ni acepta rutas o direcciones.
"""

from __future__ import annotations

import requests
from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

from . import __version__, datos, servicio

mcp = MCPServer("fjordwatch", version=__version__, instructions=(
    "Sea temperature forecasts and oxygen limits for Atlantic salmon farms. Always tell the user the "
    "forecast margin and the notice that comes with it. This is decision support, not veterinary advice."
))


@mcp.tool()
def list_zones() -> list[dict]:
    """Farming areas in southern Chile that have a ready-made forecast point."""
    return [{"id": z.clave, "name": z.nombre, "lat": z.lat, "lon": z.lon} for z in datos.ZONAS.values()]


@mcp.tool()
def forecast_temperature(lat: float, lon: float, salinity_psu: float = servicio.SALINIDAD) -> dict:
    """Seven-day sea surface temperature at any sea point, with an 80% margin, the measured error of
    each model, and the oxygen salmon will need. Works anywhere at sea, not only in Chile."""
    try:
        return servicio.pronosticar_punto(lat, lon, salinity_psu)
    except requests.RequestException:
        raise ToolError("The ocean data provider did not answer. Try again later.") from None
    except ValueError as error:  # el motivo le sirve al agente: por ejemplo, el punto está en tierra
        raise ToolError(str(error)) from None


@mcp.tool()
def check_oxygen(temperature_c: float, oxygen_mg_l: float, salinity_psu: float = servicio.SALINIDAD) -> dict:
    """Is a dissolved oxygen reading enough for Atlantic salmon to feed at their maximum at this temperature?"""
    try:
        return servicio.evaluar_oxigeno(temperature_c, salinity_psu, oxygen_mg_l)
    except ValueError as error:
        raise ToolError(str(error)) from None


if __name__ == "__main__":
    mcp.run()
