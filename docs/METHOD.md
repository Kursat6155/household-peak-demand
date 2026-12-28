# Method

This note explains the idea with a small hand example, then the variance law, the
yearly-maximum problem, the three study cases, Rusck's formula, validation and limits.
It assumes basic probability and NumPy arrays; no power-system background is needed.

## 1. The idea in plain words: a three-home example

Take three homes and four half-hours of average demand in kW:

| Home | 00:00 | 00:30 | 01:00 | 01:30 | Own yearly peak |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 0 | 0 | 4 | 0 | 4 kW |
| B | 0 | 0 | 2 | 0 | 2 kW |
| C | 0 | 2 | 0 | 0 | 2 kW |

The individual peaks add to 4 + 2 + 2 = 8 kW. All three homes together have total
demand `0, 2, 6, 0` kW, so their group peak is 6 kW, or `6 / 3 = 2 kW` per home.
The **coincidence factor** is the group total peak divided by the sum of individual
peaks: `6 / 8 = 0.75`. Homes A and B peak together in the third interval; home C peaks
earlier. Their peaks only partly coincide.

The average load per home over the four intervals is
`(0 + 2/3 + 2 + 0) / 4 = 0.667 kW`, well below the group peak of 2 kW per home.
For comparison, the three possible pairs have total peaks of 6 kW (A+B),
4 kW (A+C) and 2 kW (B+C) in the same window, or 3.0, 2.0 and 1.0 kW per home.
A peak per home is not a fixed property of the group size; it depends on which
homes share the group and when their peaks fall.

## 2. The variance law

Let `x_j(t)` be home `j`'s demand at half-hour `t`. For a random group `S` of `N`
homes, the demand per home is the group average:

$$y_S(t) = \frac{1}{N} \sum_{j \in S} x_j(t).$$

Taking the time variance and averaging over random groups without replacement gives

$$\mathrm{Var}_t(y_S) = \frac{1}{N^2} \left( \sum_{j \in S} \mathrm{Var}_t(x_j) + \sum_{j \ne k \in S} \mathrm{Cov}_t(x_j, x_k) \right) = c + \frac{v - c}{N}.$$

One line of derivation: a random home enters the group with probability `N / n`,
and each pair enters with probability `N (N - 1) / (n (n - 1))`; collecting those
terms gives `v / N + (N - 1) c / N`, where `v` is the mean home variance over time
and `c` is the mean pairwise covariance over time. The law holds for the average over
all possible groups of size `N`; a single group scatters around it, except when `N = n`
and only one group exists. The code computes `v` and `c` directly with the
population variance over time. On the study data, `v = 0.2676 kW²` and
`c = 0.0228 kW²`: the floor `c` is about 8.5 % of `v`, and it is what stops the
variance from falling to zero.

The covariance is over **time**: two homes can both be high in the evening, and they can
both be high in winter. Both effects enter `c`.

## 3. Why a yearly maximum is not a mean

If the homes were independent, `c` would be zero. The variance of the group average would
fall as `v / N`, its standard deviation as `1 / sqrt(N)`, and by the central limit theorem
its distribution would approach a bell curve around the average load. That is a statement
about the spread. It is not a statement about the yearly peak.

The yearly peak is the maximum of 17,520 correlated half-hour values. The maximum
depends on the tail of the distribution and on how long high values persist, not
only on the variance at one instant. Even for independent homes, the expected
maximum of a group average does not fall exactly as `1 / sqrt(N)`; for correlated
homes with a shared evening profile and shared days, the correlation floor `c`
remains. So averaging explains why the **spread** shrinks and where it stops, while the
**maximum** has to be measured.

## 4. The three study cases

All three cases use the same 3,676 homes and 17,520 half-hours, with the same fixed
seed and group sizes. Each group is drawn without replacement inside the group;
groups may overlap.

- **Real:** homes at their actual times. They share the daily shape and the same
  calendar days (weather, holidays, weekday patterns).
