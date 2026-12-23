# ha-pvpc

Integración de Home Assistant para el **precio horario de la electricidad
regulada en España (PVPC 2.0TD)**, con datos de la API de e·sios (Red
Eléctrica de España), aplicación del **modelo de coste completo** (energía
+ peajes + impuestos) y una **tarjeta Lovelace** con la gráfica del coste
total por hora.

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Tarrerator&repository=ha-pvpc&category=integration)

![Tarjeta pvpc-card en el dashboard: gráfica del coste horario por periodo, media, hora más barata y hora más cara](images/pvpc-card.png)

## Características

- **Integración nativa** (config flow + options flow) con dos sensores:
  - `sensor.pvpc_price`: precio de energía de la hora en curso (€/kWh).
  - `sensor.pvpc_cost`: coste total de la hora en curso (€/kWh), energía +
    peajes + impuestos, calculado con el modelo de coste.
- **Series horarias en atributos**: `today`, `tomorrow` y `yesterday`, con
  periodo (P1/P2/P3), precio de energía y coste total por hora, listas para
  automatizaciones y plantillas.
- **Modelo de coste regulable**: peajes por periodo, impuesto de la
  electricidad, IVA, cargos fijos y consumo medio, todos editables desde la
  UI. Valores por defecto validados contra facturas españolas reales de
  2026.
- **Mini-db de comercializadoras**: en las opciones se elige la compañía
  (de momento, Gas & Power, S.A.) y sus valores se rellenan y bloquean.
  «Personalizado» libera los campos y «Promedio» usa la media de la tabla
  de referencia (`custom_components/pvpc/companies.json`).
- **Categorías de la CNMC**: las opciones se agrupan según las categorías
  oficiales de la factura de la luz (costes regulados, impuestos, término
  fijo y cargos, estimación y refresco).
- **Tarjeta Lovelace `pvpc-card`**: gráfica SVG del coste total por hora
  con barras divididas en base (precio de la energía, opacidad completa) y
  copa (resto de costes, 75 %), coloreadas por periodo, con divisor entre
  ambas partes. Chips de día (ayer/hoy/mañana), estadísticas (media, hora
  más barata, hora más cara), tooltip por barra y tema de HA (variables
  CSS oficiales). **Configurable desde la UI** con el editor visual
  estándar de Lovelace. Sin dependencias externas.
- **Configuración desde la tarjeta**: el engranaje de la esquina superior
  derecha abre el flujo de opciones de la integración (API oficial de
  options flow de Home Assistant) en un diálogo propio, sin salir del
  dashboard. Requiere ser administrador.
- **Hora actual marcada**: una columna azul tenue (25 % de opacidad) desde
  la base de la gráfica hasta encima de la flecha señala la hora en curso.
- **Multilingüe**: la tarjeta y la integración se muestran en castellano,
  inglés, catalán (que cubre también el valenciano), gallego y euskara
  según el idioma del perfil de Home Assistant.
- **Sin dependencias adicionales**: usa `aiohttp`, que ya incluye Home
  Assistant.

## Requisitos

- Home Assistant **2026.9 o superior**. El config flow usa `probatio`,
  la librería de validación del core que sustituyó a voluptuous; en
  versiones anteriores el flujo de configuración falla con
  `400: Bad Request`. Verificado en 2026.12.3.
