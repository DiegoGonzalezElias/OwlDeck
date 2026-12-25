# OwlDeck

Un Stream Deck propio con un ESP32: app de escritorio para Windows y Linux que asigna acciones a botones, teclas táctiles, rueda y gestos de la mano.

> En desarrollo inicial (Fase 0). Todavía no se conecta con la placa. Ver el [roadmap](ROADMAP.md).

## Desarrollo

Requisitos: Node 24 o posterior, Rust estable y las [dependencias de Tauri 2](https://v2.tauri.app/start/prerequisites) de tu sistema.

```sh
npm install
npm run tauri dev
```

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

Requiere [PlatformIO](https://platformio.org). Por ahora es una prueba de montaje: muestra por el monitor serie los botones, la rueda, las táctiles y la cámara. El cableado está en el [roadmap](ROADMAP.md#1-qué-hardware-tenemos).

```sh
pio run -d firmware -t upload
pio device monitor -d firmware
```

## Licencia

[GPL-3.0-or-later](LICENSE).
