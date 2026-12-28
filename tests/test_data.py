"""Tests for peakdemand.data using a small synthetic zip in tmp_path."""

from __future__ import annotations

import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from peakdemand.data import load_homes


def _times(rows: int) -> pd.DatetimeIndex:
    start = pd.Timestamp("2013-01-01 00:30:00")
    return pd.date_range(start, periods=rows, freq="30min")


def _write_zip(path: Path, frame: pd.DataFrame, member: str = "LCL_2013.csv") -> Path:
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(member, frame.to_csv())
    return path


def _synthetic_frame() -> pd.DataFrame:
    rows = 2000
    values = np.full((rows, 5), 0.2, dtype=float)
    values[0, 0] = 0.5  # h1: units check at row 0, 0.5 kWh -> 1.0 kW

    values[:, 1] = 0.2  # h2: one missing reading -> keep, interpolate
    values[8, 1] = 0.2
    values[9, 1] = 0.2
    values[10, 1] = np.nan
    values[11, 1] = 0.6
    values[12, 1] = 0.6

    values[:, 2] = 0.2  # h3: 3 missing out of 2000 = 0.15 % -> drop
    values[0:3, 2] = np.nan

    values[:, 3] = 0.01  # h4: 20 kWh per year -> drop

    values[:, 4] = 0.3  # h5: 2 missing = 0.10 % -> keep
    values[100, 4] = np.nan
    values[101, 4] = np.nan

    return pd.DataFrame(values, index=_times(rows), columns=list("abcde"))


def test_loader_units_filters_and_gap_filling(tmp_path: Path) -> None:
    frame = _synthetic_frame()
    path = _write_zip(tmp_path / "synthetic.zip", frame)

    power, times = load_homes(path)

    assert power.shape == (2000, 3)
    assert isinstance(times, pd.DatetimeIndex)
    assert len(times) == 2000
    assert times[0] == pd.Timestamp("2013-01-01 00:30:00")
    assert np.isclose(power[0, 0], 1.0)
    assert np.isclose(power[1, 0], 0.4)
    assert np.isclose(power[0, 1], 0.4)
    assert np.isclose(power[10, 1], 0.8)  # (0.2 + 0.6) / 2 * 2
    assert np.isclose(power[100, 2], 0.6)
    assert np.isclose(power[101, 2], 0.6)
    assert np.allclose(power[:, 2], 0.6)
    assert np.isfinite(power).all()


def test_loader_accepts_plain_csv(tmp_path: Path) -> None:
    frame = _synthetic_frame()
    path = tmp_path / "plain.csv"
    frame.to_csv(path)
    power, times = load_homes(path)
    assert power.shape == (2000, 3)
    assert len(times) == 2000


def test_loader_errors(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        load_homes(tmp_path / "missing.csv.zip")

    with pytest.raises(ValueError):
        load_homes(tmp_path)

    bad_zip = tmp_path / "bad.zip"
    bad_zip.write_bytes(b"not a zip")
    with pytest.raises(ValueError):
        load_homes(bad_zip)

    no_csv = tmp_path / "nocsv.zip"
    with zipfile.ZipFile(no_csv, "w") as archive:
        archive.writestr("readme.txt", "no table here")
    with pytest.raises(ValueError):
        load_homes(no_csv)

    empty = tmp_path / "empty.csv"
    empty.write_text("", encoding="utf-8")
    with pytest.raises(ValueError):
        load_homes(empty)

    header_only = tmp_path / "header.zip"
    _write_zip(header_only, pd.DataFrame(columns=["h1", "h2"]))
    with pytest.raises(ValueError):
        load_homes(header_only)

    non_numeric = pd.DataFrame(
        [[0.2, "oops"], [0.2, 0.3], [0.2, 0.3], [0.2, 0.3]],
        index=_times(4),
        columns=["h1", "h2"],
    )
    with pytest.raises(ValueError):
        load_homes(_write_zip(tmp_path / "nonnumeric.zip", non_numeric))

    duplicate = pd.DataFrame(
        [[0.2, 0.3], [0.2, 0.3], [0.2, 0.3]],
        index=pd.DatetimeIndex(
            ["2013-01-01 00:30", "2013-01-01 00:30", "2013-01-01 01:00"]
        ),
        columns=["h1", "h2"],
    )
    with pytest.raises(ValueError):
        load_homes(_write_zip(tmp_path / "duplicate.zip", duplicate))

    irregular = pd.DataFrame(
        [[0.2, 0.3], [0.2, 0.3], [0.2, 0.3]],
        index=pd.DatetimeIndex(
            ["2013-01-01 00:30", "2013-01-01 01:30", "2013-01-01 02:00"]
        ),
        columns=["h1", "h2"],
    )
    with pytest.raises(ValueError):
        load_homes(_write_zip(tmp_path / "irregular.zip", irregular))

    bad_dates = pd.DataFrame(
        [[0.2, 0.3], [0.2, 0.3]],
        index=pd.Index(["not-a-date", "2013-01-01 01:00"]),
        columns=["h1", "h2"],
    )
    with pytest.raises(ValueError):
        load_homes(_write_zip(tmp_path / "baddates.zip", bad_dates))
