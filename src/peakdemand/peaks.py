"""Peak, coincidence and variance calculations for groups of homes."""

from __future__ import annotations

import numpy as np

HALF_HOURS_PER_DAY = 48


def _check_power(power_kw: np.ndarray, min_homes: int = 1) -> np.ndarray:
    """Check a (half-hours, homes) array and return it as float32."""
    arr = np.asarray(power_kw, dtype=np.float32)
    if arr.ndim != 2:
        raise ValueError("power_kw must be a 2-D array of shape (half_hours, homes)")
    if arr.shape[0] < 1:
        raise ValueError("power_kw must contain at least one half-hour")
    if arr.shape[1] < min_homes:
        raise ValueError(f"power_kw must contain at least {min_homes} home(s)")
    return arr


def _check_rng(rng: np.random.Generator) -> np.random.Generator:
    if not isinstance(rng, np.random.Generator):
        raise TypeError("rng must be a numpy.random.Generator")
    return rng


def group_peaks(
    power_kw: np.ndarray,
    size: int,
    groups: int | None,
    rng: np.random.Generator,
) -> np.ndarray:
    """Yearly peak demand per home for random groups of homes.

    Each group is drawn without replacement from all homes; groups may share
    homes. A group's demand per home is the mean of its members' demand, so the
    returned value is in kW per home. With ``size=1`` and ``groups=None`` every
    home is used once and the individual peaks are returned.

    Matrix products are computed in batches, which keeps 1000 groups fast on
    realistic data sizes.
    """
    arr = _check_power(power_kw)
    rng = _check_rng(rng)
    homes = arr.shape[1]

    if not isinstance(size, (int, np.integer)) or isinstance(size, bool):
        raise TypeError("size must be an integer")
    size = int(size)
    if size < 1 or size > homes:
        raise ValueError(f"size must be between 1 and {homes}")

    if groups is None:
        if size != 1:
            raise ValueError("groups is required when size > 1")
        return np.max(arr, axis=0).astype(np.float64)

    if not isinstance(groups, (int, np.integer)) or isinstance(groups, bool):
        raise TypeError("groups must be an integer or None")
    groups = int(groups)
    if groups < 1:
        raise ValueError("groups must be at least 1")

    if size == homes:
        peak = float(np.max(arr.mean(axis=1, dtype=np.float64)))
        return np.full(groups, peak, dtype=np.float64)

    out = np.empty(groups, dtype=np.float64)
    batch = 500
    inverse = np.float32(1.0 / size)
    for start in range(0, groups, batch):
        count = min(batch, groups - start)
        if size == 1:
            chosen = rng.integers(0, homes, size=(1, count))
        else:
            keys = rng.random((homes, count), dtype=np.float32)
            chosen = np.argpartition(keys, size - 1, axis=0)[:size]
        weights = np.zeros((homes, count), dtype=np.float32)
        weights[chosen, np.arange(count)[None, :]] = inverse
        totals = arr @ weights
        out[start : start + count] = np.max(totals, axis=0)
    return out


def randomise_clocks(
    power_kw: np.ndarray,
    rng: np.random.Generator,
    whole_days: bool = False,
) -> np.ndarray:
    """Shift each home's series by its own random offset around the year.

    With ``whole_days=True`` each offset is a whole number of days, so every
    home keeps its time-of-day profile. Otherwise offsets are whole half-hours.
    The shift is circular, so each home keeps its total energy and own peak.
    """
    arr = _check_power(power_kw)
    rng = _check_rng(rng)
    half_hours, homes = arr.shape

    if whole_days:
        if half_hours < HALF_HOURS_PER_DAY or half_hours % HALF_HOURS_PER_DAY != 0:
            raise ValueError("whole_days requires a whole number of days of 48 half-hours")
        days = half_hours // HALF_HOURS_PER_DAY
        offsets = HALF_HOURS_PER_DAY * rng.integers(0, days, size=homes)
    else:
        offsets = rng.integers(0, half_hours, size=homes)

    shifted = np.empty_like(arr)
    for j in range(homes):
        shifted[:, j] = np.roll(arr[:, j], int(offsets[j]))
    return shifted


