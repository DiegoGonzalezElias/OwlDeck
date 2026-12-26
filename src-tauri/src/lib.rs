mod keyboard;
mod video;

use std::{thread, time::Duration};

use enigo::{Enigo, Settings};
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

/// En Windows no sirve `is_focused`: da falso cuando el foco lo tiene WebView2, dentro de la ventana.
#[cfg(windows)]
fn is_foreground(window: &tauri::WebviewWindow) -> tauri::Result<bool> {
    #[link(name = "user32")]
    unsafe extern "system" {
        safe fn GetForegroundWindow() -> *mut std::ffi::c_void;
    }
    Ok(window.hwnd()?.0 == GetForegroundWindow())
}

#[cfg(not(windows))]
fn is_foreground(window: &tauri::WebviewWindow) -> tauri::Result<bool> {
    window.is_focused()
}

/// Prueba 3 (temporal). Las teclas van a la ventana activa, sea cual sea, así que se comprueba antes:
/// sin `delay` tiene que ser OwlDeck; con `delay`, otra a la que el usuario cambia en ese tiempo.
fn spike_keyboard(window: &tauri::WebviewWindow, delay: Option<u64>) -> Result<Enigo, String> {
    if let Some(seconds) = delay {
        thread::sleep(Duration::from_secs(seconds.min(10)));
    }
    let focused = is_foreground(window).map_err(|error| error.to_string())?;
    if focused && delay.is_some() {
        return Err("No se ha enviado nada: OwlDeck seguía siendo la ventana activa".into());
    }
    if !focused && delay.is_none() {
        return Err("No se ha enviado nada: OwlDeck ya no es la ventana activa".into());
    }
    Enigo::new(&Settings::default()).map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn spike_keys(
    window: tauri::WebviewWindow,
    keys: Vec<String>,
    delay: Option<u64>,
) -> Result<(), String> {
    let keys = keys
        .iter()
        .map(|name| keyboard::parse_key(name).ok_or(format!("Tecla desconocida: {name}")))
        .collect::<Result<Vec<_>, _>>()?;
    let mut enigo = spike_keyboard(&window, delay)?;
    keyboard::send_combo(&mut enigo, &keys).map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn spike_text(
    window: tauri::WebviewWindow,
    text: String,
    delay: Option<u64>,
) -> Result<(), String> {
    let mut enigo = spike_keyboard(&window, delay)?;
    keyboard::send_text(&mut enigo, &text).map_err(|error| error.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            app_info,
            spike_hide_window,
            spike_keys,
            spike_text,
            video::spike_video,
            video::spike_video_stop
        ])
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
