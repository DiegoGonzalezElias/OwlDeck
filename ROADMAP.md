# OwlDeck · Roadmap

OwlDeck convierte un ESP32 en un Stream Deck propio: una app de escritorio para **Windows y Linux** donde se configura qué hace cada botón, tecla táctil, rueda, LED y **gesto de la mano**.

- **App:** Tauri 2 + React + TypeScript (interfaz) y Rust (puerto serie, acciones, perfiles).
- **Placa:** Freenove ESP32-WROVER con el Basic Starter Kit.
- **Punto de partida:** el proyecto *Stream Deck casero* de ESP32 Lab (diseñador, pines y firmware básico).

Tamaños orientativos: **S** pequeño, **M** medio, **L** grande.

## 1. Qué hardware tenemos

| Control | Cantidad | Uso en OwlDeck |
|---|---|---|
| Pulsador | 4 | Teclas principales: pulsar, doble pulsación, mantener |
| Tecla táctil (cable + aluminio) | 2 | Teclas extra o cambio de página |
| Potenciómetro | 1 | Volumen, zoom, scroll, brillo |
| LED de 5 mm | 4, uno por botón | **Estado real** (micro silenciado, OBS grabando), no solo "pulsado" |
| Cámara GC0308 | 1 | Gestos de la mano. No comprime en JPEG: lo hace el ESP32 |
| LED RGB, zumbador, LDR | 1 de cada | Opcionales: estado global, avisos, brillo automático |

No hay pantallas en las teclas: los iconos se ven en la app. Una pantalla sería una ampliación futura.

### Asignación de pines: un único montaje con cámara

La cámara tiene sus pines fijos en la placa: GPIO 4, 5, 18, 19, 21, 22, 23, 25, 26, 27, 34, 35, 36 y 39. **Se reservan todos para ella** y los controles pasan a los pines libres. El mismo montaje sirve con la cámara conectada o sin ella.

| Función | Antes (ESP32 Lab) | OwlDeck | Notas |
|---|---|---|---|
| Botones 1-4 | 13, 14, 27, 25 | **32** | Los cuatro en un pin, con escalera de resistencias |
| Potenciómetro | 34 | **33** | ADC1 |
| Táctil 5 | 33 (T8) | **13** (T4) | |
| Táctil 6 | 32 (T9) | **14** (T6) | |
| LED 1 | 18 | **2** | GPIO → 220 Ω → LED → GND. Comparte pin con el LED azul de la placa |
| LED 2 | 19 | **15** | GPIO → 220 Ω → LED → GND |
| LED 3 | 21 | **12** | GPIO → 220 Ω → LED → GND. Nunca a 3,3 V: impediría arrancar |
| LED 4 (rojo) | 22 | **0** | **Al revés:** 3,3 V → 220 Ω → LED → GPIO. Se enciende a nivel bajo |

Validada en la protoboard, salvo las táctiles, que de momento no se montan: GPIO13 y GPIO14 quedan libres.

**Escalera de botones** (pull-up de 10 kΩ entre GPIO 32 y 3,3 V; usa 6 de las 10 resistencias de 10 kΩ del kit):

| Botón | Resistencia entre GPIO 32 y GND | Tensión teórica |
|---|---|---|
| 1 | 0 Ω (directo) | 0 V |
| 2 | 5 kΩ (dos de 10 kΩ en paralelo) | 1,1 V |
| 3 | 10 kΩ | 1,65 V |
| 4 | 20 kΩ (dos de 10 kΩ en serie) | 2,2 V |
| Ninguno | — | 3,3 V |

A tener en cuenta:

- **La ranura microSD debe estar vacía:** usa los GPIO 2, 14 y 15.
- **GPIO 0 es también el botón BOOT:** el firmware debe configurarlo como salida *open-drain*, para no provocar un cortocircuito si se pulsa BOOT. El LED 4 puede encenderse al flashear.
- **Dos botones físicos a la vez no se distinguen bien.** Para combinaciones se usa una tecla táctil como modificador: táctil + botón sí funciona.
- **Con las táctiles montadas no quedan pines libres.** El LED RGB, el zumbador, la LDR o una pantalla necesitarán sustituir algún control, o un expansor I²C (por ejemplo, un MCP23017). El expansor ocupa dos pines: habría que mover a él los botones y LEDs para liberarlos.

