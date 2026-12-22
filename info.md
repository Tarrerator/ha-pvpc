# ha-pvpc

Precio horario PVPC 2.0TD (e·sios) con modelo de coste completo y tarjeta
Lovelace de coste por hora.

- Sensores `sensor.pvpc_price` (energía €/kWh) y `sensor.pvpc_cost`
  (total €/kWh con peajes e impuestos), con las series de hoy, mañana y
  ayer en atributos.
- Modelo de coste regulable desde la UI, con valores por defecto validados
  contra facturas españolas de 2026.
- Tarjeta `pvpc-card` con gráfica SVG del coste total por hora: barras por
  periodo (energía + cargos) y línea con el precio de energía, estadísticas
  y chips de día. Sin dependencias.

Requiere Home Assistant 2026.9 o superior y un token gratuito de e·sios:
[https://www.esios.ree.es/es/token](https://www.esios.ree.es/es/token)

Documentación completa en el [README](https://github.com/Tarrerator/ha-pvpc).
