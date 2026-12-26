// OwlDeck · Prueba 1 (Fase 0, temporal): vídeo JPEG por el puerto serie.
//
// Cada imagen lleva delante una cabecera FrameHeader. El PC cambia la configuración con una
// línea de texto: "C <color> <tamaño> <calidad> <baudios>\n"
//   color: 0 = RGB565, 1 = grises    tamaño: 0 = 160x120, 1 = 240x240, 2 = 320x240
#include <Arduino.h>
#include <esp_camera.h>
#include <esp_rom_crc.h>

#include "pins.h"

// Debe coincidir con src-tauri/src/video.rs. El ESP32 y el PC son little-endian.
struct __attribute__((packed)) FrameHeader {
  char magic[4];  // "OWLF"
  uint32_t seq;
  uint32_t length;
  uint32_t crc;  // CRC-32 de la imagen
  uint16_t encodeMs;
  uint16_t width;
  uint16_t height;
  uint8_t gray;
  uint8_t quality;
};
static_assert(sizeof(FrameHeader) == 24, "La cabecera debe ocupar 24 bytes");

struct Frame {
  FrameHeader header;
  uint8_t* data;
};

struct Config {
  int gray, size, quality, baud;
};

constexpr framesize_t SIZES[] = {FRAMESIZE_QQVGA, FRAMESIZE_240X240, FRAMESIZE_QVGA};

static QueueHandle_t frameQueue;   // imágenes listas para enviar
static QueueHandle_t configQueue;  // configuración pedida por el PC
static SemaphoreHandle_t serialLock;

static bool startCamera(const Config& config) {
  camera_config_t c = {};
  c.ledc_channel = LEDC_CHANNEL_0;
  c.ledc_timer = LEDC_TIMER_0;
  c.pin_pwdn = -1;
  c.pin_reset = -1;
  c.pin_xclk = CAM_XCLK;
  c.pin_sccb_sda = CAM_SDA;
  c.pin_sccb_scl = CAM_SCL;
  c.pin_vsync = CAM_VSYNC;
  c.pin_href = CAM_HREF;
  c.pin_pclk = CAM_PCLK;
  c.pin_d0 = CAM_D0;
  c.pin_d1 = CAM_D1;
  c.pin_d2 = CAM_D2;
  c.pin_d3 = CAM_D3;
  c.pin_d4 = CAM_D4;
  c.pin_d5 = CAM_D5;
  c.pin_d6 = CAM_D6;
  c.pin_d7 = CAM_D7;
  c.xclk_freq_hz = 20000000;
  c.pixel_format = config.gray ? PIXFORMAT_GRAYSCALE : PIXFORMAT_RGB565;
  c.frame_size = SIZES[config.size];
  c.fb_count = 2;
  c.fb_location = CAMERA_FB_IN_PSRAM;
  c.grab_mode = CAMERA_GRAB_LATEST;
  return esp_camera_init(&c) == ESP_OK;
}

// Núcleo 1: captura y comprime. Mientras, el núcleo 0 envía la imagen anterior.
static void encodeTask(void*) {
  Config config = {0, 2, 60, 500000};
  bool ready = startCamera(config);
  uint32_t seq = 0;
  for (;;) {
    Config next;
    if (xQueueReceive(configQueue, &next, 0)) {
      if (ready) esp_camera_deinit();
      // Con el cerrojo no hay ninguna imagen a medio enviar
      xSemaphoreTake(serialLock, portMAX_DELAY);
      Serial.flush();
      if (next.baud != config.baud) Serial.updateBaudRate(next.baud);
      xSemaphoreGive(serialLock);
      config = next;
      ready = startCamera(config);
    }
    camera_fb_t* fb = ready ? esp_camera_fb_get() : nullptr;
    if (!fb) {
      delay(20);
      continue;
    }
    Frame frame = {};
    size_t length = 0;
    const uint32_t start = millis();
    const bool ok = frame2jpg(fb, config.quality, &frame.data, &length);
    frame.header = {{'O', 'W', 'L', 'F'},
                    seq++,
                    (uint32_t)length,
                    0,
                    (uint16_t)(millis() - start),
                    (uint16_t)fb->width,
                    (uint16_t)fb->height,
                    (uint8_t)config.gray,
                    (uint8_t)config.quality};
    esp_camera_fb_return(fb);
    if (!ok) {
      free(frame.data);
      continue;
    }
    frame.header.crc = esp_rom_crc32_le(0, frame.data, length);
    xQueueSend(frameQueue, &frame, portMAX_DELAY);
  }
}

static void sendTask(void*) {
  Frame frame;
  for (;;) {
    xQueueReceive(frameQueue, &frame, portMAX_DELAY);
    xSemaphoreTake(serialLock, portMAX_DELAY);
    Serial.write((const uint8_t*)&frame.header, sizeof(frame.header));
    Serial.write(frame.data, frame.header.length);
    xSemaphoreGive(serialLock);
    free(frame.data);
  }
}

void setup() {
  Serial.begin(500000);  // más rápido, el adaptador CH340 pierde bytes
  frameQueue = xQueueCreate(1, sizeof(Frame));
  configQueue = xQueueCreate(1, sizeof(Config));
  serialLock = xSemaphoreCreateMutex();
  xTaskCreatePinnedToCore(encodeTask, "comprimir", 8192, nullptr, 1, nullptr, 1);
  xTaskCreatePinnedToCore(sendTask, "enviar", 4096, nullptr, 2, nullptr, 0);
}

void loop() {
  static char line[48];
  static size_t used = 0;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c != '\n') {
      if (used < sizeof(line) - 1) line[used++] = c;
      continue;
    }
    line[used] = '\0';
    used = 0;
    Config next;
    if (sscanf(line, "C %d %d %d %d", &next.gray, &next.size, &next.quality, &next.baud) == 4 &&
        next.size >= 0 && next.size < 3 && next.quality >= 1 && next.quality <= 100 &&
        next.baud >= 115200 && next.baud <= 2000000)
      xQueueOverwrite(configQueue, &next);
  }
  delay(5);
}
