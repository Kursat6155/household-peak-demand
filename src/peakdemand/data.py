"""Load the Low Carbon London half-hourly smart meter data."""

from __future__ import annotations

import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

MIN_ENERGY_KWH = 100.0
MAX_MISSING_FRACTION = 0.001
HALF_HOUR = pd.Timedelta(minutes=30)
MISSING_TOKENS = {"", "nan", "null", "none", "na"}


def _open_csv(path: Path):
    """Return a binary text stream for a zipped or plain CSV file."""
    if not path.exists():
        raise FileNotFoundError(f"data file not found: {path}")
    if path.is_dir():
        raise ValueError(f"data path is a directory, not a file: {path}")

    if path.suffix.lower() == ".zip":
        try:
            archive = zipfile.ZipFile(path)
        except zipfile.BadZipFile as exc:
            raise ValueError(f"not a valid zip archive: {path}") from exc
        names = [name for name in archive.namelist() if name.lower().endswith(".csv")]
        if len(names) != 1:
            archive.close()
            raise ValueError(
                f"expected exactly one CSV file in {path}, found {len(names)}"
            )
        return archive, archive.open(names[0], "r")
    return None, path.open("rb")


def _read_frame(path: Path) -> pd.DataFrame:
    archive, stream = _open_csv(path)
    try:
        try:
            frame = pd.read_csv(stream, index_col=0)
        except pd.errors.EmptyDataError as exc:
            raise ValueError(f"file is empty: {path}") from exc
        except pd.errors.ParserError as exc:
            raise ValueError(f"could not parse CSV file {path}: {exc}") from exc
    finally:
        stream.close()
        if archive is not None:
            archive.close()

    if frame.shape[0] == 0 or frame.shape[1] == 0:
        raise ValueError(f"file has no data rows or household columns: {path}")

    index = pd.to_datetime(frame.index, errors="coerce", format="mixed")
    if index.isna().any():
        raise ValueError(f"first column must contain valid date-times: {path}")
    if not index.is_monotonic_increasing or not index.is_unique:
        raise ValueError(f"date-times must be unique and strictly increasing: {path}")
    if len(index) > 1:
        gaps = index[1:] - index[:-1]
        if not (gaps == HALF_HOUR).all():
            raise ValueError(f"date-times must be half-hourly in regular order: {path}")

    clean = frame.copy()
    for column in clean.columns:
        raw = clean[column]
        if not pd.api.types.is_numeric_dtype(raw):
            token = raw.astype(str).str.strip().str.lower()
            numeric = pd.to_numeric(token.where(~token.isin(MISSING_TOKENS)), errors="coerce")
            bad = numeric.isna() & ~token.isin(MISSING_TOKENS) & raw.notna()
            if bad.any():
                raise ValueError(
                    f"non-numeric reading in column {column!r}: {path}"
                )
            clean[column] = numeric
        else:
            clean[column] = pd.to_numeric(raw, errors="coerce")
    clean = clean.astype(np.float32)
    clean.index = pd.DatetimeIndex(index)
    return clean


def load_homes(path: str | Path) -> tuple[np.ndarray, pd.DatetimeIndex]:
    """Load household demand as average power in kW.

    The CSV has a date-time column (end of each half-hour, GMT) and one column
    per household with readings in kWh per half-hour. Readings are multiplied
    by two to give average power in kW. Homes with more than 0.1 % missing
    readings or less than 100 kWh in the year are dropped. Remaining gaps are
    filled by linear interpolation.

    Returns
    -------
    power_kw : numpy.ndarray
        Float32 array of shape (half_hours, homes) in kW.
    times : pandas.DatetimeIndex
        Reading timestamps (end of each half-hour), length half_hours.
    """
    frame = _read_frame(Path(path))

    values_kwh = frame.to_numpy(dtype=np.float32, copy=True)
    missing = np.isnan(values_kwh)
    missing_fraction = missing.mean(axis=0)
    annual_kwh = np.nansum(values_kwh, axis=0)

    keep = (missing_fraction <= MAX_MISSING_FRACTION) & (annual_kwh >= MIN_ENERGY_KWH)
    if not keep.any():
        raise ValueError("no household passes the missing-data and annual-energy filters")

    kept = pd.DataFrame(
        values_kwh[:, keep],
        index=frame.index,
        columns=[str(c) for c in frame.columns[keep]],
    )
    filled = kept.interpolate(method="linear", limit_direction="both")
    power_kw = (filled.to_numpy(dtype=np.float32) * 2.0).astype(np.float32, copy=False)
    return power_kw, pd.DatetimeIndex(frame.index)
