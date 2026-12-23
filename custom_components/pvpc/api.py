"""Cliente asíncrono de la API de e·sios (Red Eléctrica de España).

Token personal gratuito: https://www.esios.ree.es/es/token

El PVPC 2.0TD publica el término de energía activa en tres indicadores,
uno por periodo tarifario. Cada indicador publica únicamente las horas de
su periodo, así que la serie horaria completa es la unión de los tres y el
periodo de cada hora queda determinado por el indicador que la emite.

Los precios del día D se publican la víspera sobre las 20:15 hora
peninsular (el mercado diario cierra a las 20:00; la serie queda
cerrada hacia las 20:46). La integración hace una sola consulta al
día, a las 21:00, cuando la tarifa de mañana ya está publicada; el
sondeo periódico no descarga si los datos guardados son posteriores a
ese corte, para no malgastar peticiones del servicio público.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import aiohttp

from .const import (
    API_ACCEPT,
    API_BASE,
    API_TIMEOUT,
    PVPC_INDICATORS,
)

_LOGGER = logging.getLogger(__name__)

MADRID = ZoneInfo("Europe/Madrid")
# Margen en la ventana UTC para no perder horas borde por el cambio de
# offset UTC/local.
BUFFER = timedelta(hours=3)
RETRY_DELAYS = (0, 2, 6, 15)


class EsiosError(Exception):
    """Fallo de red, HTTP 5xx o 429 agotados los reintentos."""


class EsiosAuthError(EsiosError):
    """La API rechazó el token (HTTP 401/403)."""


class EsiosClient:
    """Cliente mínimo de e·sios para la serie horaria PVPC."""

    def __init__(self, session: aiohttp.ClientSession, token: str, geo: int):
        self._session = session
        self._token = token.strip()
        self._geo = geo

    @property
    def geo(self) -> int:
        return self._geo

    @staticmethod
    def _utc_window(start_day: date, end_day: date) -> tuple[str, str]:
        """Ventana UTC que cubre con margen los días locales dados."""
        start = datetime(
            start_day.year, start_day.month, start_day.day, tzinfo=MADRID
        ) - BUFFER
        end = (
            datetime(end_day.year, end_day.month, end_day.day, tzinfo=MADRID)
            + timedelta(days=1)
            + BUFFER
        )
        fmt = "%Y-%m-%dT%H:%M:%SZ"
        return start.astimezone(timezone.utc).strftime(fmt), end.astimezone(
            timezone.utc
        ).strftime(fmt)

    async def _get(self, path: str) -> dict:
        """GET con reintentos y backoff para 429/5xx y errores de red."""
        url = API_BASE + path
        headers = {
            "Accept": API_ACCEPT,
            "Content-Type": "application/json",
            "x-api-key": self._token,
        }
        timeout = aiohttp.ClientTimeout(total=API_TIMEOUT)
        last_err: EsiosError | None = None
        for delay in RETRY_DELAYS:
            if delay:
                await asyncio.sleep(delay)
            try:
                async with self._session.get(
                    url, headers=headers, timeout=timeout
                ) as resp:
                    if resp.status in (401, 403):
                        raise EsiosAuthError(
                            f"e·sios rechazó el token (HTTP {resp.status}). "
                            "Solicita uno nuevo en "
                            "https://www.esios.ree.es/es/token"
                        )
                    if resp.status == 429 or resp.status >= 500:
                        last_err = EsiosError(f"HTTP {resp.status} en {path}")
                        continue
                    resp.raise_for_status()
                    return await resp.json()
            except EsiosAuthError:
                raise
            except (aiohttp.ClientError, asyncio.TimeoutError) as err:
                last_err = EsiosError(f"error de red en {path}: {err}")
                continue
        raise last_err or EsiosError(f"fallo desconocido en {path}")

    async def async_fetch_pvpc(
        self, start_day: date, end_day: date
    ) -> tuple[dict[str, dict[str, dict]], str | None]:
        """Descarga la serie horaria PVPC uniendo 1003+1004+1005.

        Devuelve ({fecha_iso: {hora: {"period", "eur_mwh"}}}, updated_at).
        """
        start_utc, end_utc = self._utc_window(start_day, end_day)
        by_date: dict[str, dict[str, dict]] = {}
        updated: str | None = None

        for indicator_id, period in PVPC_INDICATORS.items():
            path = (
                f"/indicators/{indicator_id}"
                f"?start_date={start_utc}&end_date={end_utc}"
            )
            data = await self._get(path)
            indicator = data.get("indicator") or {}
            values_updated = indicator.get("values_updated_at")
            if values_updated and (updated is None or values_updated > updated):
                updated = values_updated

            for value in indicator.get("values") or []:
                if value.get("geo_id") != self._geo:
                    continue
                raw = value.get("value")
                dt_raw = value.get("datetime")
                if raw is None or not dt_raw:
                    continue
                try:
                    dt = datetime.fromisoformat(dt_raw)
                except ValueError:
                    continue
                day = dt.date()
                if not (start_day <= day <= end_day):
                    continue
                hours = by_date.setdefault(day.isoformat(), {})
                # Hora duplicada entre periodos: se conserva la primera.
                hours.setdefault(
                    dt.strftime("%H:%M"),
                    {"period": period, "eur_mwh": float(raw)},
                )

        return by_date, updated
