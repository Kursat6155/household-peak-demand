"""Write the anonymous one-week sample used by the browser simulation.

500 homes drawn at random, 14 to 20 January 2013 (336 half-hours), as average power in watts.
Household labels are dropped and the order is random. File layout: unsigned 16-bit little-endian,
home after home.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

HOMES = 500
FIRST_READING = "2013-01-14 00:30"
HALF_HOURS = 336


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", type=Path, help="path to LCL_2013_kWh.csv.zip")
    parser.add_argument("--output", type=Path, default=Path("web/week.bin"))
    args = parser.parse_args()

    from peakdemand.data import load_homes

    power_kw, times = load_homes(args.source)
    start = int(np.flatnonzero(times == pd.Timestamp(FIRST_READING))[0])
    chosen = np.random.default_rng(2013).choice(power_kw.shape[1], HOMES, replace=False)
    week = power_kw[start : start + HALF_HOURS, chosen].T
    np.rint(week * 1000.0).astype("<u2").tofile(args.output)


if __name__ == "__main__":
    main()
