"""Tests del config flow de PVPC con stubs mínimos de Home Assistant.

Ejecutar con probatio disponible (el system python puede no tenerlo):

    /tmp/probatiovenv/bin/python tests/test_config_flow.py

Regresión v0.5.5: el options flow era multi-paso (init -> values/custom) y
devolvía HTTP 500 al elegir «Personalizado», porque el core resuelve
``async_step_<step_id>`` y no existía ``async_step_custom``. Ahora el options
flow es un único paso con secciones categorizadas y campos que aparecen o
desaparecen según la operadora. Aquí se construye el formulario real y se
verifica la creación de la entrada en ambos modos.
"""

import asyncio
import importlib.util
import sys
import types
from pathlib import Path

import probatio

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


class _FlowBase:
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

    def async_abort(self, reason):
        captured["abort"] = reason
        return {"type": "abort", "reason": reason}


class _ConfigFlow(_FlowBase):
    def __init_subclass__(cls, domain=None, **kwargs):
        super().__init_subclass__(**kwargs)
        cls.domain = domain

    def _async_current_entries(self):
        return []

    async def async_set_unique_id(self, uid):
        pass

    def _abort_if_unique_id_configured(self):
        pass


class _OptionsFlow(_FlowBase):
    def __init__(self):
        self.config_entry = None


ha = types.ModuleType("homeassistant")
ha_config = types.ModuleType("homeassistant.config_entries")
ha_config.ConfigFlow = _ConfigFlow
ha_config.OptionsFlow = _OptionsFlow
ha_config.ConfigEntry = object
ha_core = types.ModuleType("homeassistant.core")
ha_core.callback = lambda fn: fn
ha_core.HomeAssistant = object

# data_entry_flow: section() + Optional con soporte de `visible`.
# probatio.Optional rechaza `visible`; el core de HA lo añade en su propia
# subclase, así que la reproducimos aquí.
ha_def = types.ModuleType("homeassistant.data_entry_flow")


def _section(schema, options=None):
    return schema


class _FlowOptional(probatio.Optional):
    def __init__(self, schema, msg=None, visible=None, **kwargs):
        super().__init__(schema, msg=msg, **kwargs)
        self.visible = visible


ha_def.section = _section
ha_def.Optional = _FlowOptional

ha_helpers = types.ModuleType("homeassistant.helpers")
ha_aiohttp = types.ModuleType("homeassistant.helpers.aiohttp_client")
ha_aiohttp.async_get_clientsession = lambda hass: None
ha_selector = types.ModuleType("homeassistant.helpers.selector")


class _Selector:
    def __init__(self, config=None, **kwargs):
        self.config = config


class _SelectorConfig:
    def __init__(self, **kwargs):
        self.kwargs = kwargs


class _Mode:
    BOX = "box"
    SLIDER = "slider"
    DROPDOWN = "dropdown"
    LIST = "list"


ha_selector.TextSelector = _Selector
ha_selector.SelectSelector = _Selector
ha_selector.NumberSelector = _Selector
ha_selector.SelectSelectorConfig = _SelectorConfig
ha_selector.NumberSelectorConfig = _SelectorConfig
ha_selector.NumberSelectorMode = _Mode
ha_selector.SelectSelectorMode = _Mode

ha_helpers.aiohttp_client = ha_aiohttp
ha_helpers.selector = ha_selector

