// Firmware de OwlDeck: botones, rueda, LEDs y cámara, con el protocolo de docs/protocolo.md.
//
// Núcleo 1 (loop): lee los controles y atiende al PC.
// Núcleo 0: comprime la imagen (prioridad baja) y envía por el puerto serie (prioridad alta).
#include <Arduino.h>
#include <esp_camera.h>

#include "pins.h"
#include "protocol.h"

constexpr uint32_t DEBOUNCE_MS = 25;
constexpr uint32_t LINK_TIMEOUT_MS = 4000;  // la app envía PING cada segundo
constexpr size_t VIDEO_CHUNK = 480;

struct Packet {
  uint8_t length;
  uint8_t data[40];  // ya codificado; solo mensajes cortos
};

struct Image {
  uint8_t* data;
  size_t length;
};

struct CameraMode {
  uint8_t mode;  // 0 = apagada, 1 = grises, 2 = color
  uint8_t quality;
};

static QueueHandle_t packetQueue, imageQueue, cameraQueue;
static TaskHandle_t senderHandle;
static bool cameraPresent = false;
static bool linked = false;
static uint32_t lastMessage = 0;
static int pressed = -1;  // botón pulsado, o -1

static void sendMessage(uint8_t type, const uint8_t* payload, size_t length) {
  static_assert(sizeof(Packet::data) >= 32 + 8, "Un mensaje corto debe caber codificado");
  if (length > 32) length = 32;
  Packet packet;
  packet.length = encodeMessage(type, payload, length, packet.data);
  xQueueSend(packetQueue, &packet, pdMS_TO_TICKS(50));
  xTaskNotifyGive(senderHandle);
}

static void sendInput(InputKind kind, uint8_t index, uint16_t value) {
  const uint8_t payload[] = {kind, index, (uint8_t)value, (uint8_t)(value >> 8)};
  sendMessage(MSG_INPUT, payload, sizeof(payload));
}

static void sendError(ErrorCode code, const char* text) {
  uint8_t payload[32] = {code};
  const size_t length = strnlen(text, sizeof(payload) - 1);
  memcpy(payload + 1, text, length);
  sendMessage(MSG_ERROR, payload, length + 1);
}

static void sendHello() {
  const uint8_t payload[] = {PROTOCOL_VERSION,    FIRMWARE_VERSION[0], FIRMWARE_VERSION[1],
                             FIRMWARE_VERSION[2], BUTTON_COUNT,        1,
                             LED_COUNT,           cameraPresent};
  sendMessage(MSG_HELLO, payload, sizeof(payload));
}

static void setLed(int i, bool on) {
  digitalWrite(PIN_LED[i], i == LED_INVERTED ? !on : on);
}

// Sin la app, cada LED sigue a su botón
static void setLocalLeds() {
  for (int i = 0; i < LED_COUNT; i++) setLed(i, i == pressed);
}

// --- Cámara -------------------------------------------------------------------------------------

static bool startCamera(bool gray) {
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
  // La GC0308 no comprime: lo hace frame2jpg
  c.pixel_format = gray ? PIXFORMAT_GRAYSCALE : PIXFORMAT_RGB565;
  c.frame_size = FRAMESIZE_QVGA;
  c.fb_count = 2;
  c.fb_location = CAMERA_FB_IN_PSRAM;
  c.grab_mode = CAMERA_GRAB_LATEST;
  return esp_camera_init(&c) == ESP_OK;
}

static void cameraTask(void*) {
  CameraMode mode = {0, 30};
  for (;;) {
    CameraMode next;
    // Apagada, espera una orden sin gastar CPU
    if (xQueueReceive(cameraQueue, &next, mode.mode ? 0 : portMAX_DELAY)) {
      if (next.mode != mode.mode) {
        if (mode.mode) esp_camera_deinit();
        if (next.mode && !startCamera(next.mode == 1)) {
          next.mode = 0;
          sendError(ERROR_CAMERA, "no se pudo iniciar");
        }
      }
      mode = next;
      continue;
    }
    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) {
      delay(20);
      continue;
    }
    Image image = {};
    const bool ok = frame2jpg(fb, mode.quality, &image.data, &image.length);
    esp_camera_fb_return(fb);
    if (!ok) {
      free(image.data);
      continue;
    }
    // Espera a que se envíe la anterior: así no se acumula retraso
    xQueueSend(imageQueue, &image, portMAX_DELAY);
    xTaskNotifyGive(senderHandle);
  }
}

// --- Envío --------------------------------------------------------------------------------------

static void senderTask(void*) {
  static uint8_t encoded[MAX_ENCODED];
  static uint8_t payload[4 + VIDEO_CHUNK];
  Image image = {};
  size_t part = 0;
  uint16_t imageNumber = 0;
  for (;;) {
    // Los controles se cuelan entre fragmento y fragmento de vídeo
    Packet packet;
    while (xQueueReceive(packetQueue, &packet, 0)) Serial.write(packet.data, packet.length);

    if (!image.data) {
      if (!xQueueReceive(imageQueue, &image, 0)) {
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(100));
        continue;
      }
      part = 0;
      imageNumber++;
    }
    const size_t parts = (image.length + VIDEO_CHUNK - 1) / VIDEO_CHUNK;
    if (part < parts && parts < 256) {
      const size_t offset = part * VIDEO_CHUNK;
      const size_t length = min(VIDEO_CHUNK, image.length - offset);
      payload[0] = imageNumber;
      payload[1] = imageNumber >> 8;
      payload[2] = part;
      payload[3] = parts;
      memcpy(payload + 4, image.data + offset, length);
      Serial.write(encoded, encodeMessage(MSG_VIDEO, payload, length + 4, encoded));
      part++;
    } else {
      free(image.data);
      image = {};
    }
  }
}