- Token de e·sios (gratuito): [https://www.esios.ree.es/es/token](https://www.esios.ree.es/es/token)

## Instalación

### Integración (HACS)

1. HACS → Integrationes → menú ⋮ → **Repositorios personalizados**.
2. Añade `https://github.com/Tarrerator/ha-pvpc` con categoría
   *Integration*.
3. Instala **PVPC (e·sios)** y reinicia Home Assistant.
4. Ajustes → Dispositivos y servicios → Añadir integración → **PVPC (e·sios)**.
5. Pega tu token de e·sios y elige el mercado eléctrico. El token es
   gratuito y llega por email en 1-2 minutos:
   [https://www.esios.ree.es/es/token](https://www.esios.ree.es/es/token)

La alta valida el token con una descarga real antes de guardarlo.

### Tarjeta Lovelace

HACS solo instala el `custom_components/` de la integración. El JS de la
tarjeta, que vive en la raíz del repositorio, no se publica en
`/hacsfiles/` ni en `www/community/`, así que añade el recurso vía jsDelivr:

1. Ajustes → Dashboards → ⋮ → **Recursos**.
2. Añadir recurso → URL
   `https://cdn.jsdelivr.net/gh/Tarrerator/ha-pvpc@main/pvpc-card.js`,
   tipo *Módulo JavaScript*.
3. En cualquier dashboard, Añadir tarjeta → busca **PVPC cost card**.

Para fijar versión, sustituye `@main` por la etiqueta del release (por
ejemplo `@v0.2.3`): las etiquetas son inmutables y jsDelivr las sirve al
instante. `@main` se cachea hasta unas 12 horas.

Alternativa sin CDN: copia `pvpc-card.js` del release a `/config/www/` y
apunta el recurso a `/local/pvpc-card.js`.

## Configuración de la tarjeta

La tarjeta incluye **editor visual**: en el dashboard, ⋮ sobre la tarjeta →
*Editar* y configura todo desde la UI (entidad, título, modo, consumo,
días y estadísticas). El engranaje de la esquina superior derecha, en
cambio, abre las **opciones de la integración** (comercializadora, peajes,
impuestos, consumo…) sin salir del dashboard; necesita permisos de
administrador. Al elegir una compañía de la mini-db, los valores se
rellenan y bloquean; «Personalizado» los libera.
El YAML sigue siendo válido y equivalente:

```yaml
type: custom:pvpc-card
entity: sensor.pvpc_price   # opcional, sensor por defecto
title: Coste de la luz (PVPC)   # opcional, este es el defecto
mode: price                 # price = €/kWh total | cost = €/h
consumption_kw: 0.9         # opcional, consumo medio (solo modo cost)
days: [today, tomorrow]     # días disponibles en los chips
show_stats: true            # media, más barata y más cara
```

- **mode: price** (defecto): cada barra es el coste total €/kWh de la hora
  (energía + peajes + impuestos). No necesita ningún dato de consumo.
- **mode: cost**: cada barra es el coste horario en €. Usa `eur_per_hour`
  si la integración lo calcula (consumo medio configurado en Opciones) o
  multiplica por `consumption_kw` si se define en la tarjeta.

## Configuración de la integración (Opciones)

![Opciones de la integración: peajes por periodo, impuesto de la electricidad, IVA, cargos fijos, consumo medio e intervalo de actualización](images/pvpc-config.png)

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
| `update_interval` | 30 min | Frecuencia de descarga de e·sios |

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
usa el periodo que emite la API (indicador 1003/1004/1005), que es la
fuente autorizada; la tabla de horarios queda como respaldo.

Los precios del día D se publican la víspera sobre las 20:15 hora
peninsular (el mercado diario cierra a las 20:00; la serie queda
cerrada hacia las 20:46). La integración hace una sola consulta al
día, a las 21:00, cuando la tarifa de mañana ya está publicada; el
sondeo periódico no vuelve a descargar si los datos guardados son
posteriores a ese corte. Hasta entonces `tomorrow` viene vacío y la
tarjeta avisa: «El mercado eléctrico cierra a las 20h, los datos para
mañana estarán disponibles a las 21h».

> **Aviso regulatorio**: los peajes, el impuesto y el IVA cambian con la
> regulación. Los valores por defecto están validados contra facturas
> españolas reales de 2026 (aritmética exacta al céntimo), pero ajústalos
> a tu factura cuando cambien. Los cargos fijos (potencia, bono social,
> contador) no dependen de la hora y se informan aparte en `fixed_daily`.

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

Precio de mañana para preparar automatizaciones:

```jinja
{{ state_attr('sensor.pvpc_price', 'tomorrow')[6]['eur_kwh'] }}
```

## Desarrollo

```bash
# Tests del modelo de coste (sin dependencias)
python3 tests/test_cost.py

# Tests del coordinator (con stubs de Home Assistant)
python3 tests/test_coordinator.py

# Tests de la mini-db de compañías
python3 tests/test_companies.py

# Test de render de la tarjeta (sin navegador)
node tests/card_render.mjs

# Vista previa SVG de la gráfica (para inspección visual)
node tests/svg_preview.mjs > /tmp/pvpc_preview.svg
```

## Estructura

```
custom_components/pvpc/   Integración (config flow, coordinator, sensores)
custom_components/pvpc/companies.json   Mini-db de comercializadoras
custom_components/pvpc/translations/   Textos del flujo (en, ca, gl, eu; el
                          castellano vive en strings.json)
pvpc-card.js              Tarjeta Lovelace (HTML5 + SVG, sin dependencias)
tests/                    Tests del coste, del coordinator, de la mini-db y
                          del render
images/                   Capturas del README
hacs.json                 Metadatos HACS
```

## Licencia

MIT. Ver [LICENSE](LICENSE).
