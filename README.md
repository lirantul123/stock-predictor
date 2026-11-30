# Stock Predictor

A professional stock prediction platform combining LSTM deep learning with technical analysis indicators.

## Architecture

- **Frontend**: React + TypeScript + Vite + Tailwind CSS + TradingView Lightweight Charts
- **Backend**: FastAPI + Python + SQLAlchemy + Socket.io + PyTorch
- **Data**: Yahoo Finance via yfinance (no API key or daily request limit)
- **ML**: LSTM neural networks + ensemble with technical indicators
- **Real-time**: WebSocket for live price updates
- **Deployment**: Docker Compose (local development)

## Features

- 📈 **Professional Charts** - TradingView Lightweight Charts with candlesticks, volume, indicators
- ✏️ **Drawing Tools** - Trendlines, rays, horizontals/verticals, erase; persisted per symbol
- 🤖 **ML Predictions** - Per-symbol LSTM with bidirectional layers + temporal attention
- 📊 **Technical Indicators** - RSI, MACD, Bollinger Bands, SMA/EMA, Stochastic, ATR, ADX, OBV
- 🎯 **Ensemble Signals** - Combined ML + technical analysis with agreement scoring
- 📜 **Forecast History** - Past forecasts scored against the actual close (expected vs actual)
- ⚡ **Real-time Updates** - WebSocket live price feeds
- 👁️ **Watchlist** - Persistent localStorage watchlist
- 🌙 **Dark/Light Theme** - System-aware with manual toggle

## Practice Trading

A separate **Practice Trading** tab (top of the page) for TA practice with no real
money: a random symbol and a random point in its history are loaded, the future
is hidden, and you choose **Long** or **Short**. Reveal bars one at a time (or
all at once) and the panel shows your entry, the current price and your P&L %,
ending with a Win/Loss/Flat verdict. No login required.

---

## Quick Start

### Prerequisites

- Docker & Docker Compose
- No market-data API key required (Yahoo Finance via yfinance)

### Development

**Option A — Docker (all services):**

```bash
cd stock-predictor
cp backend/.env.example backend/.env
docker-compose up --build
```

**Option B — Local (no Docker, two terminals):**

```bash
# Terminal 1 — backend on :8000
cd backend
cp .env.example .env        # first time only
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2 — frontend on :5173
cd frontend
npm install                 # first time only
npm run dev
```

The Vite dev server proxies `/api` and `/ws` to `localhost:8000`, so no extra
env vars are needed. Open http://localhost:5173

```bash
# Frontend: http://localhost:5173
# Backend API: http://localhost:8000
# API Docs: http://localhost:8000/docs
# WebSocket: ws://localhost:8000/ws
```

> Redis is optional for local dev. Without it `/health` reports `degraded` and
> the app falls back to in-process caching; price data and predictions still work.

### Train Models

Train models so the ML predictions panel works for a symbol. A symbol without a
trained model shows an **Untrained** badge in the watchlist and add-symbol modal;
train it to enable LSTM forecasts.

Any symbol available in the app's **Popular** list (or any Yahoo Finance ticker)
can be trained. The default training set is:

`AAPL, MSFT, GOOGL, AMZN, TSLA, NVDA, META, NFLX, AMD, TTWO`

**Popular symbols you can train** (symbol — company):

