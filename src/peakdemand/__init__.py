"""Tools for measuring how household electricity peaks smooth with group size."""

from .data import load_homes
from .peaks import (
    group_peaks,
    homes_for_limit,
    load_variance,
    randomise_clocks,
    rusck,
)

__all__ = [
    "group_peaks",
    "homes_for_limit",
    "load_homes",
    "load_variance",
    "randomise_clocks",
    "rusck",
]

__version__ = "0.1.0"