sys.modules.update(
    {
        "homeassistant": ha,
        "homeassistant.config_entries": ha_config,
        "homeassistant.core": ha_core,
        "homeassistant.data_entry_flow": ha_def,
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
companies = _load("companies")
config_flow = _load("config_flow")


# ---- options flow: paso único con secciones --------------------------------


class _Entry:
    data = {}
    options = {}


def schema_keys(form):
    schema = form["schema"] if form else None
    inner = getattr(schema, "schema", schema)
    try:
        return [str(k) for k in inner.keys()]
    except AttributeError:
        return []


flow = config_flow.PvpcOptionsFlow()
flow.config_entry = _Entry()

# Mostrar el formulario (sin user_input): un único paso.
asyncio.run(flow.async_step_init(None))
form = captured.get("form")
check(
    "el options flow muestra un único paso",
    form is not None and form["step_id"] == "init",
    str(form and form["step_id"]),
)
check(
    "el paso declara company + 4 secciones",
    schema_keys(form) == ["company", "regulada", "impuestos", "fijos", "avance"],
    str(schema_keys(form)),
)

# Submit con compañía: la tabla fija los valores y bloquea la edición.
captured.pop("entry", None)
asyncio.run(flow.async_step_init({"company": "gas_power"}))
entry = captured.get("entry")
data = entry["data"] if entry else {}
check("el submit con compañía crea la entrada", entry is not None)
check(
    "la entrada guarda la compañía",
    data.get("company") == "gas_power",
    str(data),
)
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
check(
    "la compañía fija fixed_daily",
    data.get("fixed_daily") == 0.354,
    str(data.get("fixed_daily")),
)

# Submit «Personalizado»: se conservan tal cual los valores del usuario.
captured.pop("entry", None)
flow2 = config_flow.PvpcOptionsFlow()
flow2.config_entry = _Entry()
asyncio.run(
    flow2.async_step_init(
        {
            "company": "custom",
            "regulada": {"toll_p1": 0.5, "toll_p2": 0.2, "toll_p3": 0.1},
            "impuestos": {"tax_rate": 5.0, "vat_rate": 10.0},
            "fijos": {"fixed_daily": 0.1},
            "avance": {"consumption_kw": 1.0, "update_interval": "1"},
        }
    )
)
data = captured.get("entry", {}).get("data", {})
check(
    "custom conserva toll_p1 del usuario",
    data.get("toll_p1") == 0.5,
    str(data),
)
check(
    "custom conserva vat_rate del usuario",
    data.get("vat_rate") == 10.0,
    str(data),
)
check(
    "custom conserva fixed_daily del usuario",
    data.get("fixed_daily") == 0.1,
    str(data),
)
check("custom guarda la compañía", data.get("company") == "custom", str(data))
check(
    "custom conserva el consumo",
    data.get("consumption_kw") == 1.0,
    str(data.get("consumption_kw")),
)
check(
    "custom traduce la posición del slider a horas",
    data.get("update_interval") == 1,
    str(data.get("update_interval")),
)

# ---- Regresión v0.5.9: migración de valores heredados en minutos --------
# Entradas antiguas guardan minutos (p. ej. 30); el coordinator ahora
# trabaja en horas. normalize_update_interval debe convertirlos.
check(
    "30 minutos heredados -> 1 h (paso más cercano)",
    const.normalize_update_interval(30) == 1,
)
check(
    "720 minutos heredados -> 12 h",
    const.normalize_update_interval(720) == 12,
)
check(
    "1440 minutos heredados -> 24 h",
    const.normalize_update_interval(1440) == 24,
)
check(
    "24 h válidas se conservan",
    const.normalize_update_interval(24) == 24,
)
check(
    "valor basura -> defecto 24 h",
    const.normalize_update_interval("abc") == const.DEFAULT_UPDATE_INTERVAL,
)
check(
    "el deslizador guarda la posición y se traduce a horas",
    const.position_to_hours(const.hours_to_position(24)) == 24,
)
check(
    "posición fuera de rango -> defecto",
    const.position_to_hours(99) == const.DEFAULT_UPDATE_INTERVAL,
)

# ---- Regresión v0.5.6: step >= 1e-3 en todos los NumberSelector -----------
# El core de HA (>= 2024.x) valida `step` con probatio.Range(min=1e-3) en
# NumberSelector.CONFIG_SCHEMA. Un step menor lanza probatio.Invalid al
# construir el schema, y request_handler_factory lo convierte en un
# HTTPBadRequest desnudo -> «400: Bad Request» al abrir el options flow.
# Recorremos el schema real y exigimos step >= 0.001 en cada NumberSelector.
MIN_STEP = 1e-3  # homeassistant/helpers/selector.py: probatio.Range(min=1e-3)


def _collect_steps(schema, acc):
    """Recorre el schema (anidado en secciones) y recoge los step."""
    inner = getattr(schema, "schema", schema)
    if not isinstance(inner, dict):
        return
    for key, val in inner.items():
        cfg = getattr(val, "config", None)
        if cfg is not None and hasattr(cfg, "kwargs"):
            step = cfg.kwargs.get("step")
            if step is not None:
                acc.append(step)
        # Secciones: el valor puede ser un schema anidado.
        _collect_steps(val, acc)


steps = []
_collect_steps(form["schema"], steps)
bad_steps = [s for s in steps if s != "any" and float(s) < MIN_STEP]
check(
    "todos los NumberSelector usan step >= 1e-3 (core 2026.12.3)",
    not bad_steps,
    f"steps inválidos: {bad_steps}",
)
check(
    "el schema expone al menos un NumberSelector con step",
    len(steps) > 0,
    f"steps encontrados: {steps}",
)

print()
if failures:
    print(f"{failures} test(s) fallido(s)")
    sys.exit(1)
print("Todos los tests del config flow pasan.")