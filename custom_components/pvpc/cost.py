"""Modelo de coste PVPC: peajes, impuestos y coste horario.

Lógica pura, sin dependencias de Home Assistant, testeable de forma
aislada. Los valores por defecto están validados contra facturas
españolas reales (PVPC 2.0TD, península, ene-nov 2026).

Coste marginal por hora::

    total_€/kWh = (energía_€/kWh + peaje_periodo) × (1 + impuesto) × (1 + IVA)

Los cargos fijos (potencia, bono social, contador) no dependen de la hora
y se excluyen del desglose horario; se informan aparte.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from .const import (
    CONF_CONSUMPTION_KW,
    CONF_FIXED_DAILY,
    CONF_TAX_RATE,
    CONF_TOLL_P1,
    CONF_TOLL_P2,
    CONF_TOLL_P3,
    CONF_VAT_RATE,
    DEFAULT_FIXED_DAILY,
    DEFAULT_TAX_RATE,
    DEFAULT_TOLL_P1,
    DEFAULT_TOLL_P2,
    DEFAULT_TOLL_P3,
    DEFAULT_VAT_RATE,
)

# Franjas horarias de los periodos en día laborable (península y baleares).
# Fines de semana y festivos: P3 (valle) todo el día.
# Ceuta y Melilla tienen horarios diferentes: allí se usa siempre el
# periodo que devuelve la API, nunca esta tabla.
WEEKDAY_PERIODS = (
    (0, "P3"),   # 00:00-08:00 valle
    (8, "P2"),   # 08:00-10:00 llano
    (10, "P1"),  # 10:00-14:00 punta
    (14, "P2"),  # 14:00-18:00 llano
    (18, "P1"),  # 18:00-22:00 punta
    (22, "P2"),  # 22:00-24:00 llano
)

PERIOD_NAMES = {"P1": "punta", "P2": "llano", "P3": "valle"}


@dataclass(frozen=True)
class CostModel:
    """Parámetros del modelo de coste (editables en Opciones)."""

    toll_p1: float = DEFAULT_TOLL_P1
    toll_p2: float = DEFAULT_TOLL_P2
    toll_p3: float = DEFAULT_TOLL_P3
    tax_pct: float = DEFAULT_TAX_RATE
    vat_pct: float = DEFAULT_VAT_RATE
    fixed_daily: float = DEFAULT_FIXED_DAILY
    consumption_kw: float | None = None

    @property
    def tolls(self) -> dict[str, float]:
        return {"P1": self.toll_p1, "P2": self.toll_p2, "P3": self.toll_p3}

    def total_per_kwh(self, eur_mwh: float, period: str) -> float:
        """Coste total €/kWh de una hora: energía + peaje + impuestos."""
        toll = self.tolls.get(period, 0.0)
        return (
            (eur_mwh / 1000.0 + toll)
            * (1 + self.tax_pct / 100.0)
            * (1 + self.vat_pct / 100.0)
        )

    def as_dict(self) -> dict:
        return {
            "toll_p1": self.toll_p1,
            "toll_p2": self.toll_p2,
            "toll_p3": self.toll_p3,
            "tax_pct": self.tax_pct,
            "vat_pct": self.vat_pct,
            "fixed_daily": self.fixed_daily,
            "consumption_kw": self.consumption_kw,
        }

    @classmethod
    def from_options(cls, options: dict) -> "CostModel":
        """Construye el modelo desde entry.data + entry.options."""

        def num(key: str, default: float) -> float:
            val = options.get(key, default)
            try:
                return float(val)
            except (TypeError, ValueError):
                return default

        consumption = options.get(CONF_CONSUMPTION_KW)
        return cls(
            toll_p1=num(CONF_TOLL_P1, DEFAULT_TOLL_P1),
            toll_p2=num(CONF_TOLL_P2, DEFAULT_TOLL_P2),
            toll_p3=num(CONF_TOLL_P3, DEFAULT_TOLL_P3),
            tax_pct=num(CONF_TAX_RATE, DEFAULT_TAX_RATE),
            vat_pct=num(CONF_VAT_RATE, DEFAULT_VAT_RATE),
            fixed_daily=num(CONF_FIXED_DAILY, DEFAULT_FIXED_DAILY),
            consumption_kw=(
                float(consumption)
                if consumption not in (None, "")
                else None
            ),
        )


def period_from_schedule(dt: datetime) -> str:
    """Periodo tarifario según el calendario (día laborable península).

    Solo sirve como respaldo; los datos publicados traen el periodo real
    según el indicador de e·sios que los emitió.
    """
    if dt.weekday() >= 5:  # sábado, domingo
        return "P3"
    period = "P3"
    for threshold, candidate in WEEKDAY_PERIODS:
        if dt.hour >= threshold:
            period = candidate
    return period