// --- Mensajes del PC ----------------------------------------------------------------------------

static void handleMessage(const uint8_t* raw, int length) {
  const uint8_t* payload = raw + 1;
  lastMessage = millis();
  if (!linked) {
    linked = true;
    for (int i = 0; i < LED_COUNT; i++) setLed(i, false);
  }
  switch (raw[0]) {
    case MSG_GET_HELLO:
      sendHello();
      break;
    case MSG_PING:
      sendMessage(MSG_PONG, nullptr, 0);
      break;
    case MSG_SET_LED:
      if (length == 2 && payload[0] < LED_COUNT) setLed(payload[0], payload[1]);
      break;
    case MSG_SET_CAMERA:
      if (length == 2 && payload[0] <= 2 && payload[1] >= 1 && payload[1] <= 100) {
        const CameraMode mode = {payload[0], payload[1]};
        if (cameraPresent) xQueueOverwrite(cameraQueue, &mode);
        else if (mode.mode) sendError(ERROR_CAMERA, "no detectada");
      }
      break;
    default:
      sendError(ERROR_BAD_MESSAGE, "tipo desconocido");
  }
}

static void readMessages() {
  static uint8_t buffer[64];  // los mensajes del PC son cortos
  static uint8_t raw[MAX_RAW];
  static size_t used = 0;
  while (Serial.available()) {
    const uint8_t byte = Serial.read();
    if (byte) {
      if (used < sizeof(buffer)) buffer[used] = byte;
      if (used <= sizeof(buffer)) used++;
      continue;
    }
    if (used && used <= sizeof(buffer)) {
      const int length = decodeMessage(buffer, used, raw);
      if (length >= 0) handleMessage(raw, length);
    }
    used = 0;
  }
}

// --- Controles ----------------------------------------------------------------------------------

static void readButtons(uint32_t now) {
  static int candidate = -1;
  static uint32_t since = 0;
  const int mv = analogReadMilliVolts(PIN_BUTTONS);
  int button = -1;
  for (int i = 0; i < BUTTON_COUNT && button < 0; i++)
    if (mv < BUTTON_MAX_MV[i]) button = i;

  if (button != candidate) {
    candidate = button;
    since = now;
  }
  if (candidate == pressed || now - since < DEBOUNCE_MS) return;
  if (pressed >= 0) sendInput(INPUT_BUTTON, pressed, 0);
  pressed = candidate;
  if (pressed >= 0) sendInput(INPUT_BUTTON, pressed, 1);
  if (!linked) setLocalLeds();
}

// Posición de 0 a 1000. En reposo la lectura oscila un 1 %: se promedia y se ignoran los
// cambios pequeños, para que el volumen no se mueva solo.
static void readWheel(bool force) {
  static float average = -1;
  static int sent = -1;
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) sum += analogRead(PIN_WHEEL);
  const float reading = sum / 16.0f;
  average = average < 0 ? reading : average + (reading - average) * 0.2f;
  // Los extremos del potenciómetro no siempre llegan a 0 y 4095
  const int position = constrain((int)lroundf((average - 40) * 1000 / (4095 - 80)), 0, 1000);
  const bool atEnd = (position == 0 || position == 1000) && position != sent;
  if (force || sent < 0 || abs(position - sent) >= 10 || atEnd) {
    sent = position;
    sendInput(INPUT_WHEEL, 0, position);
  }
}

extern "C" const char firmwareMark[];
__attribute__((used)) const char firmwareMark[] = FIRMWARE_MARK;

void setup() {
  // Leerla evita que el enlazador la descarte
  if (*const_cast<const volatile char*>(firmwareMark) == 0) return;

  for (int i = 0; i < LED_COUNT; i++) {
    pinMode(PIN_LED[i], i == LED_INVERTED ? OUTPUT_OPEN_DRAIN : OUTPUT);
    setLed(i, false);
  }
  packetQueue = xQueueCreate(16, sizeof(Packet));
  imageQueue = xQueueCreate(1, sizeof(Image));
  cameraQueue = xQueueCreate(1, sizeof(CameraMode));
  Serial.begin(BAUD);

  cameraPresent = startCamera(true);
  if (cameraPresent) esp_camera_deinit();  // apagada hasta que la app la pida

  xTaskCreatePinnedToCore(senderTask, "enviar", 4096, nullptr, 3, &senderHandle, 0);
  xTaskCreatePinnedToCore(cameraTask, "camara", 8192, nullptr, 1, nullptr, 0);
  sendHello();
}

void loop() {
  const uint32_t now = millis();
  const bool wasLinked = linked;
  readMessages();
  if (linked && now - lastMessage > LINK_TIMEOUT_MS && millis() - lastMessage > LINK_TIMEOUT_MS) {
    linked = false;
    const CameraMode off = {0, 30};
    xQueueOverwrite(cameraQueue, &off);
    setLocalLeds();
  }
  readButtons(now);
  readWheel(linked && !wasLinked);  // al conectar, la app necesita la posición actual
  delay(5);
}
