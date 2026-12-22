"""Coordinator: descarga PVPC de e·sios y aplica el modelo de coste."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from homeassistant.core import HomeAssistant
from homeassistant.helpers.update_coordinator import (
    DataUpdateCoordinator,
    UpdateFailed,
)

from .api import EsiosClient, EsiosError
from .const import DEFAULT_UPDATE_INTERVAL
from .cost import PERIOD_NAMES, CostModel

_LOGGER = logging.getLogger(__name__)

MADRID = ZoneInfo("Europe/Madrid")

WEEKDAY_NAMES = [
    "lunes",
    "martes",
    "miércoles",
    "jueves",
    "viernes",
    "sábado",
    "domingo",
]


class PvpcCoordinator(DataUpdateCoordinator):
    """Coordina la descarga y el cálculo de coste por hora.

    Mantiene tres días: ayer (referencia), hoy (precio vigente) y mañana
    (se publica la víspera ~20:45; hasta entonces viene vacío).
    """

    def __init__(
        self,
        hass: HomeAssistant,
        client: EsiosClient,
        model: CostModel,
        update_interval: int = DEFAULT_UPDATE_INTERVAL,
    ) -> None:
        super().__init__(
            hass,
            _LOGGER,
            name="pvpc",
            update_interval=timedelta(minutes=update_interval),
        )
        self.client = client
        self.model = model

    async def _async_update_data(self) -> dict:
        now = datetime.now(MADRID)
        today = now.date()
        try:
            days, updated = await self.client.async_fetch_pvpc(
                today - timedelta(days=1), today + timedelta(days=1)
            )
        except EsiosError as err:
            raise UpdateFailed(str(err)) from err

        data: dict = {"updated_at": updated, "fetched_at": now.isoformat()}
        for key, day in (
            ("yesterday", today - timedelta(days=1)),
            ("today", today),
            ("tomorrow", today + timedelta(days=1)),
        ):
            data[key] = self._build_day(
                days.get(day.isoformat(), {}), day
            )
        return data

    def _build_day(self, hours: dict, day: datetime) -> dict:
        """Convierte las horas crudas en filas con coste total aplicado."""
        rows = []
        for hour_key in sorted(hours):
            cell = hours[hour_key]
            period = cell["period"]
            eur_mwh = cell["eur_mwh"]
            total_kwh = self.model.total_per_kwh(eur_mwh, period)
            row = {
                "hour": hour_key,
                "period": period,
                "period_name": PERIOD_NAMES.get(period, ""),
                "eur_mwh": round(eur_mwh, 2),
                "eur_kwh": round(eur_mwh / 1000.0, 5),
                "total_kwh": round(total_kwh, 5),
            }
            if self.model.consumption_kw:
                row["eur_per_hour"] = round(
                    total_kwh * self.model.consumption_kw, 4
                )
            rows.append(row)

        stats = None
        if rows:
            totals = [row["total_kwh"] for row in rows]
            cheapest = min(rows, key=lambda row: row["total_kwh"])
            most_expensive = max(rows, key=lambda row: row["total_kwh"])
            stats = {
                "hours": len(rows),
                "avg_total_kwh": round(sum(totals) / len(totals), 5),
                "min": {
                    "hour": cheapest["hour"],
                    "total_kwh": cheapest["total_kwh"],
                },
                "max": {
                    "hour": most_expensive["hour"],
                    "total_kwh": most_expensive["total_kwh"],
                },
            }

        return {
            "date": day.date().isoformat(),
            "weekday": WEEKDAY_NAMES[day.weekday()],
            "hours": rows,
            "stats": stats,
        }
