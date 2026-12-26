# Prueba 1: vídeo por el puerto serie

**Estado:** terminada en Windows. El vídeo llega entero y MediaPipe reconoce los gestos.

Firmware: `firmware/spikes/video.cpp` (`pio run -e video -t upload`). Receptor:
`src-tauri/src/video.rs`. Los dos son temporales. Medido el 26-12-2026 en Windows, en interior.

## Velocidad del puerto

| Baudios           | Resultado                                         |
| ----------------- | ------------------------------------------------- |
| 460 800 y 500 000 | Sin imágenes dañadas ni perdidas                  |
| 576 000           | Casi todas dañadas                                |
| 650 000 o más     | Todas dañadas: a 921 600 se pierde un 5 % de bytes |

El límite es de la cadena placa-CH340-PC. No se ha aislado qué parte falla ni probado otro cable.

## Fotogramas por segundo, a 500 000 baudios

| Imagen                  | Calidad JPEG | fps     | Tamaño     | Compresión |
| ----------------------- | ------------ | ------- | ---------- | ---------- |
| Color, 320x240          | 60           | 6,6     | 6,1 KB     | 103 ms     |
| Color, 240x240          | 60           | 8,6     | 5,4 KB     | 79 ms      |
| Color, 160x120          | 80           | 9,8     | 3,9 KB     | 28 ms      |
| Gris, 320x240           | 60           | 6,0-9,6 | 4,9-7,3 KB | 37-70 ms   |
| **Gris, 320x240**       | **30**       | **9,8** | **4,6 KB** | **37 ms**  |
| Gris, 160x120           | 80           | 9,8     | 2,9 KB     | 10 ms      |

## Conclusiones

- **La cámara del ESP32 sirve para los gestos.** En una prueba manual con una mano real, los reconoció.
  No se anotó el resultado de cada gesto, la distancia ni la diferencia entre gris y color.
- **Elegido: gris, 320x240, calidad 30.** Con calidad 60 el peso cambia según la escena, llena el
  puerto y baja a 6 fps.
- **Unos 10 fps parecen el tope de la cámara** con esta luz: ni las imágenes pequeñas lo superan. No se
  ha investigado su exposición ni su reloj.
- En la app no se dañó ni se perdió ninguna imagen, tampoco minimizada ni oculta.
- La protección con longitud y CRC es imprescindible: así se detectó la pérdida de bytes.

## Pendiente

- [ ] Gestos: anotar aciertos en gris y color, a distintas distancias y con poca luz.
- [ ] Gestos de movimiento a 10 fps (Fase 4).
- [ ] Botones, LEDs y vídeo a la vez, ya con el protocolo de la Fase 1.
- [ ] Ubuntu LTS.
