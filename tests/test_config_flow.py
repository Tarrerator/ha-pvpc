"""Tests del config flow de PVPC con stubs mínimos de Home Assistant.

Ejecutar con probatio disponible (el system python puede no tenerlo):

    /tmp/probatiovenv/bin/python tests/test_config_flow.py

Regresión de v0.5.1: el options flow usaba DEFAULT_COMPANY sin importarlo
y devolvía 500 al abrirse. Aquí se construye el formulario real y se
verifica que se genera y que la compañía resuelve sus valores.
"""

import importlib.util
import sys
import types
from pathlib import Path

PVPC_DIR = Path(__file__).resolve().parents[1] / "custom_components" / "pvpc"

failures = 0


def check(name, condition, detail=""):
    global failures
    if condition:
        print(f"  ok  {name}")
    else:
        failures += 1
        print(f" FAIL {name} {detail}")


# ---- stubs de homeassistant ------------------------------------------------

captured = {}


class _ConfigFlow:
    def __init_subclass__(cls, domain=None, **kwargs):
        super().__init_subclass__(**kwargs)
        cls.domain = domain

    def async_show_form(self, step_id, data_schema=None, errors=None):
        captured["form"] = {"step_id": step_id, "schema": data_schema, "errors": errors or {}}
        return {"type": "form", "step_id": step_id}

    def async_create_entry(self, title="", data=None):
        captured["entry"] = {"title": title, "data": data}
        return {"type": "create_entry"}

    def async_abort(self, reason):
        captured["abort"] = reason
        return {"type": "abort", "reason": reason}

    def _async_current_entries(self):
        return []

    async def async_set_unique_id(self, uid):
        pass

    def _abort_if_unique_id_configured(self):
        pass


class _OptionsFlow:
    def __init__(self):
        self.config_entry = None

    def async_show_form(
        self, step_id, data_schema=None, errors=None, description_placeholders=None
    ):
        captured["form"] = {
            "step_id": step_id,
            "schema": data_schema,
            "errors": errors or {},
            "placeholders": description_placeholders or {},
        }
        return {"type": "form", "step_id": step_id}

    def async_create_entry(self, title="", data=None):
        captured["entry"] = {"title": title, "data": data}
        return {"type": "create_entry"}


ha = types.ModuleType("homeassistant")
ha_config = types.ModuleType("homeassistant.config_entries")
ha_config.ConfigFlow = _ConfigFlow
ha_config.OptionsFlow = _OptionsFlow
ha_config.ConfigEntry = object
ha_core = types.ModuleType("homeassistant.core")
ha_core.callback = lambda fn: fn
ha_core.HomeAssistant = object
ha_helpers = types.ModuleType("homeassistant.helpers")
ha_aiohttp = types.ModuleType("homeassistant.helpers.aiohttp_client")
ha_aiohttp.async_get_clientsession = lambda hass: None
ha_selector = types.ModuleType("homeassistant.helpers.selector")


class _Selector:
    def __init__(self, config=None, **kwargs):
        self.config = config


ha_selector.TextSelector = _Selector
ha_selector.SelectSelector = _Selector
ha_selector.SelectSelectorConfig = lambda **kwargs: kwargs

ha_helpers.aiohttp_client = ha_aiohttp
ha_helpers.selector = ha_selector
sys.modules.update(
    {
        "homeassistant": ha,
        "homeassistant.config_entries": ha_config,
        "homeassistant.core": ha_core,
        "homeassistant.helpers": ha_helpers,
        "homeassistant.helpers.aiohttp_client": ha_aiohttp,
        "homeassistant.helpers.selector": ha_selector,
    }
)

# ---- paquete pvpc con api falsa (config_flow la importa) ------------------

pkg = types.ModuleType("pvpc_pkg")
pkg.__path__ = [str(PVPC_DIR)]
sys.modules["pvpc_pkg"] = pkg

api_stub = types.ModuleType("pvpc_pkg.api")


class _EsiosError(Exception):
    pass


