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
]


@router.get("/random")
async def random_scenario(symbol: Optional[str] = Query(None)):
    """A random replay scenario: a symbol plus daily bars and a cutoff index.

    The client hides every bar after `cutoff` so the user can decide long/short
    without knowing the outcome, then reveals bars one at a time.
    """
    chosen = (symbol or random.choice(PRACTICE_SYMBOLS)).upper()
    try:
        points = await yfinance.get_daily_adjusted(chosen, range_="2y")
    except Exception as e:
        logger.error("Practice history failed", symbol=chosen, error=str(e))
        points = []

    if not points or len(points) < 60:
        # Fall back to a symbol that has data.
        for candidate in PRACTICE_SYMBOLS:
            if candidate == chosen:
                continue
            try:
                points = await yfinance.get_daily_adjusted(candidate, range_="2y")
                chosen = candidate
                if points and len(points) >= 60:
                    break
            except Exception:
                continue

    if not points or len(points) < 60:
        return {"symbol": chosen, "history": [], "cutoff": 0}

    # Cutoff lands in the middle 40% so there is both context and a future.
    lo = int(len(points) * 0.30)
    hi = int(len(points) * 0.70)
    cutoff = random.randint(lo, hi)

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
    return {"symbol": chosen, "history": history, "cutoff": cutoff}
