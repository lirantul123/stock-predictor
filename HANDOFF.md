# Stock Predictor — Handoff / Next Goals

Repo: https://github.com/lirantul123/stock-predictor (main). Stack: FastAPI+PyTorch backend, React+Vite+TS frontend, TradingView Lightweight Charts.

## What's done (recent commits)
- Trendlines: actually render (SVG overlay), persist per symbol (localStorage), erase tool. (23da2c5)
- Forecast history: persist forecasts (expires_at bug fixed), expected-vs-actual scoring, /api prefix fix, camelCase. (35404a7)
- Enhanced LSTM: bidirectional + temporal attention, log-return targets, MC Dropout uncertainty. (ad3a6bf)
- Incompatible old checkpoints now treated as untrained. (5044d6e)
- README updated. (9a48d6e)
- Practice Trading tab: random symbol/time, long/short, reveal bars, P&L, SL/TP price lines on chart, click-to-set levels. (cd2d5ab, aef190f, 3a70e09)

## What we want to achieve next
1. Price alerts ("target alarm"): click a price on the chart → create an alert (above/below/crossing), browser Notification + in-app toast + header badge. Needs decision on default direction (auto by click vs current price) and proximity pre-alert. Background alarms need service worker + push (separate).
2. Persist trendlines to DB (currently localStorage only).
3. Price alerts persistence + CRUD endpoints (price_alerts table).
4. More professional practice chart: true drag of SL/TP handles, R:R visualization, position sizing, trade history/journal.
5. Retrain all symbols with new model (only AAPL done).
6. Fundamentals panel: backend /api/fundamentals/{symbol} endpoint + wire FundamentalsPanel into Dashboard (component referenced but not created).
7. Market hours service (backend/app/services/market_hours.py) — referenced but may need creation.

## Open decisions
- Price alert direction default + proximity pre-alert (ask user).
- Whether practice trading should save a trade journal.

## Run
Backend: cd backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
Frontend: cd frontend && npm run dev  (http://127.0.0.1:5173)
