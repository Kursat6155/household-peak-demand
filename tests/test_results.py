"""Consistency checks for results/peaks.json and the README table."""

from __future__ import annotations

import json
import math
import re
from datetime import datetime
from pathlib import Path

import numpy as np
import pytest

from peakdemand.peaks import homes_for_limit

ROOT = Path(__file__).resolve().parents[1]
DATA = json.loads((ROOT / "results" / "peaks.json").read_text(encoding="utf-8"))
README = (ROOT / "README.md").read_text(encoding="utf-8")


def test_results_schema_and_cases() -> None:
    assert DATA["homes"] == 3676
    assert DATA["half_hours"] == 17520
    assert DATA["group_sizes"] == [
        1,
        2,
        3,
        5,
        10,
        20,
        30,
        50,
        75,
        100,
        150,
        200,
        300,
        500,
        1000,
        2000,
    ]
    sizes = len(DATA["group_sizes"])
    for name in ("real", "random_days", "random_clocks"):
        case = DATA[name]
        for key in ("mean", "p05", "p95"):
            assert len(case[key]) == sizes
            assert all(math.isfinite(value) and value > 0 for value in case[key])
        assert math.isfinite(case["all_homes"]) and case["all_homes"] > 0

    assert set(DATA["variance"]) == {"v", "c"}
    assert DATA["variance"]["v"] > 0
    assert DATA["variance"]["c"] > 0
    assert DATA["variance"]["c"] < DATA["variance"]["v"]


def test_results_consistency() -> None:
    sizes = np.asarray(DATA["group_sizes"], dtype=float)
    for name in ("real", "random_days", "random_clocks"):
        case = DATA[name]
        mean = np.asarray(case["mean"])
        p05 = np.asarray(case["p05"])
        p95 = np.asarray(case["p95"])
        assert np.all(np.diff(mean) < 0), f"{name} mean must fall with size"
        assert np.all(p05 <= p95 + 1e-12)
        assert np.all(p05 <= mean + 1e-12)
        assert np.all(mean <= p95 + 1e-12)
        assert case["all_homes"] < np.min(mean), f"{name} all_homes must be below means"

    real = DATA["real"]
    p95 = np.asarray(real["p95"])
    assert DATA["homes_for_100_kw"] == homes_for_limit(sizes, p95, 100.0) == 80
    assert DATA["homes_for_100_kw"] == DATA["sizing_100_kw"]["by_measured_p95"]
    assert DATA["sizing_100_kw"]["by_individual_peaks"] == 22
    assert DATA["sizing_100_kw"]["by_average_load"] == 232

    assert len(DATA["rusck"]) == len(sizes)
    # Rusck values in JSON use the measured single-home peak and all-home floor.
    single = DATA["real"]["mean"][0]
    floor = DATA["real"]["all_homes"]
    predicted = floor + (single - floor) / np.sqrt(sizes)
    assert np.allclose(DATA["rusck"], predicted, atol=1e-3)

    peak = DATA["all_homes_peak"]
    parsed = datetime.fromisoformat(peak["datetime"])
    assert parsed.strftime("%Y-%m-%d") == peak["date"]
    assert parsed.strftime("%H:%M") == peak["time"]
    assert parsed.year == 2013
    assert peak["kw_per_home"] == real["all_homes"]
    assert 0.0 <= DATA["evening_peak_share"] <= 1.0


def test_readme_table_matches_rounded_json() -> None:
    match = re.search(r"<!-- table-start -->(.*?)<!-- table-end -->", README, re.DOTALL)
    assert match is not None
    rows = {}
    for line in match.group(1).strip().splitlines():
        line = line.strip()
        if not line.startswith("|"):
            continue
        cells = [cell.strip() for cell in line.strip("|").split("|")]
        if not cells or set(cells[0]) <= {"-", ":"} or cells[0] == "Homes in group":
            continue
        rows[cells[0]] = cells[1:]

    sizes = DATA["group_sizes"]
    index = {size: i for i, size in enumerate(sizes)}
    for size in (1, 10, 50, 100, 500):
        row = rows[str(size)]
        i = index[size]
        assert row == [
            f"{round(DATA['real']['mean'][i], 2):.2f}",
            f"{round(DATA['random_clocks']['mean'][i], 2):.2f}",
            f"{round(DATA['rusck'][i], 2):.2f}",
        ]

    all_row = rows["all (3,676)"]
    floor = DATA["real"]["all_homes"]
    single = DATA["real"]["mean"][0]
    rusck_all = floor + (single - floor) / np.sqrt(DATA["homes"])
    assert all_row == [
        f"{round(DATA['real']['all_homes'], 2):.2f}",
        f"{round(DATA['random_clocks']['all_homes'], 2):.2f}",
        f"{round(rusck_all, 2):.2f}",
    ]
    assert "homes_for_100_kw" in DATA
    assert "about 80 homes" in README
    assert "0.97 kW" in README
    assert "4.47 kW" in README


@pytest.mark.parametrize("value", [0.43, 0.4608, 0.6720, 0.9704])
def test_why_values_are_present(value: float) -> None:
    expected = f"{round(value, 2):.2f}"
    assert expected in README


def test_browser_page_shows_the_same_results() -> None:
    page = json.loads((ROOT / "web" / "results.json").read_text(encoding="utf-8"))
    assert page == DATA
