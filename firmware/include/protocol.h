// Protocolo v1 entre la placa y la app. Descripción en docs/protocolo.md.
// Debe coincidir con src-tauri/src/protocol.rs.
#pragma once

#include <esp_rom_crc.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

constexpr uint8_t PROTOCOL_VERSION = 1;
constexpr uint8_t FIRMWARE_VERSION[3] = {0, 1, 0};
// Marca dentro del programa: la app comprueba con ella que incluye esta versión
#define FIRMWARE_MARK "owldeck-firmware 0.1.0"
// Por encima, el adaptador CH340 de la placa pierde bytes (docs/prueba-1-video.md)
constexpr uint32_t BAUD = 500000;

enum MessageType : uint8_t {
  // Placa -> PC
  MSG_HELLO = 0x01,
  MSG_INPUT = 0x02,
  MSG_PONG = 0x03,
  MSG_ERROR = 0x04,
  MSG_VIDEO = 0x05,
  // PC -> placa
  MSG_GET_HELLO = 0x81,
  MSG_SET_LED = 0x82,
  MSG_PING = 0x83,
  MSG_SET_CAMERA = 0x84,
};

enum InputKind : uint8_t { INPUT_BUTTON = 0, INPUT_WHEEL = 1 };
enum ErrorCode : uint8_t { ERROR_BAD_MESSAGE = 1, ERROR_CAMERA = 2 };

constexpr size_t MAX_PAYLOAD = 512;
constexpr size_t MAX_RAW = 1 + MAX_PAYLOAD + 4;            // tipo + contenido + CRC-32
constexpr size_t MAX_ENCODED = MAX_RAW + MAX_RAW / 254 + 2;  // COBS + separador

// Codifica un mensaje completo, con el separador 0 final. Devuelve su longitud.
inline size_t encodeMessage(uint8_t type, const uint8_t* payload, size_t length, uint8_t* out) {
  uint8_t raw[MAX_RAW];
  raw[0] = type;
  if (length) memcpy(raw + 1, payload, length);
  const uint32_t crc = esp_rom_crc32_le(0, raw, length + 1);
  memcpy(raw + 1 + length, &crc, 4);
  const size_t rawLength = length + 5;

  size_t code = 0, used = 1;
  uint8_t run = 1;
  for (size_t i = 0; i < rawLength; i++) {
    if (raw[i]) {
      out[used++] = raw[i];
      run++;
    }
    if (!raw[i] || run == 0xff) {
      out[code] = run;
      code = used++;
      run = 1;
    }
  }
  out[code] = run;
  out[used++] = 0;
  return used;
}

// Decodifica un bloque sin el separador. Devuelve la longitud del contenido, o -1 si está dañado.
// Escribe en `raw` (MAX_RAW bytes) el tipo seguido del contenido.
inline int decodeMessage(const uint8_t* in, size_t length, uint8_t* raw) {
  size_t used = 0;
  for (size_t i = 0; i < length;) {
    const uint8_t run = in[i++];
    if (!run || i + run - 1 > length || used + run > MAX_RAW + 1) return -1;
    memcpy(raw + used, in + i, run - 1);
    used += run - 1;
    i += run - 1;
    if (run != 0xff && i < length) {
      if (used >= MAX_RAW) return -1;
      raw[used++] = 0;
    }
  }
  if (used < 5 || used > MAX_RAW) return -1;
  uint32_t crc;
  memcpy(&crc, raw + used - 4, 4);
  if (esp_rom_crc32_le(0, raw, used - 4) != crc) return -1;
  return used - 5;
}
