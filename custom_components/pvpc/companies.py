"""Mini-db de parámetros de coste por comercializadora.

Cada compañía concentra en un único bloque los valores validados contra
sus facturas: peajes de acceso y cargos (costes regulados), impuestos y
cargos fijos del término fijo. El flujo de opciones usa esta tabla para
rellenar y bloquear los campos al elegir compañía, y para calcular el
promedio de toda la tabla.

Las claves numéricas son las categorías oficiales de factura de la CNMC
(energía de mercado, costes regulados, margen del comercializador,
impuestos), con el término variable de energía fuera de esta tabla: ese
valor llega del mercado vía e·sios.
"""

from __future__ import annotations

import json
from pathlib import Path

DB_PATH = Path(__file__).parent / "companies.json"

COMPANY_CUSTOM = "custom"
COMPANY_AVERAGE = "average"

# Claves numéricas gestionadas por la tabla (una por concepto de factura).
NUMERIC_KEYS = (
    "toll_p1",
    "toll_p2",
    "toll_p3",
    "tax_rate",
    "vat_rate",
    "fixed_daily",
)


def load_companies() -> list[dict]:
    """Devuelve la tabla de referencia; lista vacía si el fichero falta."""
    try:
        data = json.loads(DB_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    companies = data.get("companies")
    return companies if isinstance(companies, list) else []


def company_options() -> list[tuple[str, str]]:
    """Pares (id, nombre) de las compañías de la tabla, en su orden."""
    return [(c["id"], c.get("name", c["id"])) for c in load_companies()]


def company_name(company_id: str) -> str:
    """Nombre legible de una compañía; el propio id si no está en la tabla."""
    for company in load_companies():
        if company.get("id") == company_id:
            return company.get("name", company_id)
    return company_id


def resolve(company_id: str) -> dict | None:
    """Valores de una compañía, o el promedio de toda la tabla.

    Devuelve None en modo «custom»: se usan tal cual los valores que
    introdujo el usuario.
    """
    if company_id == COMPANY_CUSTOM:
        return None
    companies = load_companies()
    if not companies:
        return None
    if company_id == COMPANY_AVERAGE:
        pool = companies
    else:
        match = [c for c in companies if c.get("id") == company_id]
        if not match:
            return None
        pool = match
    out: dict[str, float] = {}
    for key in NUMERIC_KEYS:
        values = [float(c[key]) for c in pool if key in c]
        if values:
            out[key] = sum(values) / len(values)
    return out


def apply_company(user_input: dict, company_id: str) -> dict:
    """Sobrescribe las claves numéricas con los valores de la tabla.

    En modo «custom» (o con tabla vacía) devuelve la entrada tal cual.
    """
    resolved = resolve(company_id)
    if not resolved:
        return user_input
    return {**user_input, **resolved}