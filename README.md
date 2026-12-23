# AI for environmental forecasting at aquaculture sites

**English** · [Español](README.es.md)

Deep-learning forecasts of ocean conditions (temperature, salinity, currents, oxygen and biogeochemistry) at a real salmon-farming concession in southern Chile, trained on outputs of the CROCO-OCEAN ocean model. For aquaculture and environmental-monitoring teams who want early warning of adverse conditions. MSc in Artificial Intelligence thesis (UNIR, 2021).

[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3670A0?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![TensorFlow](https://img.shields.io/badge/TensorFlow-FF6F00?style=flat-square&logo=tensorflow&logoColor=white)](https://www.tensorflow.org/)
[![Open the main notebook in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/Giocrisrai/aquaculture-environmental-forecasting/blob/main/Datos_serie_temporal_TFM.ipynb)

![LSTM forecast of water temperature 24 hours ahead from the previous 24 hours, on three test windows: inputs, true values and predictions](docs/figures/lstm-24h-forecast.png)

*LSTM model: 24 hours of history in, 24 hourly temperature predictions out (standardized units), on three test windows. Figure from `Datos_serie_temporal_TFM.ipynb`. The test hours were also in the training data: see [the error found in 2026](#results-and-an-error-found-in-2026).*

## Quickstart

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

To re-run the models, open `Datos_serie_temporal_TFM.ipynb` in Colab (badge above) and point the `url_*` paths in the "ubicacion de los archivos" cell at the CSVs in `csv_croco_his3feb_mar/`. The notebooks were written for Google Colab with Google Drive (2021, TensorFlow 2.x).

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

## From research to application

This prototype is the methodological seed of an environmental-intelligence product for aquaculture: ingesting ocean models and sensors, forecasting risk variables, and early warning aligned with the environmental reporting the regulator requires.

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