## 2. Decisiones de arquitectura

| Tema | Decisión | Motivo |
|---|---|---|
| Conexión | **USB serie bidireccional** | La app necesita recibir eventos y también controlar LEDs. Un teclado BLE solo cubre bien el primer sentido |
| Quién ejecuta las acciones | La app, en Rust | Cambiar un botón no obliga a volver a flashear |
| Firmware | C++ con PlatformIO y el core de Arduino | Reutiliza el código actual y tiene soporte de cámara |
| Protocolo | Binario: tramas COBS con tipo, longitud y CRC | Vídeo y eventos comparten el cable |
| Detección de gestos | **En el PC**, con MediaPipe | El ESP32 captura; el PC reconoce |
| Linux | **Ubuntu LTS** como sistema de referencia, desde la 24.04 | Es la base más común; otras distribuciones, sin garantía |
| Licencia | **GPL-3.0-or-later** | Las versiones derivadas que se distribuyan deben seguir siendo abiertas |
| Perfiles | JSON con versión de esquema | Fáciles de exportar, importar y migrar |

```text
 ESP32                              PC (Tauri)
┌──────────────────┐  USB serie  ┌──────────────────────────────┐
│ botones, táctil, │ ──eventos─▶ │ Rust: dispositivo → motor de │
│ rueda            │             │ perfiles → acciones          │
│ LEDs             │ ◀─estado─── │   ▲                 │        │
│ cámara           │ ──JPEG────▶ │   │ gestos          ▼ estado │
└──────────────────┘             │ React: editor, MediaPipe     │
                                 └──────────────────────────────┘
```

Un gesto es **una entrada más**, igual que un botón: el motor recibe `button:1:press` o `gesture:open_palm:hold` y busca la acción asignada.

### Estructura del repositorio

```text
OwlDeck/
├─ src/               React + TypeScript
├─ src-tauri/         Rust: device/, protocol/, engine/, actions/, profiles/
├─ firmware/          PlatformIO, un solo firmware con cámara opcional
├─ docs/              protocolo, montaje y decisiones
└─ .github/workflows/ CI y releases para Windows y Linux
```

## 3. Fases

### Fase 0 · Preparación y pruebas de riesgo (M)

- [x] Instalar Rust (toolchain MSVC), Microsoft C++ Build Tools y PlatformIO.
- [x] Crear el proyecto Tauri 2 + React + TypeScript, con lint, formato y tests.
- [x] CI que compile en Windows y Ubuntu 24.04 LTS desde el primer día.
- [ ] Preparar una máquina virtual con Ubuntu LTS: la CI compila, pero no prueba teclado, bandeja ni puerto serie.
- [x] Elegir licencia: GPL-3.0-or-later.
- [x] **Prueba 0, montaje:** comprobar los pines nuevos en la protoboard: arranque, flasheo, lectura de los 4 botones y cámara funcionando a la vez. [Resultados](docs/prueba-0-montaje.md).
- [x] **Prueba 1, vídeo:** enviar JPEG QVGA por serie y medir fps y pérdidas. En Windows, 10 fps sin pérdidas y gestos reconocidos: [resultados](docs/prueba-1-video.md).
- [ ] **Prueba 2, gestos:** ejecutar MediaPipe en WebView2 y WebKitGTK, también con la ventana oculta en la bandeja. En curso: [resultados](docs/prueba-2-gestos.md).
- [ ] **Prueba 3, teclado:** simular F13-F24, multimedia y texto con `ñ` y tildes en Windows y en Ubuntu LTS con GNOME sobre Wayland. En curso: [resultados](docs/prueba-3-teclado.md).

**Hecho cuando:** la app vacía abre en ambos sistemas y cada prueba tiene una conclusión escrita en `docs/`.

### Fase 1 · Firmware y conexión (M)

