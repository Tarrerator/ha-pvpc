"""Tests de la mini-db de compañías (companies.json + companies.py).

Ejecutar desde la raíz del repositorio::

    python3 tests/test_companies.py

Comprueba la validez de la tabla, la resolución por compañía, el
promedio, el modo «custom», y la paridad con los defaults de const.py.
"""

import importlib.util
import json
import sys
import types
from pathlib import Path

PVPC_DIR = Path(__file__).resolve().parents[1] / "custom_components" / "pvpc"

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
companies = _load("companies")

DB = json.loads((PVPC_DIR / "companies.json").read_text(encoding="utf-8"))
GAS_POWER = next(c for c in DB["companies"] if c["id"] == "gas_power")

failures = 0


def check(name, condition, detail=""):
    global failures
    if condition:
        print(f"  ok  {name}")
    else:
        failures += 1
        print(f" FAIL {name} {detail}")


print("companies.json:")
check("la tabla tiene al menos una compañía", len(DB["companies"]) >= 1)
check(
    "gas_power presente",
    any(c["id"] == "gas_power" for c in DB["companies"]),
)
check(
    "claves numéricas presentes en cada compañía",
    all(key in c for c in DB["companies"] for key in companies.NUMERIC_KEYS),
)
check(
    "valores numéricos",
    all(
        isinstance(c[key], (int, float))
        for c in DB["companies"]
        for key in companies.NUMERIC_KEYS
    ),
)
check(
    "cada compañía trae nombre legible",
    all(c.get("name") for c in DB["companies"]),
)

print("companies.py:")
check("company_options lista gas_power", ("gas_power", "Gas & Power, S.A.") in companies.company_options())
check("company_name resuelve", companies.company_name("gas_power") == "Gas & Power, S.A.")
check("company_name desconocida devuelve el id", companies.company_name("x") == "x")

resolved = companies.resolve("gas_power")
check("resolve gas_power no vacío", bool(resolved))
check(
    "resolve gas_power conserva los valores de la tabla",
    all(resolved[key] == GAS_POWER[key] for key in companies.NUMERIC_KEYS),
    str(resolved),
)

average = companies.resolve("average")
check(
    "con una compañía el promedio coincide con sus valores",
    average == resolved,
    f"{average} != {resolved}",
)

check("resolve custom devuelve None", companies.resolve("custom") is None)
check("resolve id desconocido devuelve None", companies.resolve("nope") is None)

user_input = {"toll_p1": 9.9, "vat_rate": 0.0, "consumption_kw": 0.9}
applied = companies.apply_company(user_input, "gas_power")
check(
    "apply_company sobrescribe los conceptos de la tabla",
    applied["toll_p1"] == GAS_POWER["toll_p1"] and applied["vat_rate"] == GAS_POWER["vat_rate"],
    str(applied),
)
check(
    "apply_company conserva el resto de claves",
    applied["consumption_kw"] == 0.9,
)
check(
    "apply_company custom deja la entrada intacta",
    companies.apply_company(user_input, "custom") == user_input,
)

print("paridad con const.py:")
check("DEFAULT_COMPANY = gas_power", const.DEFAULT_COMPANY == "gas_power")
check("DEFAULT_TOLL_P1 coincide", const.DEFAULT_TOLL_P1 == GAS_POWER["toll_p1"])
check("DEFAULT_TOLL_P2 coincide", const.DEFAULT_TOLL_P2 == GAS_POWER["toll_p2"])
check("DEFAULT_TOLL_P3 coincide", const.DEFAULT_TOLL_P3 == GAS_POWER["toll_p3"])
check("DEFAULT_TAX_RATE coincide", const.DEFAULT_TAX_RATE == GAS_POWER["tax_rate"])
check("DEFAULT_VAT_RATE coincide", const.DEFAULT_VAT_RATE == GAS_POWER["vat_rate"])
check("DEFAULT_FIXED_DAILY coincide", const.DEFAULT_FIXED_DAILY == GAS_POWER["fixed_daily"])

print()
if failures:
    print(f"{failures} test(s) fallido(s)")
    sys.exit(1)
print("Todos los tests de la mini-db de compañías pasan.")