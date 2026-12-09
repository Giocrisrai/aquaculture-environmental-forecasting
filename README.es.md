# IA para predicción ambiental en centros de cultivo acuícola

[English](README.md) · **Español**

Predicción con aprendizaje profundo de las condiciones del mar (temperatura, salinidad, corrientes, oxígeno y variables biogeoquímicas) en una concesión salmonera real del sur de Chile, entrenada sobre las salidas del modelo oceanográfico CROCO-OCEAN. Para equipos de acuicultura y monitoreo ambiental que necesitan anticipar condiciones adversas. Trabajo Fin de Máster en Inteligencia Artificial (UNIR, 2021).

[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-green?style=flat-square)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3670A0?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![TensorFlow](https://img.shields.io/badge/TensorFlow-FF6F00?style=flat-square&logo=tensorflow&logoColor=white)](https://www.tensorflow.org/)
[![Abrir el cuaderno principal en Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/Giocrisrai/aquaculture-environmental-forecasting/blob/main/Datos_serie_temporal_TFM.ipynb)

![Predicción LSTM de la temperatura del agua 24 horas hacia adelante a partir de las 24 horas previas, en tres ventanas de prueba: entradas, valores reales y predicciones](docs/figures/lstm-24h-forecast.png)

*Modelo LSTM: entran 24 horas de historia y salen 24 predicciones horarias de temperatura (unidades estandarizadas), en tres ventanas de prueba. Figura de `Datos_serie_temporal_TFM.ipynb`.*

## Inicio rápido

Los cuadernos están guardados con sus salidas, así que cada figura y métrica se puede leer en GitHub sin ejecutar nada. Para explorar las series temporales derivadas en local (requiere [uv](https://docs.astral.sh/uv/)):

```bash
git clone https://github.com/Giocrisrai/aquaculture-environmental-forecasting
cd aquaculture-environmental-forecasting
uv run --no-project --with pandas python -c "
import pandas as pd
df = pd.read_csv('csv_croco_his3feb_mar/data_croco_febr_marz_verano_completa.csv')
print(df.shape)
print(df[['temp Celsius', 'salt PSU', 'O2 umol L-1']].describe().round(3))
"
```

Imprime `(30690, 30)` y las estadísticas de temperatura, salinidad y oxígeno disuelto de la campaña de verano.

Para volver a entrenar los modelos, abre `Datos_serie_temporal_TFM.ipynb` en Colab (insignia de arriba) y apunta las rutas `url_*` de la celda «ubicacion de los archivos» a los CSV de `csv_croco_his3feb_mar/`. Los cuadernos se escribieron para Google Colab con Google Drive (2021, TensorFlow 2.x).

## Resultados clave

Error absoluto medio (MAE) sobre el **conjunto de prueba** (el último 10 % de la serie; división cronológica 70/20/10), en **unidades estandarizadas** (puntuaciones z con la media y la desviación estándar del entrenamiento). Las cifras salen de `Datos_serie_temporal_TFM.ipynb` y coinciden con las tablas 41 a 43 de la memoria.

| Tarea | Línea base simple | Mejor modelo |
|---|---|---|
| Temperatura del agua, 1 hora adelante | 0,0677 (repetir el último valor) | **0,0148** (LSTM) |
| Las 29 variables, 1 hora adelante | 0,1200 (repetir el último valor) | **0,0311** (LSTM residual) |
| Las 29 variables, 24 horas adelante a partir de 24 horas de historia | 0,1808 (repetir el día anterior) | **0,0664** (LSTM) |

En la tarea de 24 horas, pasar de una red densa (0,1111) a CNN (0,0847) y a LSTM (0,0664) mejora el resultado, mientras que la LSTM autorregresiva (0,0696) no supera a la LSTM simple. El método completo y la discusión están en la [memoria del TFM](TFM_Giocrisrai_Godoy_Bonillo_Deposito_extraordinaria.pdf).

<img src="docs/figures/mae-multistep-24h.png" alt="Gráfico de barras del MAE de validación y prueba para la predicción a 24 horas: Last, Repeat, Linear, Dense, Conv, LSTM y AR LSTM" width="400">

## Por qué importa

La salmonicultura chilena está obligada a entregar Información Ambiental (INFA) periódica a Sernapesca sobre la condición de la columna de agua y el sedimento de cada concesión. Cuando la temperatura, la salinidad, las corrientes, el oxígeno o las variables biogeoquímicas cruzan ciertos umbrales, se generan **impactos ambientales** y **riesgos operacionales** (mortalidad, prealerta, pérdida de la resolución de calificación ambiental). Anticiparlas con horas o días de ventaja tiene valor económico y regulatorio directo. Este prototipo une un modelo oceanográfico de alta resolución con aprendizaje profundo para predecir esas variables en una concesión real.

## Zona de estudio y datos

- **Sitio:** una concesión marítima en el extremo sur de Chile (**Islas Clarence**, región de Magallanes), con estudio de línea base oceanográfico real.
- **Fuente:** salidas del modelo oceanográfico **CROCO-OCEAN** (Coastal and Regional Ocean COmmunity model) en formato **NetCDF**, para campañas de **verano** e **invierno**, más **batimetría** del sector y la **posición de la jaula** del centro de cultivo.
- **Ingeniería de datos:** transformación de las salidas NetCDF (mallas espacio-temporales por capas de profundidad) a **series temporales en CSV** ancladas al punto de la concesión. La campaña de verano tiene valores horarios de 29 variables en 30 capas de profundidad.

## Enfoque

Comparación sistemática de familias de redes neuronales sobre la predicción de series temporales:

| Arquitectura | Rol en el estudio |
|---|---|
| **DNN** (densa) | Línea base sin estructura temporal explícita |
| **CNN** (convolucional) | Captura de patrones locales en la ventana temporal |
| **RNN** (recurrente, LSTM) | Modelado de dependencia temporal secuencial |

Cada una se compara con líneas base ingenuas (repetir el último valor, repetir el día anterior) y con un modelo lineal.

## Contenido del repositorio

| Archivo | Descripción |
|---|---|
| `Transformacion_data_croco_tfm.ipynb` | Ingeniería de datos: lectura de NetCDF (CROCO-OCEAN), extracción por capas y construcción de la serie temporal en CSV. |
| `analisis_de_datos_proyecto_croco_inteligencia_artificial.ipynb` | Exploración de datos, batimetría y máscara del dominio. |
| `Datos_serie_temporal_TFM.ipynb` | Serie temporal consolidada, entrenamiento de los modelos y los resultados de arriba. |
| `csv_croco_his3feb_mar/` | Series temporales derivadas (CSV) de la campaña de verano, un archivo por capa de profundidad más el archivo combinado. |
| `TFM_Giocrisrai_Godoy_Bonillo_Deposito_extraordinaria.pdf` | Memoria completa del TFM (metodología, resultados, discusión). |

## Stack

`Python` · `TensorFlow / Keras` · `xarray / netCDF4` · `NumPy` · `Pandas` · `Matplotlib` · `seaborn`

## De la investigación a la aplicación

Este prototipo es la semilla metodológica de un producto de **inteligencia ambiental para acuicultura**: ingesta de modelos oceanográficos y sensores, predicción de variables de riesgo, y prealerta temprana alineada con la reportería ambiental exigida por el regulador.

## Cita

```
Godoy Bonillo, G. (2021). Prototipo experimental de IA para modelos biogeoquímicos
e hidrodinámicos oceanográficos en centros de cultivo para la predicción de variables
e impacto ambiental. Trabajo Fin de Máster, Máster Universitario en Inteligencia
Artificial, Universidad Internacional de La Rioja (UNIR).
```

## Licencia

MIT, ver [`LICENSE`](LICENSE). Los datos oceanográficos derivados se incluyen con fines académicos y de reproducibilidad.

---

*Autor: **Giocrisrai Godoy Bonillo**, AI Engineer. Ingeniería de IA para industrias reguladas (acuicultura, medio ambiente marino, manufactura). [github.com/Giocrisrai](https://github.com/Giocrisrai) · [giocrisrai.com](https://giocrisrai.com)*
