# OwlDeck

Un Stream Deck propio con un ESP32: app de escritorio para Windows y Linux que asigna acciones a botones, teclas táctiles, rueda y gestos de la mano.

> En desarrollo. Ver el [roadmap](ROADMAP.md).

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

Requiere [PlatformIO](https://platformio.org). El cableado está en el [roadmap](ROADMAP.md#1-qué-hardware-tenemos) y los mensajes, en el [protocolo](docs/protocolo.md).

```sh
pio run -d firmware -t upload
```

## Licencia

[GPL-3.0-or-later](LICENSE).
