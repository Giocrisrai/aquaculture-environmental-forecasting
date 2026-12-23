import asyncio
import io
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import requests
from fastapi.testclient import TestClient
from mcp import Client

from fjordwatch import datos, oxigeno, panel, pronostico, servicio
from fjordwatch.api import LIMITE, app
from fjordwatch.mcp_server import mcp

RAIZ = Path(__file__).resolve().parents[1]
api = TestClient(app, raise_server_exceptions=False)


def serie(dias: int = 1000, semilla: int = 0) -> pd.Series:
    """Ciclo anual más una anomalía que se apaga (AR(1)), como la temperatura del mar."""
    azar = np.random.default_rng(semilla).normal(0, 0.35, dias)
    anomalia = np.zeros(dias)
    for i in range(1, dias):
        anomalia[i] = 0.85 * anomalia[i - 1] + azar[i]
    indice = pd.date_range("2024-01-15", periods=dias)
    return pd.Series(12 + 3 * np.cos(2 * np.pi * indice.day_of_year / 365.25) + anomalia, index=indice)


@pytest.fixture
def sin_red(monkeypatch):
    def falsa(lat, lon, dias_futuro=7):
        datos.comprobar_coordenadas(lat, lon)
        y = serie()
        futuro = pd.date_range(y.index[-1] + pd.Timedelta(days=1), periods=8)
        return y, pd.Series(np.linspace(12, 13, 8), index=futuro)

    monkeypatch.setattr(datos, "temperatura_diaria", falsa)
    servicio._analizar_punto.cache_clear()
    yield
    servicio._analizar_punto.cache_clear()


# --- Oxígeno ---------------------------------------------------------------------------

def test_formulas_coinciden_con_valores_publicados():
    assert oxigeno.densidad(5, 0) == pytest.approx(999.96675, abs=1e-4)  # UNESCO 1983
    assert oxigeno.densidad(5, 35) == pytest.approx(1027.67547, abs=1e-4)
    umol_kg = oxigeno.solubilidad_mg_l(10, 35) / 31.998e-3 / oxigeno.densidad(10, 35) * 1000
    assert umol_kg == pytest.approx(274.610, abs=0.01)  # Garcia y Gordon 1992


def test_umbral_en_los_extremos_medidos_y_sin_extrapolar():
    assert oxigeno.saturacion_minima([2, 7, 13, 19, 25]).tolist() == [42, 42, 59, 76, 76]
    assert oxigeno.fuera_de_rango([6.9, 7, 19, 19.1]).tolist() == [True, False, False, True]


@pytest.mark.skipif(not shutil.which("node"), reason="necesita Node")
def test_el_panel_calcula_lo_mismo_que_python():
    casos = [(t, s) for t in (4, 7, 11.5, 19, 22) for s in (0, 20, 32, 35)]
    codigo = (f"import {{minimumOxygen, reviewCsv}} from {json.dumps((RAIZ / 'web/oxygen.js').as_uri())};"
              f"import fs from 'node:fs';"
              f"const r = reviewCsv(fs.readFileSync({json.dumps(str(RAIZ / 'web/sample_sensors.csv'))}, 'utf8'));"
              f"console.log(JSON.stringify([{json.dumps(casos)}.map(([t, s]) => minimumOxygen(t, s)),"
              f" r.rows.length, r.below]))")
    salida = subprocess.run(["node", "--input-type=module", "-e", codigo], capture_output=True, text=True, check=True)
    valores, filas, bajo = json.loads(salida.stdout)
    assert valores == pytest.approx([float(oxigeno.oxigeno_minimo_mg_l(t, s)) for t, s in casos], rel=1e-9)
    revision = servicio.revisar_sensores(datos.leer_sensores(RAIZ / "web/sample_sensors.csv"))
    assert (filas, bajo) == (revision["complete_readings"], 0) and revision["below_minimum_pct"] == 0


# --- Pronóstico ------------------------------------------------------------------------

@pytest.mark.parametrize("modelo", pronostico.CLASICOS.values())
def test_ningun_modelo_recibe_el_futuro(modelo):
    y = serie()
    vistos = []

    def espia(historia):
        vistos.append(historia.index[-1])
        return modelo(historia)

    errores = pronostico.evaluar(y, {"m": espia}, paso=50)["m"]
    origenes = range(400, len(y) - 6, 50)
    assert vistos == [y.index[o - 1] for o in origenes]
    # Y el error corresponde a los 7 días siguientes, no a otros.
    primero = y.iloc[400:407].to_numpy() - modelo(y.iloc[:400])
    np.testing.assert_allclose(errores[0], primero)


