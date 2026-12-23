"""Constantes de la integración PVPC (e·sios)."""

from __future__ import annotations

DOMAIN = "pvpc"
PLATFORMS = ["sensor"]

CONF_TOKEN = "token"
CONF_GEO = "geo"
CONF_UPDATE_INTERVAL = "update_interval"
CONF_TOLL_P1 = "toll_p1"
CONF_TOLL_P2 = "toll_p2"
CONF_TOLL_P3 = "toll_p3"
CONF_TAX_RATE = "tax_rate"
CONF_VAT_RATE = "vat_rate"
CONF_FIXED_DAILY = "fixed_daily"
CONF_CONSUMPTION_KW = "consumption_kw"

API_BASE = "https://api.esios.ree.es"
API_ACCEPT = "application/json; application/vnd.esios-api-v1+json"
API_TIMEOUT = 60

# Indicadores PVPC 2.0TD: término de facturación de energía activa por
# periodo. Cada indicador publica únicamente las horas de su periodo
# (verificado en vivo: 1003 solo emite P1, 1004 solo P2, 1005 solo P3).
PVPC_INDICATORS = {1003: "P1", 1004: "P2", 1005: "P3"}

GEOS = {
    8741: "Península",
    8742: "Canarias",
    8743: "Baleares",
    8744: "Ceuta",
    8745: "Melilla",
}
DEFAULT_GEO = 8741

# Modelo de coste por defecto, validado contra facturas españolas reales
# (ene-nov 2026, PVPC 2.0TD península). Cambian con la regulación:
# ajústalos en Opciones cuando cambie tu factura.
DEFAULT_TOLL_P1 = 0.097553  # peaje de energía P1 punta, €/kWh
DEFAULT_TOLL_P2 = 0.029267  # peaje de energía P2 llano, €/kWh
DEFAULT_TOLL_P3 = 0.003292  # peaje de energía P3 valle, €/kWh
DEFAULT_TAX_RATE = 5.11269632  # impuesto de la electricidad, % (régimen A)
DEFAULT_VAT_RATE = 21.0  # IVA general, %
DEFAULT_FIXED_DAILY = 0.354  # cargos fijos ≈ €/día (potencia+bono+contador)

DEFAULT_UPDATE_INTERVAL = 30  # minutos entre sondeos; solo descarga si hay datos nuevos