- [x] Definir el [protocolo v1](docs/protocolo.md): `HELLO` (versión, controles, si hay cámara), `INPUT`, `SET_LED`, `SET_CAMERA`, `VIDEO`, `PING` y `ERROR`.
- [x] Firmware de los controles con los pines nuevos: escalera de botones con antirrebote y filtrado de la rueda. Las táctiles no están montadas: se añadirán si se montan.
- [x] La rueda envía su **posición**, no solo `VOL+` y `VOL-`.
- [x] Autodetección del puerto y reconexión al desenchufar. Abrir el puerto puede reiniciar la placa: hay que esperar al `HELLO`.
- [x] **Dispositivo simulado** para desarrollar y probar sin la placa.

Comprobado con la placa: la conexión, el vídeo a 10 fps y una respuesta de menos de 20 ms a la vez. Falta desenchufarla de verdad; la reconexión está probada con la simulada.

**Hecho cuando:** pulsar un botón físico ilumina su tecla en la app, y un clic en la app enciende un LED de la placa.

### Fase 2 · MVP: un deck utilizable, v0.1 (L)

- [x] Editor visual con los controles reales de la placa, icono, etiqueta y acción.
- [x] Acciones: atajo, tecla multimedia, F13-F24, escribir texto, abrir aplicación o URL.
- [x] Rueda asignada al volumen del sistema.
- [x] Guardado automático de la configuración.
- [x] Bandeja del sistema, inicio con el equipo e instancia única.
- [x] Importar la configuración del diseñador de ESP32 Lab, y exportar e importar perfiles.
- [x] Instalador para Windows.
- [ ] AppImage y `.deb` para Linux: configurados, sin generar ni probar todavía.

**Hecho cuando:** se puede usar un día entero con la ventana cerrada, sin tocar código.

### Fase 3 · Funciones de Stream Deck, v0.2 (L)

- [x] Perfiles, páginas y carpetas. Multiplican los 6 controles disponibles.
- [x] Pulsación corta, doble y larga, con acciones distintas.
- [x] Multiacciones: secuencias con esperas.
- [x] Botones con estado, reflejado en su LED.
- [x] OBS mediante obs-websocket: escenas, grabar, emitir y silenciar.
- [x] Silenciar el micrófono del sistema y mostrar su estado real.
- [x] Cambio automático de perfil según la aplicación activa. En Linux solo con X11: Wayland no deja consultarla.

OBS está probado con un servidor simulado que sigue su protocolo; falta probarlo con OBS de verdad. Todo está
probado solo en Windows.

**Hecho cuando:** cambiar de escena desde OBS actualiza también el LED del deck.

### Fase 4 · Gestos con la mano, v0.3 (L)

- [x] Fuente de imagen intercambiable: **cámara del ESP32** o **webcam del PC**.
- [x] Captura de cámara en el firmware, con las imágenes divididas en fragmentos pequeños para no retrasar los botones.
- [x] Gestos incluidos en MediaPipe: palma abierta, puño, pulgar arriba, pulgar abajo, victoria, índice arriba y "te quiero".
- [x] Gestos de movimiento propios, a partir de los puntos de la mano: deslizar a los lados y pellizcar para controlar un valor.
- [x] Contra falsos positivos: confianza mínima, tiempo de permanencia, espera entre gestos y **gesto o botón de activación**.
- [x] Vista previa con los puntos de la mano y ajuste de sensibilidad.
- [x] Privacidad: todo se procesa en local, no se guardan imágenes, hay indicador de cámara activa y un botón para apagarla.

Probado con una webcam simulada y con la cámara de la placa (10 fps). Deslizar y pellizcar solo están probados
con movimientos simulados.

- [ ] Prueba de uso real de 30 minutos, para medir los disparos accidentales.

**Hecho cuando:** en 30 minutos de trabajo normal hay como máximo un disparo accidental, y al menos 9 de cada 10 gestos intencionados funcionan.

### Fase 5 · Extensiones y pulido, v0.4 (L)

- [x] [Plugins](docs/plugins.md) con permisos explícitos. Solo describen peticiones HTTP, no ejecutan código.
- [x] Integraciones: Home Assistant, HTTP/webhooks y Spotify (teclas multimedia y direcciones `spotify:`; su API pediría una cuenta de desarrollador).
- [x] Combinaciones: gesto + botón, o gestos distintos según el perfil.
- [x] Gestos personalizados grabados por el usuario.
- [ ] LED RGB, zumbador y LDR como módulos opcionales, mediante expansor I²C. Pendiente de montarlos.
- [x] Biblioteca de iconos y temas.