| Technology & Semis | Communication & Media | Consumer | Financials | Healthcare | Other |
|---|---|---|---|---|---|
| AAPL — Apple Inc. | GOOGL — Alphabet Inc. | AMZN — Amazon.com, Inc. | JPM — JPMorgan Chase & Co. | JNJ — Johnson & Johnson | BA — Boeing Co. |
| MSFT — Microsoft Corporation | META — Meta Platforms, Inc. | TSLA — Tesla, Inc. | V — Visa Inc. | LLY — Eli Lilly and Co. | CAT — Caterpillar Inc. |
| NVDA — NVIDIA Corporation | NFLX — Netflix, Inc. | WMT — Walmart Inc. | MA — Mastercard Inc. | UNH — UnitedHealth Group Inc. | GE — General Electric Co. |
| AMD — Advanced Micro Devices, Inc. | DIS — Walt Disney Co. | COST — Costco Wholesale Corp. | BAC — Bank of America Corp. | MRK — Merck & Co., Inc. | F — Ford Motor Co. |
| INTC — Intel Corporation | SPOT — Spotify Technology S.A. | PG — Procter & Gamble Co. | GS — Goldman Sachs Group, Inc. | PFE — Pfizer Inc. | SBUX — Starbucks Corp. |
| AVGO — Broadcom Inc. | TM — Toyota Motor Corp. | KO — Coca-Cola Co. | MS — Morgan Stanley | ABBV — AbbVie Inc. | MCD — McDonald's Corp. |
| ORCL — Oracle Corporation | SONY — Sony Group Corp. | PEP — PepsiCo, Inc. | | TMO — Thermo Fisher Scientific Inc. | NKE — Nike, Inc. |
| CRM — Salesforce, Inc. | SAP — SAP SE | HD — Home Depot, Inc. | | | LOW — Lowe's Companies, Inc. |
| ADBE — Adobe Inc. | | XOM — Exxon Mobil Corp. | | | |
| CSCO — Cisco Systems, Inc. | | CVX — Chevron Corp. | | | |
| QCOM — Qualcomm Inc. | | BABA — Alibaba Group Holding Ltd. | | | |
| TXN — Texas Instruments Inc. | | TSM — Taiwan Semiconductor Manufacturing Co. | | | |
| AMAT — Applied Materials, Inc. | | NVO — Novo Nordisk A/S | | | |
| MU — Micron Technology, Inc. | | | | | |
| IBM — International Business Machines Corp. | | | | | |
| DELL — Dell Technologies Inc. | | | | | |
| SMCI — Super Micro Computer, Inc. | | | | | |
| ARM — Arm Holdings plc | | | | | |
| PLTR — Palantir Technologies Inc. | | | | | |
| TTWO — Take-Two Interactive Software, Inc. | | | | | |
| EA — Electronic Arts Inc. | | | | | |
| RBLX — Roblox Corporation | | | | | |
| UBER — Uber Technologies, Inc. | | | | | |
| ABNB — Airbnb, Inc. | | | | | |
| SHOP — Shopify Inc. | | | | | |
| COIN — Coinbase Global, Inc. | | | | | |
| HOOD — Robinhood Markets, Inc. | | | | | |
| SOFI — SoFi Technologies, Inc. | | | | | |

**Train all default symbols:**

```bash
# Docker
docker-compose exec backend python scripts/train_models.py

# Local (from backend/, with the venv active)
python scripts/train_models.py
```

**Train specific symbols:**

```bash
# Docker
docker-compose exec backend python scripts/train_models.py AAPL MSFT TTWO

# Local
python scripts/train_models.py AAPL MSFT TTWO
```

**Train a single symbol:**

```bash
docker-compose exec backend python scripts/train_models.py NVDA
```

**Train via the API** (trains one symbol on demand, ~1–2 min):

```bash
curl -X POST http://localhost:8000/api/predictions/AAPL/train
```

**List trained models:**

```bash
curl http://localhost:8000/api/predictions/models/list
```

Models are stored in `ml-artifacts/` (one `.pth`, `.pkl`, and `.json` per symbol).
Re-run training any time to refresh a model with recent data.

## Project Structure

