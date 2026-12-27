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
from homeassistant.data_entry_flow import Optional as FlowOptional
from homeassistant.data_entry_flow import section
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
    UPDATE_INTERVAL_STEPS,
    hours_to_position,
    normalize_update_interval,
    position_to_hours,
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
    """Opciones: modelo de coste, consumo medio y frecuencia.

    Un único paso con secciones categorizadas:
    - Operadora (preselección o personalizado)
    - Costes regulados (peajes)
    - Impuestos
    - Costes fijos
    - Consumo y actualización

    Con operadora preseleccionada, los valores se aplican automáticamente;
    con «Personalizado», el usuario los edita.
    """

    def _current(self):
        return {**self.config_entry.data, **self.config_entry.options}

    def _default(self, key, fallback):
        val = self._current().get(key, fallback)
        return fallback if val in (None, "") else val

    def _company_choices(self):
        return [
            {"value": cid, "label": cname} for cid, cname in company_options()
        ] + [
            {"value": COMPANY_AVERAGE, "label": "Promedio (media de la tabla)"},
            {"value": COMPANY_CUSTOM, "label": "Personalizado"},
        ]

    async def async_step_init(self, user_input=None):
        """Paso único: operadora, peajes, impuestos, fijos, consumo."""
        company = self._default(CONF_COMPANY, DEFAULT_COMPANY)
        current = self._current()

        def default(key, fallback):
            val = current.get(key, fallback)
            return fallback if val in (None, "") else val

        if user_input is not None:
            # Extraer los valores de las secciones anidadas.
            data = {
                CONF_COMPANY: user_input.get(CONF_COMPANY, DEFAULT_COMPANY)
            }
            
            # Sección: costes regulados.
            regulada = user_input.get("regulada", {})
            data[CONF_TOLL_P1] = regulada.get(CONF_TOLL_P1, DEFAULT_TOLL_P1)
            data[CONF_TOLL_P2] = regulada.get(CONF_TOLL_P2, DEFAULT_TOLL_P2)
            data[CONF_TOLL_P3] = regulada.get(CONF_TOLL_P3, DEFAULT_TOLL_P3)
            
            # Sección: impuestos.
            impuestos = user_input.get("impuestos", {})
            data[CONF_TAX_RATE] = impuestos.get(CONF_TAX_RATE, DEFAULT_TAX_RATE)
            data[CONF_VAT_RATE] = impuestos.get(CONF_VAT_RATE, DEFAULT_VAT_RATE)
            
            # Sección: costes fijos.
            fijos = user_input.get("fijos", {})
            data[CONF_FIXED_DAILY] = fijos.get(CONF_FIXED_DAILY, DEFAULT_FIXED_DAILY)
            
            # Sección: consumo y actualización.
            avance = user_input.get("avance", {})
            consumption = avance.get(CONF_CONSUMPTION_KW)
            # Si el campo está vacío o es None, usar 0.0 (valor por defecto).
            data[CONF_CONSUMPTION_KW] = (
                float(consumption)
                if consumption not in (None, "")
                else 0.0
            )
            # La posición del deslizador (1..7) se traduce a horas.
            data[CONF_UPDATE_INTERVAL] = int(
                position_to_hours(
                    avance.get(
                        CONF_UPDATE_INTERVAL,
                        hours_to_position(DEFAULT_UPDATE_INTERVAL),
                    )
                )
            )
            
            # Si la compañía no es "Personalizado", aplicar sus valores.
            if data[CONF_COMPANY] != COMPANY_CUSTOM:
                data = apply_company(data, data[CONF_COMPANY])
            
            return self.async_create_entry(title="", data=data)

        # Schema con secciones categorizadas.
        schema = probatio.Schema(
            {
                # Sección: operadora.
                probatio.Optional(
                    CONF_COMPANY,
                    default=company,
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=self._company_choices(),
                        mode="dropdown",
                    )
                ),
                # Sección: costes regulados (visible solo si personalizado).
                FlowOptional(
                    "regulada",
                    visible={
                        "field": CONF_COMPANY,
                        "value": COMPANY_CUSTOM,
                    },
                ): section(
                    probatio.Schema(
                        {
                            probatio.Optional(
                                CONF_TOLL_P1,
                                default=default(CONF_TOLL_P1, DEFAULT_TOLL_P1),
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=0.0,
                                    max=1.0,
                                    step=0.001,
                                    mode=selector.NumberSelectorMode.BOX,
                                    unit_of_measurement="€/kWh",
                                )
                            ),
                            probatio.Optional(
                                CONF_TOLL_P2,
                                default=default(CONF_TOLL_P2, DEFAULT_TOLL_P2),
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=0.0,
                                    max=1.0,
                                    step=0.001,
                                    mode=selector.NumberSelectorMode.BOX,
                                    unit_of_measurement="€/kWh",
                                )
                            ),
                            probatio.Optional(
                                CONF_TOLL_P3,
                                default=default(CONF_TOLL_P3, DEFAULT_TOLL_P3),
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=0.0,
                                    max=1.0,
                                    step=0.001,
                                    mode=selector.NumberSelectorMode.BOX,
                                    unit_of_measurement="€/kWh",
                                )
                            ),
                        }
                    ),
                    options={"collapsed": False},
                ),
                # Sección: impuestos (visible solo si personalizado).
                FlowOptional(
                    "impuestos",
                    visible={
                        "field": CONF_COMPANY,
                        "value": COMPANY_CUSTOM,
                    },
                ): section(
                    probatio.Schema(
                        {
                            probatio.Optional(
                                CONF_TAX_RATE,
                                default=default(CONF_TAX_RATE, DEFAULT_TAX_RATE),
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=0.0,
                                    max=100.0,
                                    step=0.01,
                                    mode=selector.NumberSelectorMode.BOX,
                                    unit_of_measurement="%",
                                )
                            ),
                            probatio.Optional(
                                CONF_VAT_RATE,
                                default=default(CONF_VAT_RATE, DEFAULT_VAT_RATE),
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=0.0,
                                    max=100.0,
                                    step=0.01,
                                    mode=selector.NumberSelectorMode.BOX,
                                    unit_of_measurement="%",
                                )
                            ),
                        }
                    ),
                    options={"collapsed": False},
                ),
                # Sección: costes fijos (visible solo si personalizado).
                FlowOptional(
                    "fijos",
                    visible={
                        "field": CONF_COMPANY,
                        "value": COMPANY_CUSTOM,
                    },
                ): section(
                    probatio.Schema(
                        {
                            probatio.Optional(
                                CONF_FIXED_DAILY,
                                default=default(
                                    CONF_FIXED_DAILY, DEFAULT_FIXED_DAILY
                                ),
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=0.0,
                                    max=100.0,
                                    step=0.001,
                                    mode=selector.NumberSelectorMode.BOX,
                                    unit_of_measurement="€/día",
                                )
                            ),
                        }
                    ),
                    options={"collapsed": False},
                ),
                # Sección: consumo y actualización (siempre visible).
                probatio.Optional(
                    "avance",
                ): section(
                    probatio.Schema(
                        {
                            probatio.Optional(
                                CONF_CONSUMPTION_KW,
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=0.0,
                                    max=100.0,
                                    step=0.1,
                                    mode=selector.NumberSelectorMode.BOX,
                                    unit_of_measurement="kW",
                                )
                            ),
                            probatio.Optional(
                                CONF_UPDATE_INTERVAL,
                                default=str(
                                    hours_to_position(
                                        normalize_update_interval(
                                            default(
                                                CONF_UPDATE_INTERVAL,
                                                DEFAULT_UPDATE_INTERVAL,
                                            )
                                        )
                                    )
                                ),
                            ): selector.NumberSelector(
                                selector.NumberSelectorConfig(
                                    min=1,
                                    max=len(UPDATE_INTERVAL_STEPS),
                                    step=1,
                                    mode=selector.NumberSelectorMode.SLIDER,
                                )
                            ),
                        }
                    ),
                    options={"collapsed": False},
                ),
            }
        )

        return self.async_show_form(
            step_id="init",
            data_schema=schema,
        )