#!/usr/bin/env python3
"""PingMe sync helper (self-maintained mode).

Upstream ZenmoFeiShi/Qx PingMe.js is no longer available (HTTP 404), and
pingme-surge.js is now directly maintained in this repository with callpin
deduplication, exact single-encoding MD5 signing, 24h boundary check-in retry,
and Loon/Surge notification flush fixes.

This script intentionally preserves the locally maintained pingme-surge.js
instead of overwriting it from upstream.
"""
from pathlib import Path

DEST = Path(__file__).with_name("pingme-surge.js")


def main():
    if not DEST.exists():
        raise SystemExit(f"Missing maintained script: {DEST}")
    print("PingMe script is self-maintained locally; skipping upstream overwrite.")


if __name__ == "__main__":
    main()
