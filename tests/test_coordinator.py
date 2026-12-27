"""Tests del coordinator PVPC (con stubs de Home Assistant).

Ejecutar desde la raíz del repositorio::

    python3 tests/test_coordinator.py

Cubre la construcción del coordinator, la consulta única diaria de
las 21:00, su cancelación y `_async_update_data` completo, incluida la
regresión del bug «'datetime.date' object has no attribute 'date'»
(v0.2.2: `_build_day` recibía `date` y llamaba a `day.date()`).
"""

import asyncio
import importlib.util
import sys
import types
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

PVPC_DIR = Path(__file__).resolve().parents[1] / "custom_components" / "pvpc"
MADRID = ZoneInfo("Europe/Madrid")

# ---- stubs de las dependencias externas ---------------------------------

ha = types.ModuleType("homeassistant")
ha.__path__ = []

core = types.ModuleType("homeassistant.core")


class HomeAssistant:
    pass


core.HomeAssistant = HomeAssistant
core.callback = lambda fn: fn

helpers = types.ModuleType("homeassistant.helpers")
helpers.__path__ = []

event_mod = types.ModuleType("homeassistant.helpers.event")
CALLS = []


def async_call_later(hass, delay, action):
    CALLS.append({"hass": hass, "delay": delay, "action": action})
    state = {"cancelled": False}

    def cancel():
        state["cancelled"] = True

    return cancel


event_mod.async_call_later = async_call_later

update_coordinator = types.ModuleType("homeassistant.helpers.update_coordinator")


class DataUpdateCoordinator:
    def __init__(self, hass, logger, *, name=None, update_interval=None, **kw):
        self.hass = hass
        self.name = name
        self.update_interval = update_interval
        self.data = None
        self.refresh_calls = 0

    async def async_request_refresh(self):
        self.refresh_calls += 1


class UpdateFailed(Exception):
    pass


update_coordinator.DataUpdateCoordinator = DataUpdateCoordinator
update_coordinator.UpdateFailed = UpdateFailed

helpers.event = event_mod
helpers.update_coordinator = update_coordinator

aiohttp_stub = types.ModuleType("aiohttp")
aiohttp_stub.ClientError = Exception
aiohttp_stub.ClientTimeout = lambda **kw: None

sys.modules.update({
    "homeassistant": ha,
    "homeassistant.core": core,
    "homeassistant.helpers": helpers,
    "homeassistant.helpers.event": event_mod,
    "homeassistant.helpers.update_coordinator": update_coordinator,
    "aiohttp": aiohttp_stub,
})

# ---- carga del paquete pvpc ---------------------------------------------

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
api = _load("api")
coordinator = _load("coordinator")

failures = []


def check(label, cond, detail=""):
    if cond:
        print(f"OK   {label}")
    else:
        print(f"FAIL {label} {detail}")
        failures.append(label)


def approx(a, b, tol=1e-4):
    return abs(a - b) <= tol


# ---- cliente falso con datos de 3 días ----------------------------------

class FakeClient:
    """Devuelve 24 h por día para ayer y hoy; mañana vacío (sin publicar)."""

    def __init__(self):
        self.received = None

    async def async_fetch_pvpc(self, start_day, end_day):
        self.received = (start_day, end_day)
        by_date = {}
        today = datetime.now(MADRID).date()
        for day in (today - timedelta(days=1), today):
            hours = {}
            for h in range(24):
                period = "P3" if h < 8 else ("P2" if h < 15 else "P1")
                hours[f"{h:02d}:00"] = {
                    "period": period,
                    "eur_mwh": 100.0 + h,
                }
            by_date[day.isoformat()] = hours
        return by_date, "2026-12-22T20:46:58.000+01:00"


print("PvpcCoordinator:")
hass = HomeAssistant()
client = FakeClient()
model = cost.CostModel.from_options({})
coord = coordinator.PvpcCoordinator(hass, client, model)

check("programa 1 refresco al construir", len(CALLS) == 1)
call = CALLS[0]
check("usa el helper async_call_later", call["hass"] is hass)
check("delay positivo y <= 24 h", 0 < call["delay"] <= 24 * 3600)
check(
    "action es _async_publish_refresh",
    call["action"].__func__ is coordinator.PvpcCoordinator._async_publish_refresh,
)

now = datetime.now(MADRID)
target = now.replace(hour=21, minute=0, second=0, microsecond=0)
if now >= target:
    target += timedelta(days=1)
check(
    "delay apunta a las 21:00 Europe/Madrid",
    approx(call["delay"], (target - now).total_seconds(), 2),
)

