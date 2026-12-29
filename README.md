# Household Peak Demand: How Many Homes Smooth an Electricity Peak

A tested Python analysis of half-hourly London smart-meter data that measures how peak demand per home falls as homes share a connection.

[![CI](https://github.com/Kursat6155/household-peak-demand/actions/workflows/ci.yml/badge.svg)](https://github.com/Kursat6155/household-peak-demand/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-blue.svg)](https://www.python.org/)

About 50 homes do most of the work. Measured on 3,676 London homes over 2013, the yearly peak falls from 4.47 kW for a
single home to 1.14 kW per home in a group of 50. All 3,676 homes together still need 0.97 kW each, because they share the same evenings.

If every home kept its own habits but ran on its own random clock, that last figure would be 0.46 kW.

![Peak demand per home versus group size](docs/img/peak_per_home.png)

### [▶ Run the live simulation](https://kursat6155.github.io/household-peak-demand/)

## Why

If you size a cable or a transformer, you add up the homes on it and ask how much of
their peak is likely to happen at the same time. Diversity helps: a single home can
draw 4.47 kW at its yearly peak, but the average of many homes peaks much lower. The
useful question is where that help runs out, and what sets the floor.

The figure shows the answer for half-hourly smart meter data. The real mean falls
quickly and then flattens near 0.97 kW per home. Randomising each home's clock, which
keeps every home's own load pattern but breaks its time of day, drops the all-home
peak to 0.46 kW. The average load is 0.43 kW. The gap between 0.43 and 0.97 kW is
the shared part of demand that does not average away.

**Prerequisites.** Python 3.10 or newer and basic familiarity with NumPy arrays.
**Reading path:** read this page and the Quickstart first, then the hand example and
equations in [docs/METHOD.md](docs/METHOD.md), then reproduce the study on the open
data with the steps below.

## What the data say

Mean group peak in kW per home for random groups of London homes in 2013:

<!-- table-start -->
| Homes in group | Real homes | Random clocks | Rusck formula |
| ---: | ---: | ---: | ---: |
| 1 | 4.47 | 4.47 | 4.47 |
| 10 | 1.66 | 1.42 | 2.08 |
| 50 | 1.14 | 0.80 | 1.47 |
| 100 | 1.06 | 0.67 | 1.32 |
| 500 | 0.98 | 0.53 | 1.13 |
| all (3,676) | 0.97 | 0.46 | 1.03 |
<!-- table-end -->

The "all" row reports the peak of the all-home average for the real and random-clock
cases, and Rusck's formula evaluated at 3,676 homes. The real all-home peak occurred
on 2013-01-20 at 18:30 GMT (the end of a half-hour reading). 29.5 % of homes reached
their own yearly peak in a half-hour starting between 17:00 and 20:00. Groups differ
a lot when they are small: the 5–95 % band runs from 1.70 to 8.92 kW at one home and
from 0.95 to 1.00 kW at 2,000 homes. All numbers come from `results/peaks.json`.

## Why it stops falling

![Why the peak stops falling](docs/img/why_it_stops.png)

The bars build the all-home peak in steps:

1. **Average load, 0.43 kW per home.** Energy used over the year divided by time.
2. **Random clocks, 0.46 kW.** Each home is shifted around the year by its own random
   time offset. Every home keeps its energy and own peak, but homes no longer share
   the evening. The all-home peak falls almost to the average load.
3. **Same clock, random days, 0.67 kW.** Each home is shifted by whole days, so it
   keeps its daily shape but not its calendar days. The shared evening returns; the
   peak is still below the real value.
4. **Real homes, 0.97 kW.** Homes share the evening, the weekday and the season. The
   highest half-hour fell on a Sunday evening in January. The study has no weather data,
   so it does not separate cold from other shared causes.

A short formula shows the same floor in the ups and downs over the year. Averaged over
random groups of N homes, the variance in time of the demand per home is `c + (v - c) / N`.
Here `v = 0.2676` kW² is the mean variance of one home and `c = 0.0228` kW² the mean
covariance between two homes. The first term does not shrink with N: however many homes
you add, the standard deviation stays at 0.15 kW or more. Independent homes would have
`c = 0`. The formula describes the spread, not the yearly maximum, which has no such
simple law.
[docs/METHOD.md](docs/METHOD.md) gives the equations, a three-home hand example and
the caveats of Rusck's formula.

## What it means for sizing

For a 100 kW line, three simple rules give very different home counts:

- **Add individual peaks:** `floor(100 / 4.47) = 22` homes. This ignores coincidence.
- **Use average load:** `floor(100 / 0.43) = 232` homes. This ignores peaks.
- **Use the measured peak:** about 80 homes. In 95 of 100 random groups of that size the
  *total* yearly peak stays at or below 100 kW (interpolated between 75 homes, 94 kW, and
  100 homes, 121 kW).

These are illustrations from one year of data, not design advice. Transformer
ratings, power factor, non-domestic loads and network constraints are not modelled.

## Checks

- The test suite uses synthetic data in small zip files: units, filters, gap filling,
  loader errors, identical homes, two opposite hand-written loads, clock shifts,
  the variance law, Rusck limits, line sizing and README/JSON consistency.
- Identical homes keep the same group peak at every group size. Two homes with
  opposite loads average to a flat hand-computed value.
- Random clock shifts preserve each home's energy and own yearly peak. Whole-day
  shifts preserve its time-of-day profile.
- The variance law matches direct calculation on correlated synthetic homes and is
  exact when the group contains all homes.
- On the real data, mean peak falls strictly with group size, `p05 <= mean <= p95`,
  and the all-home peak is below every group mean.
- Rusck's formula with the measured all-home peak as floor overestimates the real mean
  above one home: 2.08 vs 1.66 kW at 10 homes and 1.32 vs 1.06 kW at 100 homes.

## Limits

- London, 2013, 3,676 homes after filtering; one year only.
- Households took part in a trial and were on a flat "Std" tariff.
- Half-hour averages hide short peaks, such as a kettle or a motor start.
- The data have no labels for electric cars or heat pumps. Both can change the size and
  the timing of the peak, so do not carry these numbers over to homes that have them.
- Random groups are not neighbours on one street and do not share a local transformer.
- Transformer ratings, cable thermal limits and power factor are not modelled.

## Install

```bash
pip install git+https://github.com/Kursat6155/household-peak-demand
```

For the figures and development tools, install the optional extras from a clone:

```bash
pip install -e ".[dev,plot]"
```

## Quickstart

This synthetic example runs with the installed package and needs no data download:

```python
import numpy as np
from peakdemand import group_peaks, load_variance

rng = np.random.default_rng(7)
half_hours = 48
profile = 0.4 + 1.6 * np.exp(-0.5 * ((np.arange(half_hours) - 38) / 4) ** 2)
noise = rng.gamma(shape=2.0, scale=0.3, size=(half_hours, 12))
power_kw = profile[:, None] * (1.0 + 0.5 * noise)

peak4 = group_peaks(power_kw, size=4, groups=200, rng=rng)
v, c = load_variance(power_kw)
print(f"mean peak per home: {peak4.mean():.2f} kW")
print(f"variance v={v:.3f}, covariance c={c:.3f}")
```

## Reproduce the study

Download `LCL_2013_kWh.csv.zip` from the dataset DOI,
<https://doi.org/10.4121/fbbe775b-48d8-469f-a39b-b64488bfd6fd.v1>, then run from the
repository root:

```bash
pip install -e ".[dev,plot]"
python examples/run_study.py /path/to/LCL_2013_kWh.csv.zip
python examples/make_figures.py
```

The study reads the zip directly (it is never unpacked to disk), caches nothing in
the repository, and writes `results/peaks.json` in about 15 seconds. The figures are
written to `docs/img/`. The data file is not committed; `*.zip` and `data/` are in
`.gitignore`.

## Related

- [power-systems-notebooks](https://github.com/Kursat6155/power-systems-notebooks): load flow, market prices and reliability from first principles.
- [italy-load-forecasting](https://github.com/Kursat6155/italy-load-forecasting): day-ahead forecasting of a whole country's demand.

## Related simulations

- [Central Limit Theorem](https://eigenarium.com/en/sim/central-limit/): why averages of many independent quantities become smoother. Homes share the same evenings, so part of the peak stays.

[Eigenarium](https://eigenarium.com/en/) is my free, open collection of interactive science simulations.

## Data licence and attribution

The Low Carbon London smart meter data are licensed CC BY 4.0 and derived from UK
Power Networks data. This repository uses the refactored version by S. Tindemans,
Low Carbon London smart meter data (refactored), 4TU.ResearchData, 2023,
doi:10.4121/fbbe775b-48d8-469f-a39b-b64488bfd6fd.v1.

Method sources: S. Rusck, "The simultaneous demand in distribution network supplying
domestic consumers", ASEA Journal 29, 1956, pp. 59–61; and "Improved Peak Load
Estimation from Single and Multiple Consumer Categories", CIRED 2020 Berlin Workshop,
<https://research.chalmers.se/en/publication/532547>, which states Rusck's
independence assumption and that adding correlation improves the fit.

This repository does not claim a new method. It measures the effect on open data and
lets the reader try it.

## Citation

```bibtex
@software{deniz_household_peak_demand,
  author  = {Deniz, Kürşat},
  title   = {household-peak-demand},
  year    = {2026},
  version = {0.1.0},
  url     = {https://github.com/Kursat6155/household-peak-demand}
}
```

See also `CITATION.cff`.

## Contributing

Contributions are welcome; please read [CONTRIBUTING.md](CONTRIBUTING.md) and run
`ruff check .` and `pytest -q` before opening a pull request.

## Project structure

```text
src/peakdemand/         package: data loading, peaks, variance, sizing
examples/               run_study.py, make_figures.py
results/peaks.json      study output used by the figures and tests
docs/METHOD.md          hand example, equations, validation and limits
docs/img/               generated figures
tools/export_week.py    one-week sample exporter for the browser demo
web/                    browser simulation
tests/                  synthetic pytest suite
tests_web/              browser test suite
```

## Author

Kürşat Deniz — [GitHub](https://github.com/Kursat6155) ·
[website](https://kursatdeniz.me)
