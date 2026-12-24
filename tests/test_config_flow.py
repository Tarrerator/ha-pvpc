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

    def async_show_form(self, step_id, data_schema=None, errors=None):
        captured["form"] = {"step_id": step_id, "schema": data_schema, "errors": errors or {}}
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

# ---- options flow: el formulario se construye ------------------------------

flow = config_flow.PvpcOptionsFlow()


class _Entry:
    data = {}
    options = {}


flow.config_entry = _Entry()
import asyncio

asyncio.run(flow.async_step_init(None))

form = captured.get("form")
check("el options flow muestra el formulario", form is not None and form["step_id"] == "init")

schema = form["schema"] if form else None
keys = []
if schema is not None:
    # probatio.Schema: el esquema vive en .schema (dict) o es el dict mismo
    inner = getattr(schema, "schema", schema)
    try:
        keys = [str(k) for k in inner.keys()]
    except AttributeError:
        keys = []
check("el esquema declara 9 claves", len(keys) == 9, str(keys))
check("el esquema incluye company", any("company" in k for k in keys), str(keys))

# La compañía elegida resuelve sus valores en el submit.
captured.pop("entry", None)
asyncio.run(
    flow.async_step_init(
        {
            "company": "gas_power",
            "toll_p1": 9.9,
            "vat_rate": 0.0,
            "consumption_kw": 0.9,
        }
    )
)
entry = captured.get("entry")
check("el submit crea la entrada", entry is not None)
data = entry["data"] if entry else {}
check(
    "gas_power sobrescribe toll_p1",
    data.get("toll_p1") == 0.097553,
    str(data.get("toll_p1")),
)
check(
    "gas_power sobrescribe vat_rate",
    data.get("vat_rate") == 21.0,
    str(data.get("vat_rate")),
)
check(
    "el resto de claves se conserva",
    data.get("consumption_kw") == 0.9,
)

# «Personalizado» deja los valores del usuario.
captured.pop("entry", None)
asyncio.run(
    flow.async_step_init(
        {"company": "custom", "toll_p1": 0.5, "vat_rate": 10.0, "fixed_daily": 0.1}
    )
)
data = captured.get("entry", {}).get("data", {})
check(
    "custom conserva los valores del usuario",
    data.get("toll_p1") == 0.5 and data.get("vat_rate") == 10.0,
    str(data),
)

print()
if failures:
    print(f"{failures} test(s) fallido(s)")
    sys.exit(1)
print("Todos los tests del config flow pasan.")