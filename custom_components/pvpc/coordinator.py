"""Coordinator: descarga PVPC de e·sios y aplica el modelo de coste."""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from homeassistant.core import HomeAssistant
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers.update_coordinator import (
    DataUpdateCoordinator,
    UpdateFailed,
)

from .api import EsiosClient, EsiosError
from .const import DEFAULT_UPDATE_INTERVAL
from .cost import PERIOD_NAMES, CostModel

_LOGGER = logging.getLogger(__name__)

MADRID = ZoneInfo("Europe/Madrid")

# El mercado diario cierra a las 20:00 y e·sios publica la tarifa del
# día siguiente sobre las 20:15 hora peninsular. Una sola consulta al
# día, a las 21:00: la serie ya está publicada y cerrada, y no cambia
# hasta el corte siguiente.
PUBLISH_HOUR = 21
PUBLISH_REFRESH_DELAY_MIN = 0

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
    (se publica sobre las 20:15; hasta entonces viene vacío). Una sola
    consulta al día a las 21:00 trae la serie completa: la tarifa de
    mañana ya está publicada y cerrada hacia las 20:46. El sondeo
    periódico no descarga nada si los datos guardados son posteriores al
    último corte de las 21:00; solo reintenta si la consulta programada
    falló, para no malgastar peticiones de un servicio público.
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
        self._stopped = False
        self._publish_handle = None
        self._schedule_publish_refresh()

    # ---- consulta única diaria a las 21:00 ----

    def _seconds_until_next_publish(self) -> float:
        now = datetime.now(MADRID)
        target = now.replace(
            hour=PUBLISH_HOUR,
            minute=PUBLISH_REFRESH_DELAY_MIN,
            second=0,
            microsecond=0,
        )
        if now >= target:
            target += timedelta(days=1)
        return (target - now).total_seconds()

    def _schedule_publish_refresh(self) -> None:
        self._publish_handle = async_call_later(
            self.hass,
            self._seconds_until_next_publish(),
            self._async_publish_refresh,
        )

    async def _async_publish_refresh(self, _now=None) -> None:
        if self._stopped:
            return
        _LOGGER.info(
            "Refresco programado tras la publicación de las %02d:00",
            PUBLISH_HOUR,
        )
        await self.async_request_refresh()
        self._schedule_publish_refresh()

    def cancel_publish_refresh(self) -> None:
        """Cancela el refresco puntual al descargar la entrada."""
        self._stopped = True
        if self._publish_handle is not None:
            self._publish_handle()
            self._publish_handle = None

    def _fetch_needed(self, now: datetime) -> bool:
        """True si hay datos nuevos que descargar.

        La serie del día D queda cerrada hacia las 20:46 del día D-1 y
        no cambia hasta el corte de las 21:00 del día D. Si ya existe
        una descarga posterior a ese corte, consultar de nuevo sería
        gastar una petición inútil contra el servicio público.
        """
        if self.data is None:
            return True
        cutoff = now.replace(
            hour=PUBLISH_HOUR, minute=0, second=0, microsecond=0
        )
        if now < cutoff:
            return False
        fetched = self.data.get("fetched_at")
        if not fetched:
            return True
        try:
            fetched_dt = datetime.fromisoformat(fetched)
        except ValueError:
            return True
        return fetched_dt < cutoff

    async def _async_update_data(self) -> dict:
        now = datetime.now(MADRID)
        if not self._fetch_needed(now):
            _LOGGER.debug("Datos vigentes tras el corte; se omite la consulta")
            return self.data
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

    def _build_day(self, hours: dict, day: date) -> dict:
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
            "date": day.isoformat(),
            "weekday": WEEKDAY_NAMES[day.weekday()],
            "hours": rows,
            "stats": stats,
        }
