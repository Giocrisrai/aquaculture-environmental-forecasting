# Fjordwatch: sea temperature and oxygen warnings for salmon farms

**English** · [Español](README.es.md)

Warm water holds less oxygen, and salmon need more of it. Fjordwatch forecasts sea temperature seven days ahead for farming areas in southern Chile, shows how much oxygen the fish will need, and checks a farm's own sensor file against that need. It began as an MSc thesis in Artificial Intelligence (UNIR, 2021), [kept below](#the-2021-thesis) with its error explained.

[![CI](https://github.com/Giocrisrai/aquaculture-environmental-forecasting/actions/workflows/ci.yml/badge.svg)](https://github.com/Giocrisrai/aquaculture-environmental-forecasting/actions/workflows/ci.yml)
[![Dashboard](https://github.com/Giocrisrai/aquaculture-environmental-forecasting/actions/workflows/dashboard.yml/badge.svg)](https://giocrisrai.github.io/aquaculture-environmental-forecasting/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**[Open the live dashboard](https://giocrisrai.github.io/aquaculture-environmental-forecasting/)**, updated every day. **[Watch the 94-second video](https://giocrisrai.github.io/aquaculture-environmental-forecasting/explainer.mp4)** (1440p, no sound).

![Dashboard for Reloncaví Sound: latest temperature, warmest day ahead, oxygen needed, and a chart of the last 90 days with the seven-day forecast](docs/figures/fjordwatch.jpg)

## Who it is for

Chile's environmental regulator (SMA) began requiring salmon farms to [report oxygen, temperature and salinity in real time](https://www.innovasea.com/insights/chile-mandates-real-time-environmental-monitoring-at-salmon-farms/), at 5 and 10 metres, in 2020. Those sensors say what is happening now. Fjordwatch adds two things: what the temperature may do in the next week, and whether the oxygen you measure is enough at that temperature.

## Use it

You need [uv](https://docs.astral.sh/uv/) or Docker. No account or key.

```bash
git clone https://github.com/Giocrisrai/aquaculture-environmental-forecasting
cd aquaculture-environmental-forecasting
docker compose up --build          # dashboard and API at http://localhost:8000, API docs at /docs
```

Without Docker, on Linux, macOS or Windows:

```bash
uv sync
uv run python -m fjordwatch.panel sitio       # build the dashboard with today's data
uv run uvicorn fjordwatch.api:app             # serve it with the API
```

| What | How |
|---|---|
| Forecast at any sea point | `GET /forecast?lat=-43.9&lon=-73.75&salinity=32` |
| Is this oxygen enough? | `GET /oxygen?temperature=15&oxygen=4.5` |
| Review a sensor file | `POST /sensors` with a CSV: `time, temperature_c, salinity_psu, oxygen_mg_l` and, optionally, `depth_m` |

**From an AI agent.** Fjordwatch is also an [MCP](https://modelcontextprotocol.io) server, so an assistant can answer "will oxygen be a problem at my site this week?" with these same numbers. It only reads. Add it to your client:

```json
{"mcpServers": {"fjordwatch": {
  "command": "uv",
  "args": ["run", "--directory", "/path/to/aquaculture-environmental-forecasting", "python", "-m", "fjordwatch.mcp_server"]
}}}
```

## How good is the forecast?

Mean absolute error over the seven days ahead, in °C, on 111 past start days per area that were not used to choose the model (run of 23 December 2026):

| Area | "Same as today" | Fjordwatch | Chronos-3 alone | Better by | 80% band held |
|---|---|---|---|---|---|
| Reloncaví Sound | 0.57 | 0.50 | 0.52 | 12% | 81% |
| Quellón, Chiloé | 0.34 | 0.30 | 0.30 | 13% | 78% |
| Melinka, Guaitecas | 0.41 | 0.37 | 0.36 | 12% | 79% |
| Aysén channels | 0.51 | 0.45 | 0.44 | 13% | 81% |
| Clarence Island, Magallanes | 0.30 | 0.27 | 0.28 | 8% | 78% |

The gain over assuming no change is real but modest. Chronos-3, a pretrained AI model, matched the simple models here but did not beat them, so no area uses it for now. The dashboard keeps every forecast it publishes and scores it when the value arrives, next to "no change" and the data provider's own forecast.

How it works:

1. **Data.** Daily mean sea surface temperature since January 2024 from [Open-Meteo](https://open-meteo.com/en/docs/marine-weather-api), which serves MeteoFrance and Copernicus Marine data.
2. **Models.** The seasonal cycle plus a fading anomaly, a regularised linear model and, in the daily job, [Chronos-3 mini](https://huggingface.co/amazon/chronos-3-mini), a pretrained time-series model used without extra training. The best on the older half of the test days is used, and the newer half gives the error.
3. **Band.** Conformal: the width comes from recent errors that were already known on that day.
4. **Oxygen.** Solubility from Garcia and Gordon (1992). The need comes from [Remen et al. (2016)](https://doi.org/10.1016/j.aquaculture.2016.07.037): 42% saturation at 7 °C and 76% at 19 °C to eat at their maximum.

## Limits

- **Not tested at a farm.** It is decision support, not a certified instrument or veterinary advice.
- The temperature is for the **surface** and a cell of about 8 km, from satellite and models. Accuracy near the coast is limited, and farms measure at 5 and 10 metres.
- It **does not forecast oxygen in the water**, only how much the fish need. Blooms, mixing and biomass also change it.
- The straight line between the two oxygen points is our assumption. Outside 7 to 19 °C the limit stays fixed.
- Open-Meteo's free service is for **non-commercial use**. A company needs its paid plan or another source.
- The API has no accounts or rate limit. It listens on your computer only; put it behind a proxy before you expose it.

The sample sensor file comes from the thesis' ocean model, not from a sensor. Its dates assume that the simulation clock started on 1 January 2020.

Tests: `uv run pytest`. The code is in `fjordwatch/`, the dashboard in `web/`. To render the video again: `python video/montar.py docs/explainer.mp4` (needs ffmpeg and a Chromium browser).

# The 2021 thesis

Deep-learning forecasts of ocean conditions at a salmon-farming concession in the Clarence Islands, trained on outputs of the CROCO-OCEAN model.

![LSTM forecast of water temperature 24 hours ahead from the previous 24 hours, on three test windows: inputs, true values and predictions](docs/figures/lstm-24h-forecast.png)

*LSTM model: 24 hours of history in, 24 hourly temperature predictions out (standardized units), on three test windows. Figure from `Datos_serie_temporal_TFM.ipynb`. The test hours were also in the training data: see [the error found in 2026](#results-and-an-error-found-in-2026).*

## Read or re-run the notebooks

The notebooks are stored with their outputs, so you can read every figure and metric on GitHub without running anything. To explore the derived time series locally (needs [uv](https://docs.astral.sh/uv/)):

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

This prints `(30690, 30)` and summary statistics for temperature, salinity and dissolved oxygen in the summer campaign.

To re-run the models, open `Datos_serie_temporal_TFM.ipynb` in Colab ([open](https://colab.research.google.com/github/Giocrisrai/aquaculture-environmental-forecasting/blob/main/Datos_serie_temporal_TFM.ipynb)) and point the `url_*` paths in the "ubicacion de los archivos" cell at the CSVs in `csv_croco_his3feb_mar/`. The notebooks were written for Google Colab with Google Drive (2021, TensorFlow 2.x).

## Results, and an error found in 2026

> **The published accuracy figures are not valid evidence of forecasting skill.** On 23 December 2026 the 30 "depth layer" files were found to be the same layer repeated 30 times. The transformation notebook indexed the arrays with the depth value (`s_rho_array[capa]`, between -0.98 and -0.02) instead of the layer number.

Of the 30,690 rows, only **1,023 are distinct**. The 70/20/10 split was made on the repeated rows, so every hour of the test split was also in the training split. The errors in the notebook and in Tables 41–43 of the thesis therefore measure how well the models recall hours they had already seen:

| Task | Baseline | Best model, on repeated data |
|---|---|---|
| Water temperature, 1 hour ahead | 0.0677 | 0.0148 (LSTM) |
| All 29 variables, 1 hour ahead | 0.1200 | 0.0311 (residual LSTM) |
| All 29 variables, 24 hours ahead | 0.1808 | 0.0664 (LSTM) |

As a first check, a linear model and a small neural network were trained on the 1,023 distinct hours, split by time. Neither beat the simple baselines. The LSTM has not been retrained, and the test split is small (56 to 79 windows), so this is an indication and not a final result.

The notebook now uses the layer number. The CSV files, the outputs stored in the notebooks and the thesis PDF are kept as they were in 2021. New results need the original CROCO NetCDF file, which is not in this repository. To check the repetition yourself: `md5sum csv_croco_his3feb_mar/data_croco_febr_marz_capa_*.csv`.

## Why it matters

Chilean salmon farms must report environmental information (INFA) on the water column and sediment of each concession to the regulator, Sernapesca. When temperature, salinity, currents, oxygen or biogeochemical variables cross certain thresholds, they cause environmental impact and operational risk (mortality, early alerts, loss of environmental approval). Anticipating them hours or days ahead has direct economic and regulatory value. This prototype couples a high-resolution ocean model with deep learning to forecast those variables at a real concession.

## Study area and data

- **Site:** a maritime concession in the far south of Chile (**Clarence Islands**, Magallanes region), with a real oceanographic baseline study.
- **Source:** **CROCO-OCEAN** (Coastal and Regional Ocean COmmunity model) outputs in **NetCDF** for **summer** and **winter** campaigns, plus **bathymetry** of the area and the **position of the farm's net pen**.
- **Data engineering:** conversion of the NetCDF outputs (space-time grids by depth layer) into **CSV time series** anchored to the concession point. The summer campaign has hourly values for 29 variables. It was meant to cover 30 depth layers, but all 30 files hold the same one.

## Approach

A systematic comparison of neural-network families on time-series forecasting:

| Architecture | Role in the study |
|---|---|
| **DNN** (dense) | Baseline without explicit temporal structure |
| **CNN** (convolutional) | Captures local patterns in the time window |
| **RNN** (recurrent, LSTM) | Models sequential temporal dependence |

Each is compared against naive baselines (repeat the last value, repeat the previous day) and a linear model.

## Repository contents

| File | Description |
|---|---|
| `Transformacion_data_croco_tfm.ipynb` | Data engineering: reads the CROCO-OCEAN NetCDF, extracts each depth layer and builds the CSV time series. |
| `analisis_de_datos_proyecto_croco_inteligencia_artificial.ipynb` | Data exploration, bathymetry and domain mask. |
| `Datos_serie_temporal_TFM.ipynb` | Consolidated time series, model training and the results above. |
| `csv_croco_his3feb_mar/` | Derived time series (CSV) from the summer campaign, 30 identical files plus the combined file (see the error above). |
| `TFM_Giocrisrai_Godoy_Bonillo_Deposito_extraordinaria.pdf` | Full thesis (method, results, discussion), in Spanish. |

## Stack

`Python` · `TensorFlow / Keras` · `xarray / netCDF4` · `NumPy` · `Pandas` · `Matplotlib` · `seaborn`

## Citation

```
Godoy Bonillo, G. (2021). Prototipo experimental de IA para modelos biogeoquímicos
e hidrodinámicos oceanográficos en centros de cultivo para la predicción de variables
e impacto ambiental. Trabajo Fin de Máster, Máster Universitario en Inteligencia
Artificial, Universidad Internacional de La Rioja (UNIR).
```

## License

MIT, see [`LICENSE`](LICENSE). The derived oceanographic data are included for academic use and reproducibility.

---

*Author: **Giocrisrai Godoy Bonillo**, AI Engineer. AI engineering for regulated industries (aquaculture, marine environment, manufacturing). [github.com/Giocrisrai](https://github.com/Giocrisrai) · [giocrisrai.com](https://giocrisrai.com)*
