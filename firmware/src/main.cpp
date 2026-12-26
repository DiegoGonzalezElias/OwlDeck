// OwlDeck · prueba de montaje (Fase 0)
// Comprueba botones, táctiles, rueda, LEDs y cámara a la vez. Resultados por el
// monitor serie a 115200 baudios. El protocolo con la app llegará en la Fase 1.
#include <Arduino.h>
#include <esp_camera.h>

#include "pins.h"

static bool cameraReady = false;
static bool cameraJpeg = false;  // false: el sensor no comprime y lo hace el ESP32
static int buttonRaw = -1, buttonState = -1;  // -1 = ninguno
static uint32_t buttonTime = 0, reportTime = 0;
static volatile uint32_t frames = 0, frameBytes = 0, encodeMs = 0;  // los escribe cameraTask
static uint32_t touchBase[TOUCH_COUNT];

static void setLed(int i, bool on) {
  digitalWrite(PIN_LED[i], i == LED_INVERTED ? !on : on);
}

static int decodeButton(int mv) {
  for (int i = 0; i < BUTTON_COUNT; i++)
    if (mv < BUTTON_MAX_MV[i]) return i;
  return -1;
}

static bool startCamera(pixformat_t format) {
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
  c.pixel_format = format;
  c.frame_size = FRAMESIZE_QVGA;
  c.jpeg_quality = 12;
  c.fb_count = 2;
  c.fb_location = CAMERA_FB_IN_PSRAM;
  c.grab_mode = CAMERA_GRAB_LATEST;
  return esp_camera_init(&c) == ESP_OK;
}

// En su propia tarea: esperar un fotograma no debe retrasar los botones
static void cameraTask(void*) {
  for (;;) {
    camera_fb_t* fb = esp_camera_fb_get();
    if (fb) {
      if (cameraJpeg) {
        frameBytes = fb->len;
      } else {
        const uint32_t start = millis();
        uint8_t* jpeg = nullptr;
        size_t size = 0;
        frameBytes = frame2jpg(fb, 60, &jpeg, &size) ? size : 0;
        free(jpeg);
        encodeMs = millis() - start;
      }
      frames = frames + 1;
      esp_camera_fb_return(fb);
    }
    vTaskDelay(1);
  }
}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < LED_COUNT; i++) {
    pinMode(PIN_LED[i], i == LED_INVERTED ? OUTPUT_OPEN_DRAIN : OUTPUT);
    setLed(i, false);
  }

  Serial.println("\nOwlDeck - prueba de montaje. No toques las teclas tactiles.");
  for (int i = 0; i < LED_COUNT; i++) {
    setLed(i, true);
    delay(250);
    setLed(i, false);
  }

  // Reposo de las táctiles: media de 20 lecturas
  for (int i = 0; i < TOUCH_COUNT; i++) {
    uint32_t sum = 0;
    for (int n = 0; n < 20; n++) sum += touchRead(PIN_TOUCH[i]);
    touchBase[i] = sum / 20;
  }

  // No todas las unidades del kit llevan un sensor con compresión JPEG
  cameraReady = cameraJpeg = startCamera(PIXFORMAT_JPEG);
  if (!cameraReady) cameraReady = startCamera(PIXFORMAT_RGB565);
  if (cameraReady) {
    const sensor_id_t& id = esp_camera_sensor_get()->id;
    const camera_sensor_info_t* info = esp_camera_sensor_get_info(&esp_camera_sensor_get()->id);
    Serial.printf("Camara: %s (0x%04x), JPEG %s\n", info ? info->name : "desconocida", id.PID,
                  cameraJpeg ? "del sensor" : "por software");
  } else {
    Serial.println("Camara: no detectada");
  }
  if (cameraReady) xTaskCreatePinnedToCore(cameraTask, "camara", 8192, nullptr, 1, nullptr, 0);
}

void loop() {
  const uint32_t now = millis();

  const int mv = analogReadMilliVolts(PIN_BUTTONS);
  const int button = decodeButton(mv);
  if (button != buttonRaw) {
    buttonRaw = button;
    buttonTime = now;
  }
  if (buttonRaw != buttonState && now - buttonTime > 30) {
    if (buttonState >= 0) setLed(buttonState, false);
    buttonState = buttonRaw;
    if (buttonState >= 0) {
      setLed(buttonState, true);
      Serial.printf("Boton %d (%d mV)\n", buttonState + 1, mv);
    }
  }

  if (now - reportTime >= 1000) {
    const uint32_t elapsed = now - reportTime;
    reportTime = now;
    static uint32_t lastFrames = 0;
    const uint32_t total = frames;
    Serial.printf("botones=%d mV  rueda=%d", mv, analogRead(PIN_WHEEL));
    for (int i = 0; i < TOUCH_COUNT; i++) {
      const uint32_t v = touchRead(PIN_TOUCH[i]);
      Serial.printf("  tactil%d=%u/%u%s", i + 5, (unsigned)v, (unsigned)touchBase[i],
                    v < touchBase[i] * 7 / 10 ? " TOCADA" : "");
    }
    if (cameraReady)
      Serial.printf("  camara=%.1f fps, %u bytes, %u ms en comprimir",
                    (total - lastFrames) * 1000.0f / elapsed, (unsigned)frameBytes,
                    (unsigned)encodeMs);
    Serial.println();
    lastFrames = total;
  }
  delay(5);
}
