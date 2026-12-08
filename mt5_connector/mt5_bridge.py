"""
LomsTrade AI — Optional Read-Only MetaTrader 5 Comparison Connector (Windows)
---------------------------------------------------------------------------
STRICT RULE: Analysis & price comparison ONLY.
This script NEVER places, modifies, or closes orders, and NEVER reads account balances/credentials.
"""

import os
import time
import sys
from datetime import datetime, timezone
import requests

try:
    import MetaTrader5 as mt5
except ImportError:
    print("MetaTrader5 package missing. Install via: pip install -r requirements.txt")
    sys.exit(1)

SERVER_URL = os.getenv("LOMSTRADE_SERVER_URL", "http://localhost:3000").rstrip("/")
MT5_SECRET = os.getenv("MT5_BRIDGE_SECRET", "")
BROKER_TZ = os.getenv("MT5_BROKER_TZ", "UTC+2/EET")

SYMBOL_MAP = {
    "XAUUSD": os.getenv("MT5_SYM_XAUUSD", "XAUUSD"),
    "BTCUSD": os.getenv("MT5_SYM_BTCUSD", "BTCUSD"),
    "EURUSD": os.getenv("MT5_SYM_EURUSD", "EURUSD"),
}

TF_MAP = {
    "M1": mt5.TIMEFRAME_M1,
    "M5": mt5.TIMEFRAME_M5,
    "M15": mt5.TIMEFRAME_M15,
    "H1": mt5.TIMEFRAME_H1,
    "H4": mt5.TIMEFRAME_H4,
    "D1": mt5.TIMEFRAME_D1,
    "W1": mt5.TIMEFRAME_W1,
}


def main():
    if not mt5.initialize():
        print(f"MT5 initialize() failed: {mt5.last_error()}")
        sys.exit(1)

    print(f"[LomsTrade MT5 Bridge] Connected to MetaTrader 5 terminal (READ-ONLY).")
    print(f"[LomsTrade MT5 Bridge] Pushing OHLC comparison snapshots to {SERVER_URL}/api/mt5/candles")

    headers = {"Content-Type": "application/json"}
    if MT5_SECRET:
        headers["x-mt5-secret"] = MT5_SECRET

    try:
        while True:
            payload = []
            now_utc = int(datetime.now(timezone.utc).timestamp())
            for app_sym, mt5_sym in SYMBOL_MAP.items():
                mt5.symbol_select(mt5_sym, True)
                for tf_name, tf_const in TF_MAP.items():
                    rates = mt5.copy_rates_from_pos(mt5_sym, tf_const, 0, 2)
                    if rates is None or len(rates) == 0:
                        continue
                    for idx, bar in enumerate(rates):
                        is_closed = idx < len(rates) - 1
                        payload.append({
                            "symbol": app_sym,
                            "timeframe": tf_name,
                            "time": int(bar["time"]),
                            "open": float(bar["open"]),
                            "high": float(bar["high"]),
                            "low": float(bar["low"]),
                            "close": float(bar["close"]),
                            "volume": float(bar["tick_volume"]),
                            "brokerTimezone": BROKER_TZ,
                            "isClosed": is_closed,
                        })

            if payload:
                try:
                    resp = requests.post(
                        f"{SERVER_URL}/api/mt5/candles",
                        json={"candles": payload},
                        headers=headers,
                        timeout=8,
                    )
                    print(f"[{datetime.now().strftime('%H:%M:%S')}] Synced {len(payload)} MT5 bars -> HTTP {resp.status_code}")
                except Exception as exc:
                    print(f"Push error: {exc}")

            time.sleep(15)
    except KeyboardInterrupt:
        print("Stopping MT5 Bridge.")
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