```
stock-predictor/
├── docker-compose.yml
├── frontend/                 # React + Vite + TypeScript
│   ├── src/
│   │   ├── components/       # Chart, Indicators, Predictions, Header, Dashboard
│   │   ├── hooks/            # useMarketData, useWebSocket
│   │   ├── services/         # api.ts, websocket.ts
│   │   ├── stores/           # Zustand state management
│   │   ├── types/            # TypeScript interfaces
│   │   └── utils/            # Helpers
│   └── Dockerfile
├── backend/                  # FastAPI + Python
│   ├── app/
│   │   ├── api/              # Routes + WebSocket
│   │   ├── services/         # Yahoo Finance, Indicators, Predictions
│   │   ├── ml/               # LSTM models, training
│   │   ├── models/           # SQLAlchemy models
│   │   ├── schemas/          # Pydantic schemas
│   │   └── db/               # Database session
│   ├── scripts/              # Training scripts
│   └── Dockerfile
└── ml-artifacts/             # Trained model weights (gitignored)
```

## API Endpoints

### Market Data
- `GET /api/symbols/search?q={query}` - Search symbols
- `GET /api/symbols/popular` - Popular symbols
- `GET /api/symbols/{symbol}/quote` - Real-time quote
- `GET /api/symbols/{symbol}/history?timeframe=1Y` - Price history
- `GET /api/symbols/{symbol}/indicators?interval=daily` - Technical indicators

### Predictions
- `GET /api/predictions/{symbol}?horizon=5` - Ensemble prediction
- `POST /api/predictions/{symbol}/train` - Train model
- `GET /api/predictions/models/list` - List trained models
- `GET /api/predictions/{symbol}/history` - Past forecasts scored vs actual
- `PATCH /api/predictions/{symbol}/{id}` - Annotate a forecast (note, expected direction)

### Watchlist
- `GET /api/watchlist` - Get watchlist
- `POST /api/watchlist` - Add symbol
- `DELETE /api/watchlist/{symbol}` - Remove symbol

### WebSocket Events
- `subscribe_price` / `unsubscribe_price` - Real-time quotes
- `subscribe_indicators` / `unsubscribe_indicators` - Indicator updates
- `subscribe_predictions` / `unsubscribe_predictions` - Prediction updates

## Technical Indicators (Pure Python)

All indicators implemented without TA-Lib dependency:

- **RSI (14)** - Relative Strength Index
- **MACD (12,26,9)** - Moving Average Convergence Divergence
- **Bollinger Bands (20,2)** - Volatility bands
- **SMA/EMA** - Simple/Exponential Moving Averages (20, 50, 200)
- **Stochastic (14,3)** - Momentum oscillator
- **ATR (14)** - Average True Range
- **ADX (14)** - Average Directional Index
- **OBV** - On-Balance Volume

## ML Model

- **Architecture**: Bidirectional 2-layer LSTM (128 hidden) with temporal
  attention → Dense(64) → Dense(32) → Dense(5)
- **Input**: 30 days × 20 features (OHLCV + 15 technical indicators)
- **Targets**: 5-day log returns (more stable and symmetric than simple returns)
- **Uncertainty**: MC Dropout (20 stochastic forward passes) produces empirical
  confidence bands instead of a fixed heuristic
- **Training**: 80/20 split, Adam, MSE loss, gradient clipping, early stopping,
  ReduceLROnPlateau
- **Ensemble**: ML signal (from the final day's direction) combined with a
  technical signal (RSI/MACD/SMA rules); agreement scored strong/moderate/
  weak/conflict
- **Extrapolation**: horizons beyond 5 days continue with the last predicted
  return damped by 0.5 per step
- **Trading days**: forecasts land on real sessions (weekends skipped)

### Forecast history

Each prediction is persisted with its baseline price, so past forecasts can be
scored against the close that actually printed. The **Forecast history** panel
shows an **Expected vs actual** block per run (Pending while the target date is
still ahead).

## Configuration

Key settings in `backend/app/config.py`:

- `market_data_provider`: yfinance (configured in `backend/app/config.py`)
- `sequence_length`: 30 days
- `prediction_horizon_default`: 5 days
- `model_retrain_schedule`: Weekly (Sunday 2 AM)

## License

MIT