### Fase 6 · Versión 1.0 (M)

- [x] Asistente inicial: detectar la placa, instalar el firmware y probar los controles.
- [x] Instalar el firmware desde la app, con `espflash` como librería de Rust. Probado con la placa: 14 segundos.
- [x] Aviso de firmware incompatible o antiguo.
- [x] [Guía de montaje](docs/montaje.md).
- [x] Flujo de GitHub que compila los instaladores y prepara la publicación. Sin estrenar.
- [ ] Actualizaciones firmadas de la app: hace falta crear una clave privada y guardarla.
- [ ] Caja imprimible en 3D: hay que medir el montaje final.
- [ ] Probar todo en Ubuntu, con X11 y con Wayland.

### Mejoras tras la fase 6

- [x] Mover teclas arrastrándolas, copiar y pegar, deshacer y rehacer.
- [x] Teclas con dos estados.
- [x] Registro de errores, que se guarda desde Ajustes → Diagnóstico.
- [x] Interfaz en inglés, con selector en Ajustes.
- [ ] Copia de seguridad de toda la configuración.

### Ideas para después

Conexión inalámbrica (WiFi o BLE), pantalla OLED/TFT, encoder rotatorio, varios decks a la vez, versión para ESP32-S3 (USB nativo) y macOS.

## 4. Riesgos

| Riesgo | Impacto | Plan |
|---|---|---|
| La webcam falla dentro de WebKitGTK (Linux) | Alto | Capturar desde Rust y pasar los fotogramas a la interfaz, como con la cámara del ESP32 |
| MediaPipe va lento o se pausa con la ventana oculta | Alto | Prueba 2; alternativa: inferencia en Rust con ONNX Runtime |
| Simular teclas en Wayland es inestable | Alto | Capa intercambiable: `enigo` en Windows y `uinput` como candidato en Ubuntu, con su regla udev |
| La cámara GC0308 no comprime en JPEG | Medio | En blanco y negro llega a unos 10 fps a 320x240. Alternativa: webcam del PC |
| El puerto serie limita el vídeo | Medio | El CH340 pierde bytes por encima de 500 000 baudios (50 KB/s). Basta con imágenes de menos de 5 KB. Si no, WiFi |
| Linux no da acceso al puerto | Medio | Regla udev o grupo `dialout`, y detectar conflictos con `brltty` |
| Un perfil importado ejecuta comandos peligrosos | Medio | Mostrar sus acciones y pedir confirmación antes de activarlo |
| Contraseñas (OBS, etc.) en el JSON | Medio | Guardarlas en el almacén de credenciales del sistema |

## 5. Referencias

- [OpenDeck](https://github.com/nekename/OpenDeck): app similar hecha con Tauri, compatible con plugins de Elgato. Útil para estudiar perfiles y plugins. También es GPL: antes de reutilizar código, comprobar la versión de su licencia y conservar la atribución.
- [Requisitos de Tauri 2](https://v2.tauri.app/start/prerequisites)
- [MediaPipe Gesture Recognizer para web](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer/web_js)
- [WebRTC en WebKitGTK con Tauri](https://github.com/tauri-apps/tauri/discussions/8426)
- [enigo](https://github.com/enigo-rs/enigo): simulación de teclado; Wayland y libei son experimentales
- [espflash](https://docs.rs/crate/espflash/4.5.0/source/README.md)

## 6. Licencia

OwlDeck se publica bajo **GPL-3.0-or-later** (ver [LICENSE](LICENSE)).

- Quien distribuya una versión modificada debe ofrecer su código bajo la misma licencia. Un uso privado, sin distribuirla, no obliga a publicarla.
- La GPL permite el uso comercial y la venta.
- **No copiar código de los tutoriales de Freenove:** su licencia CC BY-NC-SA 3.0 prohíbe el uso comercial y no es compatible con la GPL. El firmware se escribe desde cero o a partir del código original de ESP32 Lab.
- Las dependencias y los modelos incluidos deben tener licencias compatibles.

## 7. Siguiente paso

Usar OwlDeck a diario en Windows, medir los gestos accidentales y probarlo en Ubuntu.
