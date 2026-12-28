"""Run the household peak demand study and write results/peaks.json.

Usage:
    python examples/run_study.py SOURCE

SOURCE is the path to LCL_2013_kWh.csv.zip from the Low Carbon London
dataset (Tindemans, 2023, doi:10.4121/fbbe775b-48d8-469f-a39b-b64488bfd6fd.v1).
The data file is not redistributed in this repository.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from peakdemand.data import load_homes
from peakdemand.peaks import (
    group_peaks,
    homes_for_limit,
    load_variance,
    randomise_clocks,
    rusck,
)

GROUP_SIZES = [1, 2, 3, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 500, 1000, 2000]
SEED = 2013
LINE_LIMIT_KW = 100.0


def groups_for(size: int) -> int | None:
    """Number of random groups used at a group size."""
    if size == 1:
        return None
    if size <= 100:
        return 1000
    if size <= 500:
        return 400
    return 150


def summarise_case(power_kw: np.ndarray) -> dict[str, object]:
    """Peak statistics for one set of household profiles."""
    means, p05s, p95s = [], [], []
    for size in GROUP_SIZES:
        peaks = group_peaks(
            power_kw,
            size,
            groups_for(size),
            np.random.default_rng(SEED),
        )
        means.append(float(np.mean(peaks)))
        low, high = np.quantile(peaks, [0.05, 0.95])
        p05s.append(float(low))
        p95s.append(float(high))

    average_profile = power_kw.mean(axis=1, dtype=np.float64)
    all_homes = float(np.max(average_profile))
    return {
        "mean": [round(value, 4) for value in means],
        "p05": [round(value, 4) for value in p05s],
        "p95": [round(value, 4) for value in p95s],
        "all_homes": round(all_homes, 4),
    }


def evening_share(power_kw: np.ndarray, times: pd.DatetimeIndex) -> float:
    """Share of homes whose own yearly peak starts between 17:00 and 20:00."""
    peak_index = np.argmax(power_kw, axis=0)
    start_hour = (times[peak_index] - pd.Timedelta(minutes=30)).hour
    return float(np.mean((start_hour >= 17) & (start_hour < 20)))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", type=Path, help="path to LCL_2013_kWh.csv.zip")
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "results" / "peaks.json",
    )
    args = parser.parse_args()

    started = time.time()
    power_kw, times = load_homes(args.source)
    homes, half_hours = power_kw.shape[1], power_kw.shape[0]
    print(f"loaded {homes} homes, {half_hours} half-hours in {time.time() - started:.1f} s")

    real = summarise_case(power_kw)
    print(f"real case done at {time.time() - started:.1f} s")

    rng_days = np.random.default_rng(SEED + 1)
    random_days = summarise_case(randomise_clocks(power_kw, rng_days, whole_days=True))
    print(f"random-days case done at {time.time() - started:.1f} s")

    rng_clocks = np.random.default_rng(SEED + 2)
    random_clocks = summarise_case(randomise_clocks(power_kw, rng_clocks, whole_days=False))
    print(f"random-clocks case done at {time.time() - started:.1f} s")

    mean_kw = float(power_kw.mean(dtype=np.float64))
    variance_v, variance_c = load_variance(power_kw)
    single_peak = real["mean"][0]
    floor = real["all_homes"]
    rusck_values = [float(rusck(size, single_peak, floor)) for size in GROUP_SIZES]
    measured_homes = homes_for_limit(GROUP_SIZES, real["p95"], LINE_LIMIT_KW)

    average_profile = power_kw.mean(axis=1, dtype=np.float64)
    peak_at = times[int(np.argmax(average_profile))]
    share = evening_share(power_kw, times)

    result = {
        "seed": SEED,
        "homes": int(homes),
        "half_hours": int(half_hours),
        "group_sizes": GROUP_SIZES,
        "real": real,
        "random_days": random_days,
        "random_clocks": random_clocks,
        "mean_kw": round(mean_kw, 4),
        "rusck": [round(value, 4) for value in rusck_values],
        "homes_for_100_kw": int(measured_homes),
        "sizing_100_kw": {
            "by_individual_peaks": int(np.floor(LINE_LIMIT_KW / single_peak)),
            "by_average_load": int(np.floor(LINE_LIMIT_KW / mean_kw)),
            "by_measured_p95": int(measured_homes),
        },
        "variance": {
            "v": round(variance_v, 4),
            "c": round(variance_c, 4),
        },
        "all_homes_peak": {
            "date": peak_at.strftime("%Y-%m-%d"),
            "time": peak_at.strftime("%H:%M"),
            "datetime": peak_at.strftime("%Y-%m-%dT%H:%M:%S"),
            "kw_per_home": round(floor, 4),
        },
        "evening_peak_share": round(share, 4),
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {args.output} in {time.time() - started:.1f} s")


if __name__ == "__main__":
    main()
