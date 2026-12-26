mod actions;
mod active_app;
mod audio;
mod config;
mod credentials;
mod device;
mod engine;
mod import;
mod keyboard;
mod monitor;
mod obs;
mod protocol;
mod runner;
mod simulator;

use std::{
    fs,
    path::PathBuf,
    sync::{
        Mutex,
        mpsc::{Sender, channel},
    },
};

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager, State, WindowEvent,
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_dialog::DialogExt;

use actions::Action;
use config::Config;
use credentials::Credentials;
use device::{Device, Event, Status};
use engine::Core;
use import::Imported;
use monitor::Monitor;
use obs::Obs;
use protocol::Input;
use runner::{Message, Runner, Snapshot};
use simulator::Simulator;

/// Argumento con el que arranca junto al sistema: directo a la bandeja.
const HIDDEN: &str = "--hidden";

struct Deck {
    device: Device,
    engine: Sender<Message>,
    obs: Obs,
    monitor: Monitor,
    credentials: Credentials,
    config: Mutex<Config>,
    config_path: PathBuf,
    /// Aviso de que la configuración no se pudo leer.
    warning: Option<String>,
    /// Sin bandeja, cerrar la ventana tiene que cerrar la app.
    has_tray: bool,
}

/// Debe coincidir con `AppState` en `src/api.ts`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppState {
    version: &'static str,
    simulator: bool,
    status: Status,
    config: Config,
    live: Snapshot,
    has_obs_password: bool,
    warning: Option<String>,
    autostart: bool,
}

#[tauri::command]
fn app_state(app: AppHandle, core: State<Deck>) -> Result<AppState, String> {
    let (reply, live) = channel();
    let _ = core.engine.send(Message::Snapshot(reply));
    Ok(AppState {
        version: env!("CARGO_PKG_VERSION"),
        simulator: core.device.simulator.is_some(),
        status: core.device.status(),
        config: core.config.lock().unwrap().clone(),
        live: live.recv().map_err(|error| error.to_string())?,
        has_obs_password: !core.credentials.obs_password().is_empty(),
        warning: core.warning.clone(),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    })
}

#[tauri::command]
fn save_config(core: State<Deck>, config: Config) -> Result<(), String> {
    config.validate()?;
    let mut current = core.config.lock().unwrap();
    config.save(&core.config_path)?;
    if current.settings.obs != config.settings.obs {
        core.obs
            .configure(config.settings.obs.clone(), core.credentials.obs_password());
    }
    *current = config.clone();
    let _ = core.engine.send(Message::Config(Box::new(config)));
    Ok(())
}

#[tauri::command]
fn go_to(core: State<Deck>, profile: String, page: String) {
    let _ = core.engine.send(Message::GoTo { profile, page });
}

/// La contraseña no se guarda en la configuración, sino en el almacén del sistema.
#[tauri::command]
fn set_obs_password(core: State<Deck>, password: String) -> Result<(), String> {
    core.credentials.set_obs_password(&password)?;
    let settings = core.config.lock().unwrap().settings.obs.clone();
    core.obs.configure(settings, password);
    Ok(())
}

/// Últimas aplicaciones en primer plano, para elegirlas en un perfil.
#[tauri::command]
fn recent_apps(core: State<Deck>) -> Vec<String> {
    core.monitor.recent_apps()
}

/// Botón «Probar» del editor.
#[tauri::command]
fn run_actions(core: State<Deck>, actions: Vec<Action>) {
    let _ = core.engine.send(Message::Run(actions));
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    let autostart = app.autolaunch();
    let result = if enabled {
        autostart.enable()
    } else {
        autostart.disable()
    };
    result.map_err(|error| error.to_string())
}

/// Devuelve `false` si se cancela.
#[tauri::command(async)]
fn export_profile(app: AppHandle, core: State<Deck>, id: String) -> Result<bool, String> {
    let config = core.config.lock().unwrap().clone();
    let profile = config
        .profiles
        .iter()
        .find(|profile| profile.id == id)
        .ok_or("El perfil ya no existe")?;
    let chosen = app
        .dialog()
        .file()
        .set_file_name(format!("{}.json", safe_file_name(&profile.name)))
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(path) = chosen.and_then(|path| path.into_path().ok()) else {
        return Ok(false);
    };
    fs::write(path, import::export(profile)).map_err(|error| error.to_string())?;
    Ok(true)
}

