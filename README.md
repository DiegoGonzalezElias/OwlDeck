<img src="src/assets/logo.svg" alt="" width="96" />

# OwlDeck

Un Stream Deck propio con un ESP32: app de escritorio para Windows y Linux que asigna acciones a botones, una rueda y gestos de la mano.

> En desarrollo: probado en Windows, sin probar todavía en Linux. Ver el [roadmap](ROADMAP.md).

- **Botones y rueda:** atajos, multimedia, texto, programas, webs, volumen, micrófono y secuencias. Con
  pulsación simple, doble y larga, perfiles, páginas y cambio de perfil según la aplicación activa.
- **Teclas con dos estados:** cada pulsación alterna nombre, icono y acciones, y el LED indica cuál está activo.
- **En español y en inglés:** sigue el idioma del sistema, o se elige en Ajustes.
- **Edición cómoda:** arrastrar para cambiar teclas de sitio, copiar y pegar, deshacer y rehacer.
- **LEDs con el estado real:** micrófono silenciado, OBS grabando, escena activa…
- **Gestos** con la webcam o la cámara de la placa, también grabados por ti. La imagen no sale de tu equipo.
- **Integraciones:** OBS, Home Assistant, webhooks y [plugins](docs/plugins.md).

Para montarlo: [guía de montaje](docs/montaje.md). El firmware se instala desde la propia app.

## Limitaciones en Linux

En Wayland, el sistema no deja saber qué aplicación está activa y puede bloquear las teclas simuladas o pedir
permiso. Con X11 no hay esas restricciones. Si la app no puede abrir la placa, añade tu usuario al grupo
`dialout`; el paquete `.deb` ya lo resuelve con una regla de udev.

## Desarrollo

Requisitos: Node 24 o posterior, Rust estable y las [dependencias de Tauri 2](https://v2.tauri.app/start/prerequisites) de tu sistema.

```sh
npm install
npm run tauri dev
```

Sin la placa, `OWLDECK_SIMULATOR=1` arranca la app con una simulada. Con
`OWLDECK_DRY_RUN=1` las acciones solo se escriben en la consola, y `OWLDECK_DATA_DIR` cambia la carpeta de
la configuración.

Comprobaciones (las mismas que la CI):

```sh
npm run format:check
npm run lint
npm test
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## Firmware

Requiere [PlatformIO](https://platformio.org). Los mensajes están en el [protocolo](docs/protocolo.md).

```sh
pio run -d firmware -t upload
```

La app lleva dentro el firmware ya compilado, en `src-tauri/firmware`. Después de cambiarlo hay que subir su
versión en `protocol.h` y `flasher.rs`, y ejecutar `npm run firmware`.

## Publicar una versión

Sube la versión en `package.json`, `src-tauri/Cargo.toml` y `src-tauri/tauri.conf.json`, y crea una etiqueta
`v1.2.3`. Un flujo de GitHub compila los instaladores y prepara una publicación en borrador.

## Licencia

[GPL-3.0-or-later](LICENSE).
