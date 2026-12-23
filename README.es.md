# Fjordwatch: alerta de temperatura y oxígeno para centros de salmón

[English](README.md) · **Español**

El agua más cálida contiene menos oxígeno, y el salmón necesita más. Fjordwatch pronostica la temperatura del mar a siete días en zonas de cultivo del sur de Chile, muestra cuánto oxígeno van a necesitar los peces y compara con eso el archivo de sensores de un centro. Nació como Trabajo Fin de Máster en Inteligencia Artificial (UNIR, 2021), que [sigue más abajo](#la-tesis-de-2021) con su error explicado.

[![CI](https://github.com/Giocrisrai/aquaculture-environmental-forecasting/actions/workflows/ci.yml/badge.svg)](https://github.com/Giocrisrai/aquaculture-environmental-forecasting/actions/workflows/ci.yml)
[![Panel](https://github.com/Giocrisrai/aquaculture-environmental-forecasting/actions/workflows/dashboard.yml/badge.svg)](https://giocrisrai.github.io/aquaculture-environmental-forecasting/)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-green)](LICENSE)

**[Abrir el panel en vivo](https://giocrisrai.github.io/aquaculture-environmental-forecasting/)** (en inglés), actualizado cada día. **[Ver el video de 94 segundos](https://giocrisrai.github.io/aquaculture-environmental-forecasting/explainer.mp4)** (en inglés, 1440p, sin sonido).

![Panel del seno de Reloncaví: última temperatura, día más cálido que viene, oxígeno necesario y gráfico de los últimos 90 días con el pronóstico a siete días](docs/figures/fjordwatch.jpg)

## Para quién es

La Superintendencia del Medio Ambiente (SMA) empezó a exigir en 2020 que los centros de salmón [informen oxígeno, temperatura y salinidad en tiempo real](https://www.innovasea.com/insights/chile-mandates-real-time-environmental-monitoring-at-salmon-farms/), a 5 y 10 metros. Esos sensores dicen lo que pasa ahora. Fjordwatch agrega dos cosas: qué puede hacer la temperatura en la próxima semana y si el oxígeno medido alcanza a esa temperatura.

## Cómo usarlo

Necesitas [uv](https://docs.astral.sh/uv/) o Docker. No hace falta cuenta ni clave.

```bash
git clone https://github.com/Giocrisrai/aquaculture-environmental-forecasting
cd aquaculture-environmental-forecasting
docker compose up --build          # panel y API en http://localhost:8000, documentación en /docs
```

Sin Docker, en Linux, macOS o Windows:

```bash
uv sync
uv run python -m fjordwatch.panel sitio       # genera el panel con los datos de hoy
uv run uvicorn fjordwatch.api:app             # lo sirve junto con la API
```

| Qué | Cómo |
|---|---|
| Pronóstico en cualquier punto de mar | `GET /forecast?lat=-43.9&lon=-73.75&salinity=32` |
| ¿Alcanza este oxígeno? | `GET /oxygen?temperature=15&oxygen=4.5` |
| Revisar un archivo de sensores | `POST /sensors` con un CSV: `time, temperature_c, salinity_psu, oxygen_mg_l` y, si se quiere, `depth_m` |

**Desde un agente de IA.** Fjordwatch es también un servidor [MCP](https://modelcontextprotocol.io): un asistente puede responder «¿tendré problemas de oxígeno esta semana?» con estos mismos números. Solo lee. Agrégalo a tu cliente:

```json
{"mcpServers": {"fjordwatch": {
  "command": "uv",
  "args": ["run", "--directory", "/ruta/a/aquaculture-environmental-forecasting", "python", "-m", "fjordwatch.mcp_server"]
}}}
```

## ¿Qué tan bueno es el pronóstico?

Error absoluto medio en los siete días, en °C, sobre 111 fechas de partida por zona que no se usaron para elegir el modelo (ejecución del 23 de diciembre de 2026):

| Zona | «Igual que hoy» | Fjordwatch | Solo Chronos-3 | Mejora | La banda del 80 % acertó |
|---|---|---|---|---|---|
| Seno de Reloncaví | 0,57 | 0,50 | 0,52 | 12 % | 81 % |
| Quellón, Chiloé | 0,34 | 0,30 | 0,30 | 13 % | 78 % |
| Melinka, Guaitecas | 0,41 | 0,37 | 0,36 | 12 % | 79 % |
| Canales de Aysén | 0,51 | 0,45 | 0,44 | 13 % | 81 % |
| Isla Clarence, Magallanes | 0,30 | 0,27 | 0,28 | 8 % | 78 % |

La mejora frente a suponer que nada cambia es real, pero modesta. Chronos-3, un modelo de IA ya entrenado, igualó aquí a los modelos simples pero no los superó, así que por ahora ninguna zona lo usa. El panel guarda cada pronóstico que publica y lo evalúa cuando llega el dato, junto a «nada cambia» y al pronóstico del propio proveedor.

Cómo funciona:

1. **Datos.** Temperatura superficial media diaria desde enero de 2024, de [Open-Meteo](https://open-meteo.com/en/docs/marine-weather-api), que entrega datos de MeteoFrance y Copernicus Marine.
2. **Modelos.** El ciclo anual más una anomalía que se apaga, un modelo lineal regularizado y, en la tarea diaria, [Chronos-3 mini](https://huggingface.co/amazon/chronos-3-mini), un modelo de series de tiempo ya entrenado que se usa sin entrenamiento adicional. Se usa el mejor en la mitad más antigua de las fechas de prueba, y la más nueva da el error.
3. **Banda.** Conformal: el ancho sale de errores recientes que ese día ya se conocían.
4. **Oxígeno.** Solubilidad de Garcia y Gordon (1992). La necesidad viene de [Remen et al. (2016)](https://doi.org/10.1016/j.aquaculture.2016.07.037): 42 % de saturación a 7 °C y 76 % a 19 °C para comer a su máximo.

## Límites

- **No se ha probado en un centro.** Es apoyo a la decisión, no un instrumento certificado ni consejo veterinario.
- La temperatura es de la **superficie** y de una celda de unos 8 km, con satélite y modelos. Cerca de la costa la precisión es limitada, y los centros miden a 5 y 10 metros.
- **No pronostica el oxígeno del agua**, solo cuánto necesitan los peces. También lo cambian las floraciones, la mezcla y la biomasa.
- La recta entre los dos puntos de oxígeno es un supuesto nuestro. Fuera de 7 a 19 °C el límite queda fijo.
- El servicio gratuito de Open-Meteo es para **uso no comercial**. Una empresa necesita su plan de pago u otra fuente.
- La API no tiene cuentas ni límite de peticiones. Solo escucha en tu computador; ponla detrás de un proxy antes de exponerla.

El archivo de sensores de muestra viene del modelo oceánico de la tesis, no de un sensor. Sus fechas suponen que el reloj de la simulación partió el 1 de enero de 2020.

Pruebas: `uv run pytest`. El código está en `fjordwatch/` y el panel en `web/`. Para volver a generar el video: `python video/montar.py docs/explainer.mp4` (requiere ffmpeg y un navegador Chromium).

# La tesis de 2021

Predicción con aprendizaje profundo de las condiciones del mar en una concesión salmonera de las islas Clarence, entrenada con salidas del modelo CROCO-OCEAN.

![Predicción LSTM de la temperatura del agua 24 horas hacia adelante a partir de las 24 horas previas, en tres ventanas de prueba: entradas, valores reales y predicciones](docs/figures/lstm-24h-forecast.png)

*Modelo LSTM: entran 24 horas de historia y salen 24 predicciones horarias de temperatura (unidades estandarizadas), en tres ventanas de prueba. Figura de `Datos_serie_temporal_TFM.ipynb`. Las horas de prueba estaban también en el entrenamiento: ver [el error encontrado en 2026](#resultados-y-un-error-encontrado-en-2026).*

## Leer o volver a ejecutar los cuadernos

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

Para volver a entrenar los modelos, abre `Datos_serie_temporal_TFM.ipynb` en Colab ([abrir](https://colab.research.google.com/github/Giocrisrai/aquaculture-environmental-forecasting/blob/main/Datos_serie_temporal_TFM.ipynb)) y apunta las rutas `url_*` de la celda «ubicacion de los archivos» a los CSV de `csv_croco_his3feb_mar/`. Los cuadernos se escribieron para Google Colab con Google Drive (2021, TensorFlow 2.x).

## Resultados, y un error encontrado en 2026

> **Las cifras de precisión publicadas no demuestran capacidad de predicción.** El 23 de diciembre de 2026 encontramos que los 30 archivos de «capas de profundidad» son la misma capa repetida 30 veces. El cuaderno de transformación usaba como índice el valor de profundidad (`s_rho_array[capa]`, entre -0,98 y -0,02) en vez del número de capa.

De las 30.690 filas, solo **1.023 son distintas**. La división 70/20/10 se hizo sobre las filas repetidas, así que cada hora del conjunto de prueba estaba también en el de entrenamiento. Los errores del cuaderno y de las tablas 41 a 43 de la memoria miden, entonces, qué tan bien recuerdan los modelos horas que ya habían visto:

| Tarea | Línea base | Mejor modelo, con datos repetidos |
|---|---|---|
| Temperatura del agua, 1 hora adelante | 0,0677 | 0,0148 (LSTM) |
| Las 29 variables, 1 hora adelante | 0,1200 | 0,0311 (LSTM residual) |
| Las 29 variables, 24 horas adelante | 0,1808 | 0,0664 (LSTM) |

Como primera comprobación, se entrenaron un modelo lineal y una red neuronal pequeña con las 1.023 horas distintas, divididas por tiempo. Ninguno superó a las líneas base. La LSTM no se ha reentrenado y el conjunto de prueba es pequeño (56 a 79 ventanas), así que es un indicio y no un resultado definitivo.

El cuaderno ya usa el número de capa. Los CSV, las salidas guardadas en los cuadernos y el PDF de la memoria quedan como estaban en 2021. Para obtener resultados nuevos hace falta el NetCDF original de CROCO, que no está en este repositorio. Para comprobar la repetición: `md5sum csv_croco_his3feb_mar/data_croco_febr_marz_capa_*.csv`.

## Por qué importa

La salmonicultura chilena está obligada a entregar Información Ambiental (INFA) periódica a Sernapesca sobre la condición de la columna de agua y el sedimento de cada concesión. Cuando la temperatura, la salinidad, las corrientes, el oxígeno o las variables biogeoquímicas cruzan ciertos umbrales, se generan **impactos ambientales** y **riesgos operacionales** (mortalidad, prealerta, pérdida de la resolución de calificación ambiental). Anticiparlas con horas o días de ventaja tiene valor económico y regulatorio directo. Este prototipo une un modelo oceanográfico de alta resolución con aprendizaje profundo para predecir esas variables en una concesión real.

## Zona de estudio y datos

- **Sitio:** una concesión marítima en el extremo sur de Chile (**Islas Clarence**, región de Magallanes), con estudio de línea base oceanográfico real.
- **Fuente:** salidas del modelo oceanográfico **CROCO-OCEAN** (Coastal and Regional Ocean COmmunity model) en formato **NetCDF**, para campañas de **verano** e **invierno**, más **batimetría** del sector y la **posición de la jaula** del centro de cultivo.
- **Ingeniería de datos:** transformación de las salidas NetCDF (mallas espacio-temporales por capas de profundidad) a **series temporales en CSV** ancladas al punto de la concesión. La campaña de verano tiene valores horarios de 29 variables. Debía cubrir 30 capas de profundidad, pero los 30 archivos contienen la misma.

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
| `csv_croco_his3feb_mar/` | Series temporales derivadas (CSV) de la campaña de verano, 30 archivos idénticos más el combinado (ver el error de arriba). |
| `TFM_Giocrisrai_Godoy_Bonillo_Deposito_extraordinaria.pdf` | Memoria completa del TFM (metodología, resultados, discusión). |

## Stack

`Python` · `TensorFlow / Keras` · `xarray / netCDF4` · `NumPy` · `Pandas` · `Matplotlib` · `seaborn`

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