# ---- _async_update_data completo (regresión del bug date.date) ----------

data = asyncio.run(coord._async_update_data())

today = datetime.now(MADRID).date()
check("cliente recibe dates de ayer a mañana", client.received == (today - timedelta(days=1), today + timedelta(days=1)))
check("recibidos tipo date puro", all(type(d) is date for d in client.received))

check("bloque yesterday", "yesterday" in data)
check("bloque today", "today" in data)
check("bloque tomorrow", "tomorrow" in data)

for key, day in (("yesterday", today - timedelta(days=1)), ("today", today)):
    block = data[key]
    check(f"{key}.date == {day.isoformat()}", block["date"] == day.isoformat(), block["date"])
    check(f"{key}.weekday válido", block["weekday"] in coordinator.WEEKDAY_NAMES)
    check(f"{key} tiene 24 horas", len(block["hours"]) == 24, str(len(block["hours"])))
    row = block["hours"][0]
    check(
        f"{key} fila con campos",
        {"hour", "period", "period_name", "eur_mwh", "eur_kwh", "total_kwh"} <= set(row),
    )
    check(f"{key} eur_kwh coherente", approx(row["eur_kwh"], row["eur_mwh"] / 1000.0, 1e-5))
    check(f"{key} stats presente", block["stats"] is not None)
    check(f"{key} stats horas == 24", block["stats"]["hours"] == 24)

check("tomorrow vacío hasta las 20:00", data["tomorrow"]["hours"] == [])
check("tomorrow stats None", data["tomorrow"]["stats"] is None)
check("updated_at propagado", data["updated_at"] == "2026-12-22T20:46:58.000+01:00")
check("fetched_at presente", "fetched_at" in data)

# ---- guarda de frescura: una sola consulta al día ------------------------
# Sin datos previos siempre descarga.
coord.data = None
check("sin datos descarga", coord._fetch_needed(now) is True)
# Antes del corte de las 21:00 no hay nada nuevo: no descarga.
before_cutoff = now.replace(hour=20, minute=59)
coord.data = data
check("antes del corte no descarga", coord._fetch_needed(before_cutoff) is False)
# Después del corte con datos de ayer: sí descarga (la programada falló o
# no ha ocurrido, y mañana ya está publicada).
after_cutoff = now.replace(hour=21, minute=5)
stale = dict(data, fetched_at=(after_cutoff - timedelta(days=1)).replace(hour=20, minute=46).isoformat())
coord.data = stale
check("tras el corte con datos viejos descarga",
      coord._fetch_needed(after_cutoff) is True)
# Después del corte con una descarga posterior al corte: no descarga.
fresh = dict(data, fetched_at=after_cutoff.replace(minute=1).isoformat())
coord.data = fresh
check("tras el corte con datos frescos no descarga",
      coord._fetch_needed(after_cutoff) is False)

# ---- _build_day directo con date (el bug exacto) -------------------------

day = date(2026, 12, 22)
block = coord._build_day({"00:00": {"period": "P3", "eur_mwh": 90.0}}, day)
check("_build_day con date no falla", block["date"] == "2026-12-22")
check("_build_day weekday martes", block["weekday"] == "martes", block["weekday"])

# ---- disparo del refresco programado ------------------------------------

asyncio.run(coord._async_publish_refresh(None))
check("disparo refresca", coord.refresh_calls == 1)
check("disparo reprograma", len(CALLS) == 2)

# ---- cancelación ---------------------------------------------------------

coord.cancel_publish_refresh()
check("cancelación marca stopped", coord._stopped is True)
asyncio.run(coord._async_publish_refresh(None))
check("detenido no refresca", coord.refresh_calls == 1)
check("detenido no reprograma", len(CALLS) == 2)

# ---- v0.5.9: el intervalo se expresa en horas ---------------------------
# Antes era minutos; una entrada heredada con 30 no puede significar
# 30 horas de espera entre consultas.
coord_hours = coordinator.PvpcCoordinator(hass, client, model, update_interval=24)
check(
    "24 h -> intervalo de 24 h",
    coord_hours.update_interval == timedelta(hours=24),
    str(coord_hours.update_interval),
)
coord_min = coordinator.PvpcCoordinator(
    hass, client, model, update_interval=const.normalize_update_interval(30)
)
check(
    "30 min heredados -> 1 h de intervalo",
    coord_min.update_interval == timedelta(hours=1),
    str(coord_min.update_interval),
)

print()
if failures:
    print(f"{failures} test(s) fallido(s)")
    sys.exit(1)
print("Todos los tests del coordinator pasan.")