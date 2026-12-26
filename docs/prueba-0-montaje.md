# Prueba 0: montaje

**Estado:** terminada. Las teclas táctiles no se han montado, por decisión
propia, así que GPIO13 y GPIO14 están libres.

Firmware: `firmware/src/main.cpp`. Medido el 26-12-2026.

| Parte            | Resultado                                                             |
| ---------------- | --------------------------------------------------------------------- |
| Cargar y arrancar | Bien con los LEDs conectados a GPIO0, 2, 12 y 15                      |
| Botones          | Los cuatro se distinguen, con la cámara funcionando                   |
| LEDs             | Cada botón enciende el suyo                                           |
| Cámara           | GC0308: sin JPEG propio. 6-7 fps a 320x240, unos 113 ms por compresión |
| Rueda            | Recorrido completo, de 0 a 4095. En reposo varía unas 40 unidades: hay que filtrarla |

## Tensión de los botones

| Botón   | Teórica | Medida     | Límite superior |
| ------- | ------- | ---------- | --------------- |
| 1       | 0 mV    | 142 mV     | 650 mV          |
| 2       | 1100 mV | 1130-1170 mV | 1430 mV         |
| 3       | 1650 mV | 1690-1730 mV | 1990 mV       |
| 4       | 2200 mV | 2270-2320 mV | 2700 mV         |
| Ninguno | 3300 mV | 3124 mV    | —               |

Dos rondas de pulsaciones, la segunda ya con estos límites y todas reconocidas. Los 142 mV del botón 1 son el mínimo que da el conversor del ESP32.
