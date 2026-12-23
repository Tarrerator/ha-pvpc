"""Sensores PVPC: precio horario de energía y coste total por hora.

Ambos sensores exponen en atributos las series horarias de ayer, hoy y
mañana, con periodo, precio de energía y coste total (energía + peajes +
impuestos) ya calculado, listas para consumir desde la tarjeta Lovelace
o desde plantillas/automatizaciones.
"""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from homeassistant.components.sensor import (
    SensorEntity,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .companies import company_name
from .const import CONF_COMPANY, DEFAULT_COMPANY, DEFAULT_GEO, DOMAIN, GEOS
from .coordinator import MADRID, PvpcCoordinator

UNIT = "EUR/kWh"


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coordinator: PvpcCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(
        [
            PvpcPriceSensor(coordinator, entry),
            PvpcCostSensor(coordinator, entry),
        ]
    )


class PvpcSensorBase(SensorEntity):
    """Base común: atributos horarios compartidos de la coordinator."""

    _attr_native_unit_of_measurement = UNIT
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(
        self, coordinator: PvpcCoordinator, entry: ConfigEntry
    ) -> None:
        self.coordinator = coordinator
        self._entry = entry

    @property
    def geo(self) -> int:
        return self._entry.data.get("geo", DEFAULT_GEO)

    @property
    def available(self) -> bool:
        return self.coordinator.last_update_success

    def _current_row(self) -> dict | None:
        data = self.coordinator.data or {}
        today = (data.get("today") or {}).get("hours") or []
        hour_key = f"{datetime.now(MADRID).hour:02d}:00"
        for row in today:
            if row.get("hour") == hour_key:
                return row
        return None

    @property
    def extra_state_attributes(self) -> dict:
        data = self.coordinator.data or {}
        company_id = str(
            (self._entry.options or {}).get(
                CONF_COMPANY,
                self._entry.data.get(CONF_COMPANY, DEFAULT_COMPANY),
            )
        )
        attrs = {
            "geo": self.geo,
            "geo_name": GEOS.get(self.geo, ""),
            "company": company_id,
            "company_name": company_name(company_id),
            "updated_at": data.get("updated_at"),
            "cost_model": self.coordinator.model.as_dict(),
        }
        for day in ("yesterday", "today", "tomorrow"):
            block = data.get(day) or {}
            attrs[day] = block.get("hours") or []
            attrs[f"{day}_stats"] = block.get("stats")
            attrs[f"{day}_date"] = block.get("date")
            attrs[f"{day}_weekday"] = block.get("weekday")
        return attrs

    async def async_update(self) -> None:
        await self.coordinator.async_request_refresh()


class PvpcPriceSensor(PvpcSensorBase):
    """Precio de energía PVPC de la hora en curso (término de mercado)."""

    _attr_name = "PVPC price"
    _attr_translation_key = "price"
    _attr_icon = "mdi:lightning-bolt"

    def __init__(self, coordinator, entry) -> None:
        super().__init__(coordinator, entry)
        self._attr_unique_id = f"{entry.entry_id}_price"

    @property
    def native_value(self) -> float | None:
        row = self._current_row()
        return row.get("eur_kwh") if row else None


class PvpcCostSensor(PvpcSensorBase):
    """Coste total €/kWh de la hora en curso: energía + peajes + impuestos."""

    _attr_name = "PVPC cost"
    _attr_translation_key = "cost"
    _attr_icon = "mdi:currency-eur"

    def __init__(self, coordinator, entry) -> None:
        super().__init__(coordinator, entry)
        self._attr_unique_id = f"{entry.entry_id}_cost"

    @property
    def native_value(self) -> float | None:
        row = self._current_row()
        return row.get("total_kwh") if row else None
