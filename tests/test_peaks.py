"""Tests for the peak, clock and variance calculations on synthetic data."""

from __future__ import annotations

import numpy as np
import pytest

from peakdemand.peaks import (
    group_peaks,
    homes_for_limit,
    load_variance,
    randomise_clocks,
    rusck,
)


def test_identical_homes_do_not_depend_on_size() -> None:
    base = np.array([1.0, 3.0, 2.0, 1.0, 0.5], dtype=np.float32)
    power = np.tile(base[:, None], (1, 8))
    expected = 3.0

    singles = group_peaks(power, 1, None, np.random.default_rng(0))
    assert np.allclose(singles, expected)

    for size in (2, 3, 5, 8):
        peaks = group_peaks(power, size, 20, np.random.default_rng(1))
        assert peaks.shape == (20,)
        assert np.allclose(peaks, expected)


def test_two_opposite_homes_hand_value() -> None:
    power = np.array(
        [
            [0.0, 4.0],
            [4.0, 0.0],
            [0.0, 4.0],
            [4.0, 0.0],
        ]
    )
    # Average series is [2, 2, 2, 2], so the group peak per home is 2 kW.
    peaks = group_peaks(power, 2, 5, np.random.default_rng(0))
    assert np.allclose(peaks, 2.0)

    singles = group_peaks(power, 1, None, np.random.default_rng(0))
    assert np.allclose(singles, [4.0, 4.0])

    total_power = power.sum(axis=1)
    assert np.max(total_power) == 4.0  # sum of the two individual peaks is 8 kW
    assert np.sum(power.max(axis=0)) == 8.0


def test_group_peaks_validation() -> None:
    power = np.ones((4, 3))
    rng = np.random.default_rng(0)
    with pytest.raises(ValueError):
        group_peaks(np.ones(4), 1, 1, rng)
    with pytest.raises(ValueError):
        group_peaks(power, 0, 1, rng)
    with pytest.raises(ValueError):
        group_peaks(power, 4, 1, rng)
    with pytest.raises(ValueError):
        group_peaks(power, 2, 0, rng)
    with pytest.raises(ValueError):
        group_peaks(power, 2, None, rng)
    with pytest.raises(TypeError):
        group_peaks(power, 2, 1, 0)  # type: ignore[arg-type]


def test_randomise_clocks_preserves_energy_and_peak() -> None:
    rng = np.random.default_rng(3)
    power = (rng.gamma(shape=2.0, scale=1.0, size=(96, 5)) + 0.1).astype(np.float32)

    shifted = randomise_clocks(power, np.random.default_rng(4))
    assert shifted.shape == power.shape
    assert np.isfinite(shifted).all()
    assert np.allclose(shifted.sum(axis=0), power.sum(axis=0), rtol=1e-6)
    assert np.array_equal(shifted.max(axis=0), power.max(axis=0))
    for j in range(power.shape[1]):
        assert np.array_equal(np.sort(shifted[:, j]), np.sort(power[:, j]))


def test_randomise_clocks_whole_days_keeps_time_of_day() -> None:
    rng = np.random.default_rng(5)
    power = (rng.gamma(shape=2.0, scale=1.0, size=(96, 5)) + 0.1).astype(np.float32)

    whole = randomise_clocks(power, np.random.default_rng(6), whole_days=True)
    assert whole.shape == power.shape
    assert np.allclose(whole.sum(axis=0), power.sum(axis=0), rtol=1e-6)
    assert np.array_equal(whole.max(axis=0), power.max(axis=0))

    original_daily = power.reshape(2, 48, 5)
    shifted_daily = whole.reshape(2, 48, 5)
    # Each half-hour of the day keeps its multiset of values across days.
    for half_hour in range(48):
        for home in range(5):
            assert np.array_equal(
                np.sort(shifted_daily[:, half_hour, home]),
                np.sort(original_daily[:, half_hour, home]),
            )
    assert np.allclose(shifted_daily.mean(axis=0), original_daily.mean(axis=0))

    with pytest.raises(ValueError):
        randomise_clocks(np.ones((4, 2)), np.random.default_rng(0), whole_days=True)


def test_rusck_formula_and_limits() -> None:
    assert rusck(1, 4.0, 1.0) == pytest.approx(4.0)
    assert rusck(4, 4.0, 1.0) == pytest.approx(2.5)
    assert rusck(9, 5.0, 2.0) == pytest.approx(3.0)
    assert rusck(1_000_000, 4.0, 1.0) == pytest.approx(1.003, abs=1e-3)
    values = rusck([1, 4], 4.0, 1.0)
    assert np.allclose(values, [4.0, 2.5])

    with pytest.raises(ValueError):
        rusck(0, 4.0, 1.0)
    with pytest.raises(ValueError):
        rusck(2, 0.5, 1.0)


def test_homes_for_limit_hand_case() -> None:
    sizes = [1, 2, 5, 10]
    p95 = [4.0, 2.9, 2.0, 1.5]  # total peaks: 4, 5.8, 10, 15 kW
    assert homes_for_limit(sizes, p95, 10.0) == 5
    assert homes_for_limit(sizes, p95, 7.3) == 3  # 2 + 3 * (7.3 - 5.8) / 4.2 = 3.07
    assert homes_for_limit(sizes, p95, 12.5) == 7  # halfway between 5 and 10 homes
    assert homes_for_limit(sizes, p95, 3.9) == 0
    assert homes_for_limit(sizes, p95, 100.0) == 10

    with pytest.raises(ValueError):
        homes_for_limit([1, 2], [1.0], 10.0)
    with pytest.raises(ValueError):
        homes_for_limit([2, 1], [1.0, 0.5], 10.0)
    with pytest.raises(ValueError):
        homes_for_limit([1, 2], [1.0, 0.5], 0.0)


def test_variance_law_matches_direct_calculation() -> None:
    rng = np.random.default_rng(11)
    half_hours, homes = 500, 4
    common = rng.normal(0.0, 1.0, size=(half_hours, 1))
    individual = rng.normal(0.0, 0.7, size=(half_hours, homes))
    power = 2.0 + 1.5 * common + individual

    v, c = load_variance(power)

    centered = power - power.mean(axis=0)
    covariance = centered.T @ centered / half_hours
    v_direct = float(np.mean(np.diag(covariance)))
    c_direct = float(
        (covariance.sum() - np.trace(covariance)) / (homes * (homes - 1))
    )
    assert v == pytest.approx(v_direct, rel=1e-12, abs=1e-12)
    assert c == pytest.approx(c_direct, rel=1e-12, abs=1e-12)

    # N = 2: enumerate all six pairs directly.
    pair_vars = [
        np.var(power[:, [i, j]].mean(axis=1))
        for i in range(homes)
        for j in range(i + 1, homes)
    ]
    assert np.mean(pair_vars) == pytest.approx(c + (v - c) / 2, rel=1e-12)

    # N = all homes: the law is exact.
    all_var = np.var(power.mean(axis=1))
    assert all_var == pytest.approx(c + (v - c) / homes, rel=1e-12)

    # N = 1: predicted variance is the mean home variance.
    assert v == pytest.approx(c + (v - c) / 1, rel=1e-12)

    with pytest.raises(ValueError):
        load_variance(np.ones((10, 1)))
    with pytest.raises(ValueError):
        load_variance(np.ones(10))


def test_group_peaks_all_homes_matches_average_peak() -> None:
    rng = np.random.default_rng(12)
    power = rng.gamma(2.0, 0.5, size=(48, 6))
    peaks = group_peaks(power, 6, 4, rng)
    expected = float(np.max(power.mean(axis=1)))
    assert np.allclose(peaks, expected)
