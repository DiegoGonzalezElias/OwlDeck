# Guía de montaje

Para una **Freenove ESP32-WROVER** con cámara, en protoboard. Está probado con la cámara puesta.

> Monta todo **con el USB desconectado**. Repasa el cableado antes de enchufarlo.

## Material

- 4 pulsadores y 1 potenciómetro de 10 kΩ
- 4 LEDs de 5 mm (el cuarto, rojo) y 4 resistencias de 220 Ω
- 6 resistencias de 10 kΩ
- Protoboard y cables

La ranura microSD tiene que estar **vacía**: usa pines de los LEDs.

## Botones

Los cuatro van al mismo pin, GPIO 32. Cada uno lo lleva a GND a través de una resistencia distinta, y así la
placa sabe cuál es.

| Desde | Hasta |
|---|---|
| 3,3 V | GPIO 32, con **10 kΩ** |
| GPIO 32 | Un lado de los cuatro botones |
| Otro lado del botón 1 | GND, sin resistencia |
| Otro lado del botón 2 | GND, con **dos de 10 kΩ en paralelo** (5 kΩ) |
| Otro lado del botón 3 | GND, con **10 kΩ** |
| Otro lado del botón 4 | GND, con **dos de 10 kΩ en serie** (20 kΩ) |

Las resistencias no tienen dirección. Dos botones a la vez no se distinguen.

## Rueda

| Potenciómetro | Placa |
|---|---|
| Un extremo | 3,3 V |
| Centro | GPIO 33 |
| Otro extremo | GND |

Si gira al revés, intercambia los extremos.

## LEDs

La pata larga del LED es el positivo.

| LED | Conexión |
|---|---|
| 1 | GPIO 2 → 220 Ω → pata larga; pata corta → GND |
| 2 | GPIO 15 → 220 Ω → pata larga; pata corta → GND |
| 3 | GPIO 12 → 220 Ω → pata larga; pata corta → GND |
| 4 (rojo) | **Al revés:** 3,3 V → 220 Ω → pata larga; pata corta → GPIO 0 |

- **No conectes nunca GPIO 12 a 3,3 V:** la placa no arrancaría.
- El LED 1 comparte pin con el LED azul de la placa, y se encienden a la vez.
- El LED 4 puede encenderse mientras se instala el firmware. Es normal.

## Primer arranque

1. Conecta la placa con un cable USB que sirva para datos.
2. Abre OwlDeck. El asistente instala el firmware y prueba cada control.

Si un botón enciende el LED de otro, revisa sus resistencias. Las tensiones medidas en GPIO 32 con cada botón
pulsado son 0,14 V, 1,15 V, 1,71 V y 2,27 V, y 3,12 V sin pulsar ninguno.

La cámara ocupa los GPIO 4, 5, 18, 19, 21, 22, 23, 25, 26, 27, 34, 35, 36 y 39. Quedan libres GPIO 13 y 14.
