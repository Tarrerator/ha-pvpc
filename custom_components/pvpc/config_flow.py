"""Flujos de configuración y opciones de la integración PVPC."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import probatio

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    OptionsFlow,
)
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers import selector

from .api import EsiosAuthError, EsiosClient, EsiosError
from .companies import (
    COMPANY_AVERAGE,
    COMPANY_CUSTOM,
    apply_company,
    company_options,
)
from .const import (
    CONF_COMPANY,
    CONF_CONSUMPTION_KW,
    CONF_FIXED_DAILY,
    CONF_GEO,
    CONF_TAX_RATE,
    CONF_TOKEN,
    CONF_TOLL_P1,
    CONF_TOLL_P2,
    CONF_TOLL_P3,
    CONF_UPDATE_INTERVAL,
    CONF_VAT_RATE,
    DEFAULT_COMPANY,
    DEFAULT_FIXED_DAILY,
    DEFAULT_GEO,
    DEFAULT_TAX_RATE,
    DEFAULT_TOLL_P1,
    DEFAULT_TOLL_P2,
    DEFAULT_TOLL_P3,
    DEFAULT_UPDATE_INTERVAL,
    DEFAULT_VAT_RATE,
    DOMAIN,
    GEOS,
)

MADRID = ZoneInfo("Europe/Madrid")


class PvpcConfigFlow(ConfigFlow, domain=DOMAIN):
    """Alta de la integración: token de e·sios y mercado eléctrico."""

    VERSION = 1

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> "PvpcOptionsFlow":
        return PvpcOptionsFlow()

    async def async_step_user(self, user_input=None):
        errors: dict[str, str] = {}

        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")

        if user_input is not None:
            token = str(user_input[CONF_TOKEN]).strip()
            geo = int(user_input.get(CONF_GEO, DEFAULT_GEO))

            # Validación: descarga real de un día de datos.
            client = EsiosClient(
                async_get_clientsession(self.hass), token, geo
            )
            today = datetime.now(MADRID).date()
            try:
                await client.async_fetch_pvpc(today, today)
            except EsiosAuthError:
                errors["base"] = "invalid_auth"
            except EsiosError:
                errors["base"] = "cannot_connect"
            else:
                await self.async_set_unique_id(DOMAIN)
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title="PVPC (e·sios)",
                    data={CONF_TOKEN: token, CONF_GEO: geo},
                )

        # Los selectores de HA 2026.9+ exigen option values como str;
        # el id de geo se convierte a int al guardar la entrada.
        geo_options = [
            {"value": str(geo_id), "label": name} for geo_id, name in GEOS.items()
        ]
        schema = probatio.Schema(
            {
                probatio.Required(CONF_TOKEN): selector.TextSelector(),
                probatio.Optional(CONF_GEO, default=str(DEFAULT_GEO)): selector.SelectSelector(
                    selector.SelectSelectorConfig(options=geo_options)
                ),
            }
        )
        return self.async_show_form(
            step_id="user", data_schema=schema, errors=errors
        )


class PvpcOptionsFlow(OptionsFlow):
    """Opciones: modelo de coste, consumo medio y frecuencia."""

    async def async_step_init(self, user_input=None):
        if user_input is not None:
            # Con compañía elegida (o promedio), los valores numéricos los
            # fija la mini-db; «Personalizado» usa los del usuario tal cual.
            company = str(user_input.get(CONF_COMPANY, DEFAULT_COMPANY))
            user_input = apply_company(user_input, company)
            return self.async_create_entry(title="", data=user_input)

        current = {**self.config_entry.data, **self.config_entry.options}

        def default(key, fallback):
            val = current.get(key, fallback)
            return fallback if val in (None, "") else val

        pct = probatio.All(probatio.Coerce(float), probatio.Range(min=0, max=1))
        rate = probatio.All(probatio.Coerce(float), probatio.Range(min=0, max=100))

        # Desplegable de compañías: la mini-db de la integración (mismas
        # claves que companies.json) + «Promedio» + «Personalizado».
        company_choices = [
            {"value": cid, "label": cname} for cid, cname in company_options()
        ] + [
            {"value": COMPANY_AVERAGE, "label": "Promedio"},
            {"value": COMPANY_CUSTOM, "label": "Personalizado"},
        ]

        schema = probatio.Schema(
            {
                probatio.Optional(
                    CONF_COMPANY,
                    default=default(CONF_COMPANY, DEFAULT_COMPANY),
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(options=company_choices)
                ),
                probatio.Optional(
                    CONF_TOLL_P1, default=default(CONF_TOLL_P1, DEFAULT_TOLL_P1)
                ): pct,
                probatio.Optional(
                    CONF_TOLL_P2, default=default(CONF_TOLL_P2, DEFAULT_TOLL_P2)
                ): pct,
                probatio.Optional(
                    CONF_TOLL_P3, default=default(CONF_TOLL_P3, DEFAULT_TOLL_P3)
                ): pct,
                probatio.Optional(
                    CONF_TAX_RATE, default=default(CONF_TAX_RATE, DEFAULT_TAX_RATE)
                ): rate,
                probatio.Optional(
                    CONF_VAT_RATE, default=default(CONF_VAT_RATE, DEFAULT_VAT_RATE)
                ): rate,
                probatio.Optional(
                    CONF_FIXED_DAILY,
                    default=default(CONF_FIXED_DAILY, DEFAULT_FIXED_DAILY),
                ): probatio.All(probatio.Coerce(float), probatio.Range(min=0)),
                probatio.Optional(
                    CONF_CONSUMPTION_KW,
                    default=default(CONF_CONSUMPTION_KW, ""),
                ): probatio.Any(
                    probatio.All(probatio.Coerce(float), probatio.Range(min=0, max=100)),
                    "",
                ),
                probatio.Optional(
                    CONF_UPDATE_INTERVAL,
                    default=default(CONF_UPDATE_INTERVAL, DEFAULT_UPDATE_INTERVAL),
                ): probatio.All(probatio.Coerce(int), probatio.Range(min=5, max=1440)),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)