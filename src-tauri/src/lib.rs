use std::{thread, time::Duration};

use serde::Serialize;

/// Debe coincidir con `AppInfo` en `src/App.tsx`.
#[derive(Debug, Serialize, PartialEq)]
struct AppInfo {
    name: &'static str,
    version: &'static str,
}

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        name: env!("CARGO_PKG_NAME"),
        version: env!("CARGO_PKG_VERSION"),
    }
}

/// Prueba 2 (temporal): esconde la ventana y la recupera sola pasado el tiempo.
#[tauri::command(async)]
fn spike_hide_window(
    window: tauri::WebviewWindow,
    minimize: bool,
    seconds: u64,
) -> tauri::Result<()> {
    if minimize {
        window.minimize()?;
    } else {
        window.hide()?;
    }
    thread::sleep(Duration::from_secs(seconds.min(60)));
    if minimize {
        window.unminimize()
    } else {
        window.show()
    }
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info, spike_hide_window])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar OwlDeck");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_se_serializa_como_espera_la_interfaz() {
        let json = serde_json::to_value(app_info()).unwrap();
        assert_eq!(json["name"], "owldeck");
        assert_eq!(json["version"], env!("CARGO_PKG_VERSION"));
    }
}