/// Lee un perfil, sin añadirlo. `None` si se cancela.
#[tauri::command(async)]
fn read_profile(app: AppHandle) -> Result<Option<Imported>, String> {
    let chosen = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(path) = chosen.and_then(|path| path.into_path().ok()) else {
        return Ok(None);
    };
    let text = fs::read_to_string(path).map_err(|error| error.to_string())?;
    import::parse(&text).map(Some)
}

/// Elige un programa o archivo para la acción «Abrir».
#[tauri::command(async)]
fn choose_file(app: AppHandle) -> Option<PathBuf> {
    app.dialog().file().blocking_pick_file()?.into_path().ok()
}

/// Pulsa un control de la placa simulada. Sin ella, no hace nada.
#[tauri::command]
fn simulate_input(core: State<Deck>, input: Input) {
    if let Some(board) = &core.device.simulator {
        board.send(input);
    }
}

fn safe_file_name(name: &str) -> String {
    let name: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || " -_".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    if name.trim().is_empty() {
        "perfil".into()
    } else {
        name
    }
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .item(&MenuItemBuilder::with_id("open", "Abrir OwlDeck").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("quit", "Salir").build(app)?)
        .build()?;
    let mut tray = TrayIconBuilder::new()
        .tooltip("OwlDeck")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app).map(drop)
}

fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let folder = match std::env::var_os("OWLDECK_DATA_DIR") {
        Some(folder) => PathBuf::from(folder),
        None => app.path().app_config_dir()?,
    };
    let config_path = folder.join("config.json");
    let state_path = folder.join("perfil.txt");
    let (config, warning) = Config::load(&config_path);
    let last_profile = fs::read_to_string(&state_path).ok();

    let (engine, messages) = channel();
    let simulator = std::env::var_os("OWLDECK_SIMULATOR").map(|_| Simulator::default());
    let device = Device::start(simulator, {
        let app = app.clone();
        let engine = engine.clone();
        move |event| {
            let _ = match event {
                Event::Status(status) => {
                    let _ = engine.send(Message::Status(status.clone()));
                    app.emit("device-status", status)
                }
                Event::Input(input) => {
                    let _ = engine.send(Message::Input(input));
                    app.emit("device-input", input)
                }
                Event::Error(text) => app.emit("device-error", text),
                Event::Image(_) => Ok(()),
            };
        }
    });
    let obs = Obs::start({
        let app = app.clone();
        let engine = engine.clone();
        move |event| match event {
            obs::Event::State(state) => {
                let _ = engine.send(Message::Obs(state));
            }
            obs::Event::Error(error) => {
                let _ = app.emit("action-error", error);
            }
        }
    });
    let credentials = Credentials::new();
    if config.settings.obs.enabled {
        obs.configure(config.settings.obs.clone(), credentials.obs_password());
    }
    Runner {
        app: app.clone(),
        device: device.clone(),
        obs: obs.clone(),
        engine: engine.clone(),
        core: Core::new(config.clone(), last_profile.as_deref()),
        messages,
        state_path,
    }
    .spawn();

    let monitor = Monitor::start(engine.clone());

    let has_tray = create_tray(app)
        .inspect_err(|error| eprintln!("Sin icono en la bandeja: {error}"))
        .is_ok();
    app.manage(Deck {
        device,
        engine,
        obs,
        monitor,
        credentials,
        config: Mutex::new(config),
        config_path,
        warning,
        has_tray,
    });
    if !has_tray || !std::env::args().any(|argument| argument == HIDDEN) {
        show_window(app);
    }
    Ok(())
}

pub fn run() {
    let mut builder = tauri::Builder::default();
    // Con una carpeta de datos propia (pruebas) puede haber varias a la vez
    if std::env::var_os("OWLDECK_DATA_DIR").is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_window(app);
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN]),
        ))
        .setup(|app| setup(app.handle()))
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let core = window.state::<Deck>();
                if core.has_tray && core.config.lock().unwrap().settings.close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_state,
            save_config,
            go_to,
            run_actions,
            set_obs_password,
            recent_apps,
            set_autostart,
            export_profile,
            read_profile,
            choose_file,
            simulate_input
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar OwlDeck");
}