class _EsiosAuthError(_EsiosError):
    pass


api_stub.EsiosError = _EsiosError
api_stub.EsiosAuthError = _EsiosAuthError
api_stub.EsiosClient = object
sys.modules["pvpc_pkg.api"] = api_stub


def _load(name):
    spec = importlib.util.spec_from_file_location(
        f"pvpc_pkg.{name}", PVPC_DIR / f"{name}.py"
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[f"pvpc_pkg.{name}"] = module
    spec.loader.exec_module(module)
    return module


const = _load("const")
_load("companies")
config_flow = _load("config_flow")

# ---- options flow: dos pasos (compañía -> valores) -------------------------

flow = config_flow.PvpcOptionsFlow()


class _Entry:
    data = {}
    options = {}


flow.config_entry = _Entry()
import asyncio


def schema_keys(form):
    schema = form["schema"] if form else None
    inner = getattr(schema, "schema", schema)
    try:
        return [str(k) for k in inner.keys()]
    except AttributeError:
        return []


asyncio.run(flow.async_step_init(None))
form = captured.get("form")
check(
    "el options flow muestra el paso 1",
    form is not None and form["step_id"] == "init",
)
check("el paso 1 declara solo company", schema_keys(form) == ["company"], str(schema_keys(form)))

# Con compañía: el paso 2 queda bloqueado (solo consumo e intervalo).
captured.pop("form", None)
asyncio.run(flow.async_step_init({"company": "gas_power"}))
form = captured.get("form")
check("la compañía lleva al paso 2", form is not None and form["step_id"] == "values")
check(
    "el paso bloqueado declara solo consumo e intervalo",
    sorted(schema_keys(form)) == ["consumption_kw", "update_interval"],
    str(schema_keys(form)),
)
check(
    "el paso bloqueado envía los valores como placeholders",
    bool(form) and (form.get("placeholders") or {}).get("toll_p1") == "0,097553",
    str(form.get("placeholders")),
)

captured.pop("entry", None)
asyncio.run(
    flow.async_step_values({"consumption_kw": 0.9, "update_interval": 30})
)
entry = captured.get("entry")
data = entry["data"] if entry else {}
check("el submit del paso 2 crea la entrada", entry is not None)
check("la entrada guarda la compañía", data.get("company") == "gas_power", str(data))
check(
    "la compañía fija toll_p1",
    data.get("toll_p1") == 0.097553,
    str(data.get("toll_p1")),
)
check(
    "la compañía fija vat_rate",
    data.get("vat_rate") == 21.0,
    str(data.get("vat_rate")),
)
check("se conserva el consumo del usuario", data.get("consumption_kw") == 0.9)

# «Personalizado»: paso 2 con los ocho campos editables.
captured.pop("form", None)
captured.pop("entry", None)
flow2 = config_flow.PvpcOptionsFlow()
flow2.config_entry = _Entry()
asyncio.run(flow2.async_step_init({"company": "custom"}))
form = captured.get("form")
check("custom lleva al paso custom", form is not None and form["step_id"] == "custom")
check(
    "el paso custom declara 8 campos editables",
    len(schema_keys(form)) == 8,
    str(schema_keys(form)),
)
check(
    "el paso custom también envía placeholders",
    (form.get("placeholders") or {}).get("vat_rate") == "21",
    str(form.get("placeholders")),
)
asyncio.run(
    flow2.async_step_values(
        {"toll_p1": 0.5, "vat_rate": 10.0, "fixed_daily": 0.1, "consumption_kw": 1.0}
    )
)
data = captured.get("entry", {}).get("data", {})
check(
    "custom conserva los valores del usuario",
    data.get("toll_p1") == 0.5 and data.get("vat_rate") == 10.0,
    str(data),
)
check("custom guarda la compañía", data.get("company") == "custom", str(data))

print()
if failures:
    print(f"{failures} test(s) fallido(s)")
    sys.exit(1)
print("Todos los tests del config flow pasan.")