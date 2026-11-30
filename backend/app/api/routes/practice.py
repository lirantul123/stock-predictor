import random
from fastapi import APIRouter, Query
from typing import List, Optional
from app.services.market_data import yfinance
import structlog

logger = structlog.get_logger()
router = APIRouter(prefix="/practice", tags=["practice"])

# Symbols with enough daily history to make a good replay.
PRACTICE_SYMBOLS = [
    "AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "NVDA", "META", "NFLX",
    "AMD", "TTWO", "JPM", "V", "WMT", "COST", "HD",
    "GC=F", "BTC-USD", "ETH-USD", "EURUSD=X", "SPY", "QQQ",
]

# interval -> Yahoo range that supports it
INTERVAL_RANGES = {"5m": "60d", "15m": "60d", "1h": "730d", "1d": "2y", "1wk": "10y"}


async def _fetch(symbol: str, interval: str):
    range_ = INTERVAL_RANGES[interval]
    if interval == "1d":
        return await yfinance.get_daily_adjusted(symbol, range_=range_)
    return await yfinance.get_intraday(symbol, interval=interval, range_=range_)


@router.get("/random")
async def random_scenario(
    symbol: Optional[str] = Query(None),
    interval: str = Query("1d"),
    at: Optional[int] = Query(None, description="ms timestamp to place the cutoff at"),
):
    """A random replay scenario: a symbol plus daily bars and a cutoff index.

    The client hides every bar after `cutoff` so the user can decide long/short
    without knowing the outcome, then reveals bars one at a time.
    """
    if interval not in INTERVAL_RANGES:
        interval = "1d"
    chosen = (symbol or random.choice(PRACTICE_SYMBOLS)).upper()
    try:
        points = await _fetch(chosen, interval)
    except Exception as e:
        logger.error("Practice history failed", symbol=chosen, error=str(e))
        points = []

    if not points or len(points) < 60:
        # Fall back to a symbol that has data.
        for candidate in PRACTICE_SYMBOLS:
            if candidate == chosen:
                continue
            try:
                points = await _fetch(candidate, interval)
                chosen = candidate
                if points and len(points) >= 60:
                    break
            except Exception:
                continue

    if not points or len(points) < 60:
        return {"symbol": chosen, "interval": interval, "history": [], "cutoff": 0}

    # Cutoff lands in the middle 40% so there is both context and a future.
    lo = int(len(points) * 0.30)
    hi = int(len(points) * 0.70)
    cutoff = random.randint(lo, hi)
    if at is not None:
        # Keep the replay clock when switching timeframe.
        cutoff = max(1, sum(1 for p in points if p.timestamp <= at))

    history = [
        {
            "timestamp": p.timestamp,
            "open": p.open,
            "high": p.high,
            "low": p.low,
            "close": p.close,
            "volume": p.volume,
        }
        for p in points
    ]
    return {"symbol": chosen, "interval": interval, "history": history, "cutoff": cutoff}
