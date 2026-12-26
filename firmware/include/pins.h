// Pines de OwlDeck en la Freenove ESP32-WROVER. Explicación en ROADMAP.md, sección 1.
#pragma once

// Los 4 botones comparten un pin (escalera de resistencias)
constexpr int PIN_BUTTONS = 32;
constexpr int BUTTON_COUNT = 4;
// Límite superior de cada botón, en mV: punto medio entre lo medido en la placa
// (142 / 1150 / 1710 / 2270, y 3124 sin pulsar)
constexpr int BUTTON_MAX_MV[BUTTON_COUNT] = {650, 1430, 1990, 2700};

constexpr int PIN_WHEEL = 33;

constexpr int TOUCH_COUNT = 2;
constexpr int PIN_TOUCH[TOUCH_COUNT] = {13, 14};

constexpr int LED_COUNT = 4;
constexpr int PIN_LED[LED_COUNT] = {2, 15, 12, 0};
// El LED 4 (GPIO0, botón BOOT) se enciende a nivel bajo y va en "open drain"
constexpr int LED_INVERTED = 3;

// Cámara: pines fijos de la placa
constexpr int CAM_XCLK = 21, CAM_SDA = 26, CAM_SCL = 27;
constexpr int CAM_VSYNC = 25, CAM_HREF = 23, CAM_PCLK = 22;
constexpr int CAM_D0 = 4, CAM_D1 = 5, CAM_D2 = 18, CAM_D3 = 19;
constexpr int CAM_D4 = 36, CAM_D5 = 39, CAM_D6 = 34, CAM_D7 = 35;
