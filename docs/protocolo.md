# Protocolo v1 entre la placa y la app

Implementado en `firmware/include/protocol.h` y `src-tauri/src/protocol.rs`. Al cambiar uno hay que
cambiar el otro.

## Transporte

Puerto serie a **500 000 baudios**, 8N1. A más velocidad, el adaptador CH340 pierde bytes
([medidas](prueba-1-video.md)).

Cada mensaje es `COBS(tipo + contenido + CRC-32) + 0x00`:

- **tipo**: 1 byte.
- **contenido**: de 0 a 512 bytes. Los números van en little-endian.
- **CRC-32**: el estándar (el de zlib), de tipo y contenido.
- **COBS** elimina los ceros, así que un `0x00` siempre es un final de mensaje. Tras un error, el
  receptor se recupera en el siguiente.

Un mensaje dañado se descarta sin responder.

## De la placa al PC

| Tipo | Nombre  | Contenido                                                                                     |
| ---- | ------- | --------------------------------------------------------------------------------------------- |
| 0x01 | `HELLO` | protocolo, firmware (3 bytes: mayor, menor, parche), botones, ruedas, LEDs, cámara (0 o 1)      |
| 0x02 | `INPUT` | clase (0 botón, 1 rueda), índice, valor (u16): botón 0 o 1; rueda, posición de 0 a 1000        |
| 0x03 | `PONG`  | vacío                                                                                         |
| 0x04 | `ERROR` | código (1 mensaje desconocido, 2 cámara), texto UTF-8                                         |
| 0x05 | `VIDEO` | número de imagen (u16), fragmento, total de fragmentos, hasta 480 bytes de la imagen JPEG     |

La placa puede enviar campos nuevos al final de `HELLO`: el PC ignora los que no conoce.

## Del PC a la placa

| Tipo | Nombre       | Contenido                                                            |
| ---- | ------------ | -------------------------------------------------------------------- |
| 0x81 | `GET_HELLO`  | vacío                                                                |
| 0x82 | `SET_LED`    | LED, encendido (0 o 1)                                               |
| 0x83 | `PING`       | vacío                                                                |
| 0x84 | `SET_CAMERA` | modo (0 apagada, 1 grises, 2 color), calidad JPEG de 1 a 100         |

## Conexión

1. El PC abre el puerto y envía `GET_HELLO` cada 300 ms hasta recibir `HELLO`. Abrir el puerto puede
   reiniciar la placa, que tarda alrededor de un segundo en arrancar.
2. Si la versión del protocolo no coincide, la app avisa y no usa la placa.
3. La placa envía la posición de la rueda.
4. El PC envía `PING` cada segundo. Si pasa 3 s sin recibir nada, cierra el puerto y vuelve a buscar.
5. Si la placa pasa 4 s sin recibir nada, apaga la cámara y cada LED pasa a seguir a su botón.

Los controles tienen prioridad: se envían entre fragmentos de vídeo, que ocupan unos 10 ms.