def test_los_huecos_no_se_rellenan_con_el_futuro():
    y = serie()
    y.iloc[600:606] = np.nan

    def espia(historia):
        assert historia.notna().all()
        assert not y.index[600] <= historia.index[-1] <= y.index[605]
        return np.zeros(7)

    errores = pronostico.evaluar(y, {"m": espia}, paso=1)["m"]
    assert np.isfinite(errores).all()


def test_los_modelos_superan_a_repetir_el_ultimo_dia():
    mae = {k: np.abs(e).mean() for k, e in pronostico.evaluar(serie(), pronostico.CLASICOS).items()}
    assert mae["damped anomaly"] < 0.95 * mae["persistence"]
    assert mae["ridge"] < 0.95 * mae["persistence"]


def test_el_margen_solo_usa_errores_ya_conocidos():
    azar = np.random.default_rng(1).normal(0, 1, (300, 7))
    normal = pronostico.resumir({"m": azar})
    assert normal["coverage"] == pytest.approx(0.8, abs=0.05)
    # Si el error crece sin parar, un margen que no mira el futuro se queda corto siempre.
    creciente = pronostico.resumir({"m": np.arange(1, 301)[:, None] * np.ones((1, 7))})
    assert creciente["coverage"] == 0


def test_el_modelo_se_elige_con_la_primera_mitad():
    a, b = np.ones((200, 7)), np.full((200, 7), 2.0)
    a[100:] = 9  # peor solo en la segunda mitad: no debe influir en la elección
    assert pronostico.resumir({"a": a, "b": b})["model"] == "a"


def test_chronos_recibe_una_sola_serie_y_no_comparte():
    class Falsa:
        def predict_df(self, df, *, prediction_length, quantile_levels, id_column, timestamp_column, target,
                       cross_learning):
            assert df[id_column].nunique() == 1 and cross_learning is False and quantile_levels == [0.5]
            dias = pd.date_range(df[timestamp_column].iloc[-1] + pd.Timedelta(days=1), periods=prediction_length)
            return pd.DataFrame({timestamp_column: dias, "0.5": df[target].iloc[-1]})[::-1]

    y = serie(50)
    assert pronostico.chronos(Falsa())(y).tolist() == [y.iloc[-1]] * 7


# --- Datos -----------------------------------------------------------------------------

def test_los_csv_de_2021_son_una_sola_capa():
    """Deja constancia del error: si algún día se regeneran bien, esta prueba debe cambiar."""
    archivos = sorted((RAIZ / "csv_croco_his3feb_mar").glob("*capa_*.csv"))
    assert len(archivos) == 30
    assert len({a.read_bytes() for a in archivos}) == 1
    muestra = pd.read_csv(RAIZ / "web/sample_sensors.csv")
    assert len(muestra) == 1023 and muestra["time"].is_unique


def csv(filas: str) -> io.StringIO:
    return io.StringIO("time,temperature_c,salinity_psu,oxygen_mg_l,depth_m\n" + filas)


def test_sensores_episodios_por_profundidad_y_valores_imposibles():
    tabla = datos.leer_sensores(csv(
        "2026-01-01T00:00Z,15,32,8,5\n2026-01-01T01:00Z,15,32,4,5\n2026-01-01T02:00Z,15,32,3,5\n"
        "2026-01-01T01:00Z,14,32,8,10\n2026-01-01T03:00Z,15,32,8,5\n2026-01-01T04:00Z,15,32,-99,5\n"))
    r = servicio.revisar_sensores(tabla)
    assert (r["readings"], r["complete_readings"]) == (6, 5)
    assert [(e["depth_m"], e["readings"]) for e in r["episodes"]] == [(5.0, 2)]
    assert r["worst"]["time"] == "2026-01-01 02:00" and r["warnings"] == []


def test_avisa_si_dos_profundidades_son_la_misma():
    filas = "".join(f"2026-01-01T0{h}:00Z,{12 + h / 10},32,8,{p}\n" for h in range(5) for p in (5, 10))
    assert "5 m, 10 m" in servicio.revisar_sensores(datos.leer_sensores(csv(filas)))["warnings"][0]


# --- API y agentes ---------------------------------------------------------------------

def test_api(sin_red):
    r = api.get("/forecast", params={"lat": -43.9, "lon": -73.75})
    assert r.status_code == 200 and len(r.json()["forecast"]["temperature_c"]) == 7
    assert r.headers["x-content-type-options"] == "nosniff"
    for malo in ({"lat": 91, "lon": 0}, {"lat": "nan", "lon": 0}, {"lat": 0, "lon": 0, "salinity": 90}):
        assert api.get("/forecast", params=malo).status_code == 422
    assert api.get("/oxygen", params={"temperature": 15, "oxygen": 4.5}).json()["status"] == "low"
    assert api.get("/oxygen", params={"temperature": 15, "oxygen": 8}).json()["status"] == "ok"


