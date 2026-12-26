mod device;
#[allow(dead_code)] // lo usarán las acciones, en la Fase 2
mod keyboard;
mod protocol;
mod simulator;

use serde::Serialize;
use tauri::{Emitter, Manager, State};

use device::{Device, Event, Status};
use protocol::{HostMessage, Input};
use simulator::Simulator;

/// Debe coincidir con `AppInfo` en `src/api.ts`.
#[derive(Debug, Serialize, PartialEq)]
struct AppInfo {
    name: &'static str,
    version: &'static str,
    simulator: bool,
}

#[tauri::command]
fn app_info(device: State<Device>) -> AppInfo {
    AppInfo {
        name: env!("CARGO_PKG_NAME"),
        version: env!("CARGO_PKG_VERSION"),
        simulator: device.simulator.is_some(),
    }
}

#[tauri::command]
fn device_status(device: State<Device>) -> Status {
    device.status()
}

#[tauri::command]
fn set_led(device: State<Device>, index: u8, on: bool) {
    device.send(HostMessage::SetLed { index, on });
}

/// Pulsa un control de la placa simulada. Sin ella, no hace nada.
#[tauri::command]
fn simulate_input(device: State<Device>, input: Input) {
    if let Some(board) = &device.simulator {
        board.send(input);
    }
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let simulator = std::env::var_os("OWLDECK_SIMULATOR").map(|_| Simulator::default());
            app.manage(Device::start(simulator, move |event| {
                let _ = match event {
                    Event::Status(status) => handle.emit("device-status", status),
                    Event::Input(input) => handle.emit("device-input", input),
                    Event::Error(text) => handle.emit("device-error", text),
                    Event::Image(_) => Ok(()),
                };
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            device_status,
            set_led,
            simulate_input
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar OwlDeck");
}
