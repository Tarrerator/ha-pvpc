"""Tests del modelo de coste PVPC (lógica pura, sin dependencias).

Ejecutar desde la raíz del repositorio::

    python3 tests/test_cost.py

Los valores esperados se han calculado a mano a partir de la fórmula:

    total = (energia_kwh + peaje) x (1 + impuesto/100) x (1 + IVA/100)

con los peajes y taxes por defecto validados contra facturas de 2026.
"""

import importlib.util
import sys
import types
from datetime import datetime
from pathlib import Path

PVPC_DIR = Path(__file__).resolve().parents[1] / "custom_components" / "pvpc"

# Cargar const y cost como paquete sin importar Home Assistant.
pkg = types.ModuleType("pvpc_pkg")
pkg.__path__ = [str(PVPC_DIR)]
sys.modules["pvpc_pkg"] = pkg


def _load(name):
    spec = importlib.util.spec_from_file_location(
        f"pvpc_pkg.{name}", PVPC_DIR / f"{name}.py"
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[f"pvpc_pkg.{name}"] = module
    spec.loader.exec_module(module)
    return module


const = _load("const")
cost = _load("cost")

CostModel = cost.CostModel
period_from_schedule = cost.period_from_schedule

TAX = 1 + const.DEFAULT_TAX_RATE / 100
VAT = 1 + const.DEFAULT_VAT_RATE / 100

failures = 0


def check(name, condition, detail=""):
    global failures
    if condition:
        print(f"  ok  {name}")
    else:
        failures += 1
        print(f" FAIL {name} {detail}")


def approx(value, expected, tolerance=0.0005):
    return abs(value - expected) < tolerance


print("period_from_schedule (martes laborable):")
check("03:00 -> P3", period_from_schedule(datetime(2026, 12, 22, 3)) == "P3")
check("09:00 -> P2", period_from_schedule(datetime(2026, 12, 22, 9)) == "P2")
check("11:00 -> P1", period_from_schedule(datetime(2026, 12, 22, 11)) == "P1")
check("15:00 -> P2", period_from_schedule(datetime(2026, 12, 22, 15)) == "P2")
check("19:00 -> P1", period_from_schedule(datetime(2026, 12, 22, 19)) == "P1")
check("23:00 -> P2", period_from_schedule(datetime(2026, 12, 22, 23)) == "P2")
check(
    "sabado 12:00 -> P3",
    period_from_schedule(datetime(2026, 12, 19, 12)) == "P3",
)
check(
    "domingo 19:00 -> P3",
    period_from_schedule(datetime(2026, 12, 20, 19)) == "P3",
)

print("CostModel.total_per_kwh (energía en MWh):")
model = CostModel()

# 288,61 MWh/kWh en P2: (0.28861 + 0.029267) x 1.0511269632 x 1.21
expected_p2 = (0.28861 + 0.029267) * TAX * VAT
check(
    "P2 288.61 -> 0.4043",
    approx(model.total_per_kwh(288.61, "P2"), expected_p2),
    f"got {model.total_per_kwh(288.61, 'P2')}",
)

# Valle con energía barata de 50 MWh/kWh.
expected_p3 = (0.05 + 0.003292) * TAX * VAT
check(
    "P3 50 -> 0.0678",
    approx(model.total_per_kwh(50, "P3"), expected_p3),
    f"got {model.total_per_kwh(50, 'P3')}",
)

# Punta con 200 MWh/kWh.
expected_p1 = (0.20 + 0.097553) * TAX * VAT
check(
    "P1 200 -> 0.3784",
    approx(model.total_per_kwh(200, "P1"), expected_p1),
    f"got {model.total_per_kwh(200, 'P1')}",
)

# Ranking: a igual energía, P1 > P2 > P3.
p1 = model.total_per_kwh(150, "P1")
p2 = model.total_per_kwh(150, "P2")
p3 = model.total_per_kwh(150, "P3")
check("ranking P1 > P2 > P3", p1 > p2 > p3, f"{p1}, {p2}, {p3}")

# Valores esperados absolutos (independientes de la fórmula).
# P1 150: (0.150+0.097553)×1.0511269632×1.21 = 0.3149
# P2 150: (0.150+0.029267)×1.0511269632×1.21 = 0.2280
# P3 150: (0.150+0.003292)×1.0511269632×1.21 = 0.1950
check("P1 150 ≈ 0.3149", approx(p1, 0.3149, 0.001), f"got {p1}")
check("P2 150 ≈ 0.2280", approx(p2, 0.2280, 0.001), f"got {p2}")
check("P3 150 ≈ 0.1950", approx(p3, 0.1950, 0.001), f"got {p3}")

print("CostModel.from_options:")
custom = CostModel.from_options(
    {"toll_p1": 0.1, "toll_p2": 0.03, "toll_p3": 0.005, "tax_rate": 5, "vat_rate": 21}
)
check("peaje custom P1", custom.toll_p1 == 0.1)
check("tax custom", custom.tax_pct == 5.0)
check("consumption None por defecto", custom.consumption_kw is None)

with_consumption = CostModel.from_options({"consumption_kw": 0.9})
check("consumption_kw 0.9", with_consumption.consumption_kw == 0.9)
check("resto defaults", with_consumption.toll_p1 == const.DEFAULT_TOLL_P1)

print()
if failures:
    print(f"{failures} test(s) fallido(s)")
    sys.exit(1)
print("Todos los tests del modelo de coste pasan.")