def test_api_archivos():
    muestra = (RAIZ / "web/sample_sensors.csv").read_bytes()
    assert api.post("/sensors", files={"file": muestra}).json()["complete_readings"] == 1023
    for malo in (b"", b"\xff\xfe\x00", b"a,b\n1,2\n"):
        assert api.post("/sensors", files={"file": malo}).status_code == 422
    assert api.post("/sensors", files={"file": b"x" * (LIMITE + 100_000)}).status_code == 413


def test_api_corta_un_cuerpo_sin_tamano_declarado():
    def trozos():
        yield b'--x\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\n\r\n'
        for _ in range(200):
            yield b"x" * 100_000
        yield b"\r\n--x--\r\n"

    r = api.post("/sensors", content=trozos(), headers={"content-type": "multipart/form-data; boundary=x"})
    assert r.status_code == 413


def test_muchas_profundidades_se_rechazan():
    filas = "".join(f"2026-01-01T00:00Z,12,32,8,{p}\n" for p in range(101))
    with pytest.raises(ValueError, match="different depths"):
        servicio.revisar_sensores(datos.leer_sensores(csv(filas)))


def test_api_no_revela_el_fallo_del_proveedor(monkeypatch):
    def cae(*_a, **_k):
        raise requests.ConnectionError("https://interno/secreto")

    monkeypatch.setattr(datos, "temperatura_diaria", cae)
    servicio._analizar_punto.cache_clear()
    r = api.get("/forecast", params={"lat": -40, "lon": -73})
    assert r.status_code == 502 and "secreto" not in r.text


def test_agente(sin_red):
    async def hablar():
        async with Client(mcp) as cliente:
            nombres = {t.name for t in (await cliente.list_tools()).tools}
            oxi = await cliente.call_tool("check_oxygen", {"temperature_c": 19, "oxygen_mg_l": 5})
            pron = await cliente.call_tool("forecast_temperature", {"lat": -43.9, "lon": -73.75})
            malo = await cliente.call_tool("check_oxygen", {"temperature_c": 99, "oxygen_mg_l": 5})
            return nombres, oxi, pron, malo

    nombres, oxi, pron, malo = asyncio.run(hablar())
    assert malo.is_error and "Temperature out of range" in malo.content[0].text
    assert nombres == {"list_zones", "forecast_temperature", "check_oxygen"}
    assert json.loads(oxi.content[0].text)["status"] == "low"
    assert "not a sensor" in json.loads(pron.content[0].text)["notice"]


def test_las_cifras_del_readme_y_del_video_son_las_mismas():
    zonas = json.loads((RAIZ / "video/data.json").read_text(encoding="utf-8"))["zones"]
    texto = (RAIZ / "README.md").read_text(encoding="utf-8")
    for z in zonas:
        e = z["evaluation"]
        base, usado, chronos = (np.mean(e["mae"][k]) for k in ("persistence", e["model"], "Chronos-3 mini"))
        fila = (f"| {z['name']} | {base:.2f} | {usado:.2f} | {chronos:.2f} | {100 * (1 - usado / base):.0f}% "
                f"| {100 * e['coverage']:.0f}% |")
        assert fila in texto


# --- Panel -----------------------------------------------------------------------------

def test_panel_completo(sin_red, tmp_path):
    panel.generar(tmp_path)
    salida = json.loads((tmp_path / "data.json").read_text())
    assert len(salida["zones"]) == len(datos.ZONAS) and (tmp_path / "index.html").exists()
    assert all(z["live"] == {"checked": 0} and len(z["log"]) == 1 for z in salida["zones"])


def test_registro_no_se_duplica_y_se_verifica():
    y = serie()
    antes = y.iloc[:-3]
    analisis = servicio.analizar(antes, y.iloc[-3:])
    registro = panel.anotar([], analisis)
    assert panel.anotar(registro, analisis) == registro
    vivo = panel.verificar(registro, y)
    esperado = np.abs(y.iloc[-3:].to_numpy() - analisis["forecast"]["temperature_c"][:3]).mean()
    assert vivo["checked"] == 3 and vivo["mae"] == pytest.approx(esperado, abs=1e-3)
    assert vivo["provider_mae"] == pytest.approx(0, abs=0.01)


@pytest.mark.parametrize(("codigo", "falla"), [(404, False), (500, True)])
def test_un_fallo_no_borra_el_registro(monkeypatch, codigo, falla):
    respuesta = requests.Response()
    respuesta.status_code = codigo
    monkeypatch.setattr(requests, "get", lambda *_a, **_k: respuesta)
    if falla:
        with pytest.raises(requests.HTTPError):
            panel.leer_anterior("https://ejemplo.test/data.json")
    else:
        assert panel.leer_anterior("https://ejemplo.test/data.json") == {}
