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

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info])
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
