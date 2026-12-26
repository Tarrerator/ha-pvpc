# ha-pvpc

Precio horario PVPC 2.0TD (e·sios) con modelo de coste completo.

- Sensores `sensor.pvpc_price` (energía €/kWh) y `sensor.pvpc_cost`
  (total €/kWh con peajes e impuestos), con las series de hoy, mañana y
  ayer en atributos.
- Modelo de coste regulable desde la UI, con valores por defecto validados
  contra facturas españolas de 2026.

La visualización es la tarjeta
[ha-pvpc-card](https://github.com/Tarrerator/ha-pvpc-card), que se
instala por separado vía HACS (categoría Panel de control).

Requiere Home Assistant 2026.9 o superior y un token gratuito de e·sios:
[https://www.esios.ree.es/es/token](https://www.esios.ree.es/es/token)

Documentación completa en el [README](https://github.com/Tarrerator/ha-pvpc).