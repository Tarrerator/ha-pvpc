"""Constantes de la integración PVPC (e·sios)."""

from __future__ import annotations

DOMAIN = "pvpc"
PLATFORMS = ["sensor"]

CONF_TOKEN = "token"
CONF_GEO = "geo"
CONF_UPDATE_INTERVAL = "update_interval"
CONF_COMPANY = "company"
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
# ajústalos en Opciones cuando cambie tu factura. Corresponden a las
# categorías oficiales de factura de la CNMC; ver companies.json.
DEFAULT_TOLL_P1 = 0.097553  # costes regulados P1 punta (peajes+cargos), €/kWh
DEFAULT_TOLL_P2 = 0.029267  # costes regulados P2 llano (peajes+cargos), €/kWh
DEFAULT_TOLL_P3 = 0.003292  # costes regulados P3 valle (peajes+cargos), €/kWh
DEFAULT_TAX_RATE = 5.11269632  # impuesto especial de la electricidad, % (régimen A)
DEFAULT_VAT_RATE = 21.0  # IVA general, %
DEFAULT_FIXED_DAILY = 0.354  # término fijo ≈ €/día (potencia+margen+bono+contador)
DEFAULT_COMPANY = "gas_power"  # compañía de la mini-db usada como defecto

# Horas entre sondeos del coordinator. El coordinator decide por su
# cuenta si la consulta aporta datos nuevos; este valor solo marca el ritmo.
# Solo se admiten los pasos de UPDATE_INTERVAL_STEPS y el valor previo en
# minutos se convierte automáticamente al paso más cercano.
DEFAULT_UPDATE_INTERVAL = 24  # horas entre sondeos; solo descarga si hay datos nuevos
UPDATE_INTERVAL_STEPS = (1, 4, 8, 12, 16, 20, 24)


def position_to_hours(position):
    """Posición del deslizador (1..len(STEPS)) -> horas de intervalo."""
    try:
        pos = int(float(position))
    except (TypeError, ValueError):
        return DEFAULT_UPDATE_INTERVAL
    if pos < 1 or pos > len(UPDATE_INTERVAL_STEPS):
        return DEFAULT_UPDATE_INTERVAL
    return UPDATE_INTERVAL_STEPS[pos - 1]


def hours_to_position(hours):
    """Horas de intervalo -> posición del deslizador (defecto: última)."""
    try:
        hours = int(float(hours))
    except (TypeError, ValueError):
        return len(UPDATE_INTERVAL_STEPS)
    for index, candidate in enumerate(UPDATE_INTERVAL_STEPS):
        if candidate == hours:
            return index + 1
    return len(UPDATE_INTERVAL_STEPS)


def normalize_update_interval(value):
    """Normaliza el intervalo guardado a un paso en horas.

    Acepta horas ya válidas y valores heredados en minutos (p. ej. 30,
    720 o 1440 de versiones anteriores). Devuelve siempre un valor de
    ``UPDATE_INTERVAL_STEPS``.
    """
    try:
        number = float(value)
    except (TypeError, ValueError):
        return DEFAULT_UPDATE_INTERVAL
    if number <= 0:
        return DEFAULT_UPDATE_INTERVAL
    # Valores heredados en minutos: > 24 solo puede ser minutos.
    hours = number / 60.0 if number > 24 else number
    return min(UPDATE_INTERVAL_STEPS, key=lambda step: abs(step - hours))
