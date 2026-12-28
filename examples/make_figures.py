"""Draw the README figures from results/peaks.json.

Usage:
    python examples/make_figures.py
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

BACKGROUND = "#12161f"
TEXT = "#ffffff"
MUTED = "#aeb7c4"
GRID = "#2b3345"
REAL = "#ff9f43"
CLOCKS = "#39c6c0"
RUSCK = "#c7d0dc"
AVERAGE = "#9aa4b2"
DAYS = "#f4c95d"


def _style(ax: plt.Axes) -> None:
    ax.set_facecolor(BACKGROUND)
    ax.tick_params(colors=TEXT, labelsize=10)
    for spine in ax.spines.values():
        spine.set_color(GRID)
    ax.grid(True, color=GRID, linewidth=0.7, alpha=0.8)
    ax.set_axisbelow(True)


def make_peak_figure(data: dict, output: Path) -> None:
    sizes = np.asarray(data["group_sizes"], dtype=float)
    real = data["real"]
    clocks = data["random_clocks"]

    fig, ax = plt.subplots(figsize=(8, 5.6), dpi=100)
    fig.patch.set_facecolor(BACKGROUND)
    _style(ax)

    ax.fill_between(
        sizes,
        real["p05"],
        real["p95"],
        color=REAL,
        alpha=0.18,
        linewidth=0,
    )
    ax.plot(sizes, real["mean"], color=REAL, linewidth=2.3, label="Real homes")
    ax.plot(sizes, clocks["mean"], color=CLOCKS, linewidth=2.1, label="Random clocks")
    ax.plot(
        sizes,
        data["rusck"],
        color=RUSCK,
        linewidth=1.6,
        linestyle=(0, (5, 3)),
        label="Rusck formula",
    )
    ax.axhline(data["mean_kw"], color=AVERAGE, linewidth=1.5, linestyle=(0, (2, 2)))

    ax.set_xscale("log")
    ax.set_xlim(0.85, 2400)
    ax.set_yscale("log")
    ax.set_ylim(0.38, 10)
    ax.set_xticks([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000])
    ax.set_xticklabels(["1", "2", "5", "10", "20", "50", "100", "200", "500", "1000", "2000"])
    ax.set_yticks([0.5, 1, 2, 5, 10])
    ax.set_yticklabels(["0.5", "1", "2", "5", "10"])
    ax.minorticks_off()
    ax.set_xlabel("Homes in group (log scale)", color=TEXT, fontsize=11)
    ax.set_ylabel("Yearly peak per home (kW, log scale)", color=TEXT, fontsize=11)
    ax.set_title("Real homes stop at 0.97 kW because they share the same evenings", color=TEXT, fontsize=14, pad=14)

    ax.text(
        1.05,
        0.465,
        f"average load {data['mean_kw']:.2f} kW",
        color=AVERAGE,
        fontsize=10,
        ha="left",
        va="center",
    )
    ax.annotate(
        f"Random clocks ({clocks['all_homes']:.2f} kW)",
        xy=(50, clocks["mean"][data["group_sizes"].index(50)]),
        xytext=(9, 0.62),
        color=CLOCKS,
        fontsize=10,
        ha="left",
        va="center",
        arrowprops={"arrowstyle": "-", "color": CLOCKS, "linewidth": 0.9, "shrinkA": 2, "shrinkB": 2},
    )
    ax.annotate(
        f"Real homes ({real['all_homes']:.2f} kW)",
        xy=(75, real["mean"][data["group_sizes"].index(75)]),
        xytext=(170, 1.65),
        color=REAL,
        fontsize=10,
        ha="left",
        va="center",
        arrowprops={"arrowstyle": "-", "color": REAL, "linewidth": 0.9, "shrinkA": 2, "shrinkB": 2},
    )
    ax.annotate(
        "Rusck formula",
        xy=(20, data["rusck"][data["group_sizes"].index(20)]),
        xytext=(28, 2.6),
        color=RUSCK,
        fontsize=10,
        ha="left",
        va="center",
        arrowprops={"arrowstyle": "-", "color": RUSCK, "linewidth": 0.9, "shrinkA": 2, "shrinkB": 2},
    )
    ax.text(
        2.6,
        5.6,
        "5–95 % of real groups",
        color=REAL,
        fontsize=9,
        ha="left",
        va="center",
    )

    fig.subplots_adjust(left=0.11, right=0.97, top=0.91, bottom=0.13)
    output.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output, facecolor=BACKGROUND)
    plt.close(fig)


def make_why_figure(data: dict, output: Path) -> None:
    labels = [
        "Average\nload",
        "Random\nclocks",
        "Same clock,\nrandom days",
        "Real\nhomes",
    ]
    values = [
        data["mean_kw"],
        data["random_clocks"]["all_homes"],
        data["random_days"]["all_homes"],
        data["real"]["all_homes"],
    ]
    colors = [AVERAGE, CLOCKS, DAYS, REAL]

    fig, ax = plt.subplots(figsize=(8, 5.0), dpi=100)
    fig.patch.set_facecolor(BACKGROUND)
    _style(ax)
    ax.grid(axis="x", visible=False)

    positions = np.arange(len(labels))
    bars = ax.bar(positions, values, color=colors, width=0.62, zorder=3)
    ax.set_xticks(positions)
    ax.set_xticklabels(labels, color=TEXT, fontsize=10.5)
    ax.set_ylim(0, 1.2)
    ax.set_yticks([0, 0.25, 0.5, 0.75, 1.0])
    ax.set_ylabel("Peak of all-home average (kW per home)", color=TEXT, fontsize=11)
    ax.set_title("Why the peak stops falling", color=TEXT, fontsize=14, pad=14)

    for bar, value in zip(bars, values):
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            value + 0.025,
            f"{value:.2f} kW",
            color=TEXT,
            fontsize=11,
            ha="center",
            va="bottom",
        )

    fig.subplots_adjust(left=0.12, right=0.97, top=0.89, bottom=0.18)
    output.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output, facecolor=BACKGROUND)
    plt.close(fig)


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--results", type=Path, default=root / "results" / "peaks.json")
    parser.add_argument("--out-dir", type=Path, default=root / "docs" / "img")
    args = parser.parse_args()

    data = json.loads(args.results.read_text(encoding="utf-8"))
    make_peak_figure(data, args.out_dir / "peak_per_home.png")
    make_why_figure(data, args.out_dir / "why_it_stops.png")
    print(f"wrote {args.out_dir / 'peak_per_home.png'}")
    print(f"wrote {args.out_dir / 'why_it_stops.png'}")


if __name__ == "__main__":
    main()