def rusck(size: float | np.ndarray, single_peak: float, floor: float) -> float | np.ndarray:
    """Rusck's diversity formula: floor + (single_peak - floor) / sqrt(size)."""
    sizes = np.asarray(size, dtype=np.float64)
    if np.any(sizes <= 0):
        raise ValueError("size must be positive")
    if not np.isfinite(single_peak) or not np.isfinite(floor):
        raise ValueError("single_peak and floor must be finite")
    if single_peak < floor:
        raise ValueError("single_peak must be at least floor")
    result = floor + (single_peak - floor) / np.sqrt(sizes)
    if sizes.ndim == 0:
        return float(result)
    return result


def homes_for_limit(
    sizes: np.ndarray | list[int],
    p95_per_home: np.ndarray | list[float],
    limit_kw: float,
) -> int:
    """Largest group size whose 95th-percentile total peak stays within a limit.

    ``p95_per_home`` is the 95th percentile of group demand per home in kW;
    the group's total peak is ``size * p95_per_home``. Between two measured
    sizes the total is interpolated linearly and the result rounded down.
    Returns 0 if even the smallest size exceeds the limit, and the largest
    measured size if nothing exceeds it.
    """
    sizes_arr = np.asarray(sizes, dtype=np.float64)
    p95_arr = np.asarray(p95_per_home, dtype=np.float64)
    if sizes_arr.ndim != 1 or sizes_arr.shape != p95_arr.shape or sizes_arr.size == 0:
        raise ValueError("sizes and p95_per_home must be non-empty 1-D arrays of equal length")
    if np.any(sizes_arr <= 0) or np.any(np.diff(sizes_arr) <= 0):
        raise ValueError("sizes must be positive and strictly increasing")
    if np.any(p95_arr < 0):
        raise ValueError("p95_per_home must be non-negative")
    if not np.isfinite(limit_kw) or limit_kw <= 0:
        raise ValueError("limit_kw must be a positive finite number")
    totals = sizes_arr * p95_arr
    ok = np.flatnonzero(totals <= limit_kw)
    if ok.size == 0:
        return 0
    last = int(ok[-1])
    if last == sizes_arr.size - 1:
        return int(sizes_arr[last])
    share = (limit_kw - totals[last]) / (totals[last + 1] - totals[last])
    return int(sizes_arr[last] + share * (sizes_arr[last + 1] - sizes_arr[last]))


def load_variance(power_kw: np.ndarray) -> tuple[float, float]:
    """Mean variance v and mean covariance c between homes.

    Variances and covariances are taken over time (population convention).
    For a random group of size N the variance of its demand per home is
    ``c + (v - c) / N``; for N equal to all homes this is exact.
    """
    if not isinstance(power_kw, np.ndarray):
        arr = np.asarray(power_kw)
    else:
        arr = power_kw
    if arr.ndim != 2:
        raise ValueError("power_kw must be a 2-D array of shape (half_hours, homes)")
    if arr.shape[0] < 1:
        raise ValueError("power_kw must contain at least one half-hour")
    if arr.shape[1] < 2:
        raise ValueError("power_kw must contain at least 2 homes")
    half_hours, homes = arr.shape

    means = arr.mean(axis=0, dtype=np.float64)
    total = 0.0
    block = 256
    for start in range(0, homes, block):
        stop = min(start + block, homes)
        deviation = arr[:, start:stop].astype(np.float64) - means[start:stop]
        total += float(np.sum(deviation * deviation))
    v = total / (half_hours * homes)

    average = arr.mean(axis=1, dtype=np.float64)
    var_average = float(np.var(average))
    c = (homes * var_average - v) / (homes - 1)
    return float(v), float(c)
