"""Integración PVPC (e·sios) para Home Assistant.

Precio horario de la electricidad regulada española (PVPC 2.0TD) con
aplicación del modelo de coste completo (peajes + impuestos) y tarjeta
Lovelace incluida en el repositorio.
"""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import EsiosClient
from .const import (
    CONF_GEO,
    CONF_TOKEN,
    CONF_UPDATE_INTERVAL,
    DEFAULT_GEO,
    DEFAULT_UPDATE_INTERVAL,
    DOMAIN,
    PLATFORMS,
    normalize_update_interval,
)
from .cost import CostModel
from .coordinator import PvpcCoordinator


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up PVPC from a config entry."""
    hass.data.setdefault(DOMAIN, {})

    client = EsiosClient(
        async_get_clientsession(hass),
        entry.data[CONF_TOKEN],
        entry.data.get(CONF_GEO, DEFAULT_GEO),
    )
    model = CostModel.from_options({**entry.data, **entry.options})
    # El intervalo se guarda en horas; las entradas antiguas traen
    # minutos y se normalizan aquí (30 min -> 1 h, 1440 min -> 24 h).
    coordinator = PvpcCoordinator(
        hass,
        client,
        model,
        update_interval=normalize_update_interval(
            entry.options.get(CONF_UPDATE_INTERVAL, DEFAULT_UPDATE_INTERVAL)
        ),
    )
    await coordinator.async_config_entry_first_refresh()

    hass.data[DOMAIN][entry.entry_id] = coordinator

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    return True


async def _async_update_listener(
    hass: HomeAssistant, entry: ConfigEntry
) -> None:
    """Reload the entry when options change."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a PVPC config entry."""
    coordinator = hass.data.get(DOMAIN, {}).get(entry.entry_id)
    if coordinator is not None:
        coordinator.cancel_publish_refresh()
    unload_ok = await hass.config_entries.async_unload_platforms(
        entry, PLATFORMS
    )
    if unload_ok:
        hass.data.get(DOMAIN, {}).pop(entry.entry_id, None)
    return unload_ok