- **Random days (`whole_days=True`):** each home is shifted circularly by a random
  whole number of days. Its time-of-day profile is unchanged, but it no longer shares
  cold or busy days with the other homes.
- **Random clocks (`whole_days=False`):** each home is shifted circularly by a random
  number of half-hours around the year. It keeps its energy and own yearly peak, but
  its time of day is lost.

Peaks of the all-home average demand, in kW per home:

| Case | All-home peak |
| --- | ---: |
| Real | 0.97 |
| Random days | 0.67 |
| Random clocks | 0.46 |
| Average load (for reference) | 0.43 |

The order separates two mechanisms. Randomising days removes shared
seasons and weekdays and lowers the all-home peak from 0.97 to 0.67 kW. Randomising clocks also
removes the shared evening and lowers it to 0.46 kW, close to the average load.
The real all-homes peak in this run occurred on 2013-01-20 at 18:30 GMT.

## 5. Rusck's formula and its independence assumption

S. Rusck's 1956 formula is used here in the form

$$P_N = P_{\mathrm{floor}} + \frac{P_1 - P_{\mathrm{floor}}}{\sqrt{N}},$$

where `P_1` is the mean peak of a single home and `P_N` is the estimated peak per
home for `N` homes. In the study `P_1 = 4.4689 kW` and `P_floor = 0.9704 kW`, the
measured peak of the all-home average. The formula assumes independent home loads:
diversity reduces the peak as `1 / sqrt(N)` down to a floor.

With the measured all-home floor, the formula overestimates the measured real mean
at every size above one: 2.08 vs 1.66 kW at 10 homes, 1.32 vs 1.06 kW at 100 homes,
and 1.13 vs 0.98 kW at 500 homes. The measured curve falls faster at small groups
and flattens earlier than the square-root shape. The CIRED 2020 Berlin Workshop
paper "Improved Peak Load Estimation from Single and Multiple Consumer Categories"
re-evaluates Rusck's independence assumption and reports that adding correlation
improves the fit. This repository does not propose a new formula; it measures what
the open data show and lets the reader test the assumptions.

## 6. Validation

Synthetic tests in `tests/` use small zip files made in a temporary directory:

- **Loader:** kWh is multiplied by 2 to give kW; homes with more than 0.1 % missing
  readings or less than 100 kWh per year are dropped; remaining gaps are filled by
  linear interpolation; wrong files raise clear errors.
- **Identical homes:** if every home has the same series, the group peak per home
  does not depend on group size.
- **Two opposite homes:** a hand-written pair averages to a flat known value.
- **Clock shifts:** `randomise_clocks` preserves each home's energy and own peak;
  `whole_days=True` also preserves its time-of-day profile.
- **Variance law:** `load_variance` matches direct covariance calculation on
  synthetic correlated homes, and the law is exact when the group is all homes.
- **Rusck and sizing:** `rusck` obeys its hand values and limits;
  `homes_for_limit` matches hand-calculated cases.
- **Results consistency:** `results/peaks.json` has decreasing means with group
  size, ordered percentiles, all-home peak below every mean, and the README table
  equals the rounded JSON values.

On the real data, the loader returns 3,676 homes and 17,520 half-hours from the
refactored Low Carbon London file. The all-home peak is below every group mean in
all three cases, and the variance law explains the floor using only two numbers,
`v` and `c`.

## 7. Limits

- The data cover London in 2013 only: 3,676 homes after filtering, one year.
- Households took part in a trial and were on a flat "Std" tariff.
- Half-hour averages hide short peaks inside the half-hour, such as kettles or motor
  starts.
- The data have no labels for electric cars or heat pumps, which can change both the size
  and the timing of the peak.
- Random groups are not neighbours on one street and do not share a transformer.
- Transformer ratings, cable thermal limits and power factor are not modelled.
- Group sizes above 100 use fewer random groups (400 up to 500 homes, 150 above), so
  their percentiles are noisier. Line sizing interpolates between the measured sizes.
