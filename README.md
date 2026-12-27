# ha-pvpc

Integración de Home Assistant para el **precio horario de la electricidad
regulada en España (PVPC 2.0TD)**. Obtiene los datos de la API de e·sios
(Red Eléctrica de España) y calcula el **coste total por hora** aplicando
un modelo de coste completo: energía + peajes + impuestos.

[![HACS Default](https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=for-the-badge)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Tarrerator&repository=ha-pvpc&category=integration)
[![Version](https://img.shields.io/github/v/release/Tarrerator/ha-pvpc?style=for-the-badge&color=brightgreen)](https://github.com/Tarrerator/ha-pvpc/releases)
[![License](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](LICENSE)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2026.9%2B-41BDF5.svg?style=for-the-badge&logo=homeassistant)](https://www.home-assistant.io/)

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Tarrerator&repository=ha-pvpc&category=integration)

![Tarjeta PVPC: gráfica del coste horario por periodo, media, hora más barata y hora más cara](images/pvpc-card.png)

![Tarjeta PVPC con el rango 3-8 h: la franja más barata (verde) y la más cara (rojo) quedan marcadas en la gráfica](images/pvpc-card-range.png)

## ¿Qué hace?

- Crea dos sensores:
  - `sensor.pvpc_price`: precio de energía de la hora en curso (€/kWh).
  - `sensor.pvpc_cost`: coste total de la hora en curso (€/kWh), con
    peajes e impuestos.
- Expone las **series horarias de hoy, mañana y ayer** en los atributos
  de los sensores (periodo P1/P2/P3, precio de energía y coste total por
  hora), listas para automatizaciones y plantillas.
- Consulta la API **una sola vez al día** (a las 21:00, cuando e·sios
  publica la tarifa del día siguiente). Sin polling redundante: el
  mercado es un servicio público y conviene respetarlo.
- Aplica un **modelo de coste regulable** desde la UI, con valores por
  defecto validados contra facturas españolas reales de 2026.

La visualización en dashboard es la tarjeta
**[ha-pvpc-card](https://github.com/Tarrerator/ha-pvpc-card)**, que se
instala por separado y solo se encarga de leer la entidad y dibujar.

Publicación pensada para el [Marketplace de Home Assistant](https://contributors.home-assistant.io/marketplace/),
el catálogo oficial integrado en HA 2026.11+ (Ajustes → Marketplace),
mismo formato que HACS.

## Características

- **Integración nativa** con config flow y options flow estandar.
- **Mini-db de comercializadoras**: elige tu compañía en las opciones y
  sus valores se rellenan y bloquean. «Personalizado» libera la edición
  y «Promedio» usa la media de la tabla de referencia.
- **Opciones categorizadas** según las categorías oficiales de la factura
  de la CNMC: costes regulados (peajes), impuestos, costes fijos y
  consumo/actualización.
- **Multilingüe**: castellano, inglés, catalán (también valenciano),
  gallego y euskara.
- **Sin dependencias adicionales**: solo usa `aiohttp`, que ya incluye
  Home Assistant.

## Requisitos

- Home Assistant **2026.9 o superior**. El config flow usa `probatio`, la
  librería de validación del core que sustituyó a voluptuous; en
  versiones anteriores el flujo de configuración falla con
  `400: Bad Request`. Verificado en 2026.12.3.
- Token de e·sios, gratuito: [https://www.esios.ree.es/es/token](https://www.esios.ree.es/es/token)
  (llega por email en 1-2 minutos).

## Instalación

### 1. Añadir el repositorio a HACS

1. HACS → **Integraciones** → menú ⋮ →
   **Repositorios personalizados**.
2. Añade `https://github.com/Tarrerator/ha-pvpc` con categoría
   *Integration*.

### 2. Instalar la integración

1. Instala **PVPC (e·sios)** desde HACS.
2. Reinicia Home Assistant.

### 3. Configurar

1. Ajustes → Dispositivos y servicios → **Añadir integración** →
   **PVPC (e·sios)**.
2. Pega tu token de e·sios y elige el mercado eléctrico (península,
   Canarias, Baleares, Ceuta o Melilla).

La alta **valida el token con una descarga real** antes de guardarlo, así
que si algo falla lo sabes al instante.

![Configuración de la integración](images/pvpc-config.png)

## Opciones (modelo de coste)

Todos los valores de coste se editan en **Ajustes → Dispositivos y
servicios → PVPC → Opciones**. Al guardar, la entidad se recarga sin
reiniciar Home Assistant.

![Opciones de la integración: comercializadora, peajes, impuestos, fijos y consumo](images/pvpc-options.png)

| Clave | Defecto | Descripción |
|---|---|---|
| `company` | gas_power | Comercializadora de la mini-db; «average» (promedio) y «custom» (manual) |
| `toll_p1` | 0,097553 €/kWh | Peaje de energía, periodo punta |
| `toll_p2` | 0,029267 €/kWh | Peaje de energía, periodo llano |
| `toll_p3` | 0,003292 €/kWh | Peaje de energía, periodo valle |
| `tax_rate` | 5,11269632 % | Impuesto de la electricidad (régimen A) |
| `vat_rate` | 21 % | IVA |
| `fixed_daily` | 0,354 €/día | Cargos fijos (potencia + bono social + contador) |
| `consumption_kw` | sin definir | Consumo medio para estimar €/h |
| `update_interval` | 24 h | Frecuencia de descarga de e·sios (1, 4, 8, 12, 16, 20 o 24 h) |

## Modelo de coste

El coste marginal de cada hora se calcula así:

```
total_€/kWh = (energía_€/kWh + peaje_periodo) × (1 + impuesto) × (1 + IVA)
```

Con los valores por defecto, el multiplicador de impuestos es
`1,0511269632 × 1,21 ≈ 1,2719`.

Los periodos tarifarios (península): fines de semana y festivos son P3
todo el día; en laborable P1 = 10:00-14:00 y 18:00-22:00, P2 = 08:00-10:00,
14:00-18:00 y 22:00-24:00, P3 = 00:00-08:00. En la práctica la integración
usa el periodo que emite la API, que es la fuente autorizada.

> **Aviso regulatorio**: los peajes, el impuesto y el IVA cambian con la
> regulación. Los valores por defecto están validados contra facturas
> españolas reales de 2026, pero ajústalos a tu factura cuando cambien.

## Ejemplos

Hora más barata del día por debajo de un umbral:

```yaml
template:
  - binary_sensor:
      - name: "PVPC hora barata"
        state: >
          {{ (state_attr('sensor.pvpc_price', 'today')
              | selectattr('hour', 'eq', now().strftime('%H:00'))
              | map(attribute='total_kwh') | first | default(1)) < 0.10 }}
```

Precio de energía de mañana:

```jinja
{{ state_attr('sensor.pvpc_price', 'tomorrow')[6]['eur_kwh'] }}
```

## Tarjeta (visualización)

La gráfica se muestra con la tarjeta
**[ha-pvpc-card](https://github.com/Tarrerator/ha-pvpc-card)**, instalada
por separado vía HACS (categoría *Panel de control*). La integración solo
aporta los datos; la tarjeta solo dibuja.

![Editor de la tarjeta](images/pvpc-card-config.png)

Puedes elegir una preselección por comercializadora o configurar peajes e impuestos a mano (opción **Personalizado**). Si no rellenas el consumo medio, la tarjeta sigue funcionando y muestra el precio en €/kWh.

### Rangos máx/min (`range_hours`)

Con `range_hours: "3-8"` la gráfica marca con fondo semitransparente la franja más barata (verde) y la más cara (rojo) dentro de ese rango, y las estadísticas del pie (media, más barata, más cara) describen el rango en lugar del día completo. Vacío equivale al día completo.

```yaml
type: custom:pvpc-card
entity: sensor.pvpc_price
mode: cost
consumption_kw: 0.9
range_hours: "3-8"
```

## Desarrollo

```bash
python3 tests/test_cost.py          # modelo de coste
python3 tests/test_coordinator.py   # coordinator (stubs de HA)
python3 tests/test_companies.py     # mini-db de compañías
python3 tests/test_config_flow.py   # config flow (requiere probatio)
```

Los tests de la tarjeta viven en
[ha-pvpc-card](https://github.com/Tarrerator/ha-pvpc-card).

## Estructura

```
custom_components/pvpc/   Integración (config flow, coordinator, sensores)
custom_components/pvpc/companies.json   Mini-db de comercializadoras
custom_components/pvpc/translations/   Textos del flujo
tests/                    Tests del coste, coordinator, mini-db y config flow
images/                   Capturas del README
hacs.json                 Metadatos HACS
```

## Licencia

MIT. Ver [LICENSE](LICENSE).