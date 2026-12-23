"""Pronósticos de la temperatura diaria y su evaluación honesta.

Todo modelo tiene la misma forma: recibe la historia hasta un día y devuelve los
`HORIZONTE` días siguientes. La evaluación mueve ese día hacia adelante y nunca deja que
un modelo vea lo que tiene que adivinar.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import pandas as pd

HORIZONTE = 7
Modelo = Callable[[pd.Series], np.ndarray]


def persistencia(y: pd.Series) -> np.ndarray:
    """Mañana será como hoy. Es la vara que hay que superar."""
    return np.repeat(float(y.iloc[-1]), HORIZONTE)


def _estacion(dias: pd.DatetimeIndex) -> np.ndarray:
    a = 2 * np.pi * dias.day_of_year.to_numpy() / 365.25
    return np.column_stack([np.ones(len(dias)), np.sin(a), np.cos(a)])


def anomalia_amortiguada(y: pd.Series) -> np.ndarray:
    r"""Ciclo anual más la anomalía de hoy, que se apaga: $\hat y_{t+h} = c_{t+h} + \varphi^h (y_t - c_t)$."""
    x = _estacion(y.index)
    coef, *_ = np.linalg.lstsq(x, y.to_numpy(), rcond=None)
    a = y.to_numpy() - x @ coef
    phi = float(np.clip(a[1:] @ a[:-1] / (a[:-1] @ a[:-1]), 0, 0.999))
    futuro = pd.date_range(y.index[-1] + pd.Timedelta(days=1), periods=HORIZONTE)
    return _estacion(futuro) @ coef + a[-1] * phi ** np.arange(1, HORIZONTE + 1)


def ridge(y: pd.Series, memoria: int = 10, lam: float = 3.0) -> np.ndarray:
    """Regresión lineal regularizada: de los últimos cambios y la estación, a cada día futuro."""
    v = y.to_numpy()
    n = len(v) - memoria - HORIZONTE + 1
    ventanas = np.lib.stride_tricks.sliding_window_view(v, memoria)
    est = _estacion(y.index)[:, 1:]
    x = np.column_stack([np.diff(ventanas, axis=1), ventanas[:, -1:], est[memoria - 1:]])
    objetivo = np.column_stack([v[memoria + h:memoria + h + n] - v[memoria - 1:memoria - 1 + n]
                                for h in range(HORIZONTE)])
    media, desv = x[:n].mean(0), x[:n].std(0) + 1e-9
    z = (x - media) / desv
    zt = z[:n]
    coef = np.linalg.solve(zt.T @ zt + lam * np.eye(z.shape[1]), zt.T @ (objetivo - objetivo.mean(0)))
    return v[-1] + objetivo.mean(0) + z[-1] @ coef


def chronos(tuberia=None, modelo: str = "amazon/chronos-3-mini") -> Modelo:
    """Chronos-3, modelo fundacional de series de tiempo, sin entrenarlo (`zero-shot`).

    Es opcional (`pip install '.[chronos]'`) porque arrastra PyTorch. Pesos Apache-2.0, 46 M
    de parámetros. Sus datos de entrenamiento terminan el 15 de enero de 2025, antes de los
    días con que aquí se evalúa.
    """
    if tuberia is None:
        from chronos import Chronos3Pipeline  # noqa: PLC0415

        tuberia = Chronos3Pipeline.from_pretrained(modelo, device_map="cpu")

    def predecir(y: pd.Series) -> np.ndarray:
        contexto = pd.DataFrame({"id": "sitio", "timestamp": y.index, "target": y.to_numpy()})
        salida = tuberia.predict_df(
            contexto, prediction_length=HORIZONTE, quantile_levels=[0.5],
            id_column="id", timestamp_column="timestamp", target="target",
            # Por defecto el modelo comparte información entre las series de un lote. Con varias
            # fechas de partida juntas, las posteriores le darían la respuesta de las anteriores.
            cross_learning=False,
        )
        return salida.sort_values("timestamp")["0.5"].to_numpy(float)

    return predecir


CLASICOS: dict[str, Modelo] = {
    "persistence": persistencia, "damped anomaly": anomalia_amortiguada, "ridge": ridge,
}


def sin_huecos(y: pd.Series) -> pd.Series:
    """Rellena los días que faltan entre dos medidos. Lo que sigue al último medido se corta."""
    return y[:y.last_valid_index()].interpolate()


def evaluar(y: pd.Series, modelos: dict[str, Modelo], inicio: int = 400, paso: int = 3) -> dict[str, np.ndarray]:
    """Error `real - pronóstico` de cada modelo: una fila por día de partida, una columna por horizonte."""
    # Se rellena solo con lo anterior a cada origen, y no se parte de un día sin medida.
    medido = y.notna().to_numpy()
    origenes = [o for o in range(inicio, len(y) - HORIZONTE + 1, paso)
                if medido[o - HORIZONTE - 1:o + HORIZONTE].all()]
    real = np.array([y.iloc[o:o + HORIZONTE].to_numpy() for o in origenes])
    return {n: real - np.array([m(sin_huecos(y.iloc[:o])) for o in origenes]) for n, m in modelos.items()}


VENTANA = 60  # días de partida con que se calcula el margen
MADURO = 3  # con un origen cada 3 días, los 7 días de uno ya se conocen 3 orígenes después


def margen_conformal(absolutos: np.ndarray, cobertura: float = 0.8) -> np.ndarray:
    """Margen por horizonte: el cuantil del error absoluto en los orígenes recientes."""
    n = len(absolutos)
    nivel = min(1.0, np.ceil((n + 1) * cobertura) / n)
    return np.quantile(absolutos, nivel, axis=0, method="higher")


def resumir(errores: dict[str, np.ndarray], cobertura: float = 0.8) -> dict:
    """Elige el modelo con la primera mitad y lo juzga con la segunda.

    Elegir y medir con los mismos días daría un error optimista. El margen es conformal con
    ventana móvil: en cada origen usa solo errores que ese día ya se conocían.
    """
    absolutos = {k: np.abs(e) for k, e in errores.items()}
    n = len(next(iter(absolutos.values())))
    corte = n // 2
    if corte < VENTANA // 2:
        raise ValueError(f"Not enough history to evaluate: {n} forecast origins")
    elegido = min(absolutos, key=lambda k: absolutos[k][:corte - MADURO].mean())
    a = absolutos[elegido]
    dentro = []
    for i in range(corte, n):
        fin = i - MADURO + 1
        dentro.append(a[i] <= margen_conformal(a[max(0, fin - VENTANA):fin], cobertura))
    return {
        "model": elegido,
        "test_origins": n - corte,
        "mae": {k: [round(float(v), 3) for v in e[corte:].mean(0)] for k, e in absolutos.items()},
        "margin": [round(float(v), 3) for v in margen_conformal(a[-VENTANA:], cobertura)],
        "target_coverage": cobertura,
        "coverage": round(float(np.mean(dentro)), 3),
    }
