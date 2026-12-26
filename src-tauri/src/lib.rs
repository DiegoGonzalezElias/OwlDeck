#[macro_use]
mod language;

mod actions;
mod active_app;
mod audio;
mod config;
mod credentials;
mod device;
mod engine;
mod flasher;
mod http;
mod import;
mod integrations;
mod keyboard;
mod log;
mod monitor;
mod obs;
mod plugins;
mod protocol;
mod runner;
mod simulator;

use std::{
    fs,
    path::PathBuf,
    sync::{
        Arc, Mutex,
        mpsc::{Sender, channel},
    },
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WindowEvent, Wry,
    ipc::{Channel, InvokeResponseBody},
    menu::{MenuBuilder, MenuItem, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_dialog::DialogExt;

use actions::Action;
use config::Config;
use credentials::Credentials;
use device::{Device, Event, Status, UsbPort};
use engine::Core;
use import::Imported;
use integrations::{HOME_ASSISTANT, Integrations};
use monitor::Monitor;
use obs::Obs;
use plugins::Installed;
use protocol::{CameraMode, HostMessage, Input};
use runner::{Message, Runner, Snapshot};
use simulator::Simulator;

/// Argumento con el que arranca junto al sistema: directo a la bandeja.
const HIDDEN: &str = "--hidden";

const TRAY: &str = "owldeck";
/// Con esta calidad, en blanco y negro llega a 10 imágenes por segundo (ver `docs/prueba-1-video.md`).
const BOARD_CAMERA: HostMessage = HostMessage::SetCamera {
    mode: CameraMode::Gray,
    quality: 30,
};

const VIDEO_LOG: Duration = Duration::from_secs(60);
/// Sin imágenes durante este tiempo, se considera que se apagó.
const VIDEO_PAUSE: Duration = Duration::from_secs(5);

/// Quién recibe las imágenes de la placa, si su cámara está encendida.
type BoardVideo = Arc<Mutex<Option<Channel<InvokeResponseBody>>>>;

/// Apunta cada minuto que el vídeo sigue llegando: si el equipo se cae, se sabe cuándo.
#[derive(Default)]
struct VideoLog {
    images: u32,
    /// Cuándo empezó la cuenta y cuándo llegó la última imagen.
    times: Option<(Instant, Instant)>,
}

impl VideoLog {
    fn count(&mut self) {
        let now = Instant::now();
        let since = match self.times {
            Some((since, last)) if now - last < VIDEO_PAUSE => since,
            _ => {
                log::write("Vídeo de la placa: empieza");
                self.images = 0;
                now
            }
        };
        self.times = Some((since, now));
        self.images += 1;
        let elapsed = now - since;
        if elapsed >= VIDEO_LOG {
            log::write(&format!(
                "Vídeo de la placa: {} imágenes en {} s",
                self.images,
                elapsed.as_secs()
            ));
            *self = Self {
                images: 0,
                times: Some((now, now)),
            };
        }
    }
}

struct Deck {
    board_video: BoardVideo,
    device: Device,
    engine: Sender<Message>,
    obs: Obs,
    monitor: Monitor,
    credentials: Credentials,
    integrations: Integrations,
    config: Mutex<Config>,
    config_path: PathBuf,
    /// Aviso de que la configuración no se pudo leer.
    warning: Option<String>,
    /// `None` si no hay bandeja: entonces, cerrar la ventana tiene que cerrar la app.
    tray: Option<Tray>,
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
    has_home_assistant_token: bool,
    /// Hay pistas sobre el sistema que la interfaz necesita.
    can_detect_apps: bool,
    bundled_firmware: [u8; 3],
    /// El que se usa si se elige el del sistema.
    system_language: &'static str,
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
        has_home_assistant_token: !core.credentials.get(HOME_ASSISTANT).is_empty(),
        bundled_firmware: flasher::VERSION,
        system_language: language::system(),
        can_detect_apps: cfg!(windows) || std::env::var_os("WAYLAND_DISPLAY").is_none(),
        warning: core.warning.clone(),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    })
}

#[tauri::command]
fn save_config(app: AppHandle, core: State<Deck>, config: Config) -> Result<(), String> {
    config.validate()?;
    let mut current = core.config.lock().unwrap();
    config.save(&core.config_path)?;
    if current.settings.obs != config.settings.obs {
        core.obs
            .configure(config.settings.obs.clone(), core.credentials.obs_password());
    }
    if current.settings.language != config.settings.language {
        language::set(&config.settings.language);
        if let Some(tray) = &core.tray {
            tray.translate(&app);
        }
    }
    core.integrations.configure(config.settings.clone());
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

/// Ficha de Home Assistant (`homeAssistant`) o ajuste secreto (`plugin/<id>/<clave>`).
#[tauri::command]
fn set_secret(core: State<Deck>, name: String, value: String) -> Result<(), String> {
    if name != HOME_ASSISTANT && !name.starts_with("plugin/") {
        return Err(tr!("Secreto desconocido", "Unknown secret"));
    }
    core.credentials.set(&name, &value)
}

#[tauri::command]
fn plugins(core: State<Deck>) -> Installed {
    core.integrations.plugins()
}

#[tauri::command]
fn open_plugins_folder(core: State<Deck>) -> Result<(), String> {
    let folder = &core.integrations.folder;
    fs::create_dir_all(folder)
        .and_then(|()| open::that_detached(folder))
        .map_err(|error| error.to_string())
}

/// Últimas aplicaciones en primer plano, para elegirlas en un perfil.
#[tauri::command]
fn recent_apps(core: State<Deck>) -> Vec<String> {
    core.monitor.recent_apps()
}

#[tauri::command]
fn usb_ports() -> Vec<UsbPort> {
    device::usb_ports()
}

/// Sustituye lo que haya en la placa por el firmware incluido. El avance llega de 0 a 100.
#[tauri::command(async)]
fn install_firmware(core: State<Deck>, port: String, progress: Channel<u8>) -> Result<(), String> {
    let mut last = None;
    log::write(&format!("Instalando el firmware en {port}"));
    core.device.set_paused(true);
    let result = flasher::install(&port, |percent| {
        if last.replace(percent) != Some(percent) {
            let _ = progress.send(percent);
        }
    });
    core.device.set_paused(false);
    log::write(&match &result {
        Ok(()) => "Firmware instalado".into(),
        Err(error) => format!("Firmware: {error}"),
    });
    result
}

#[tauri::command]
fn gesture(core: State<Deck>, id: String) {
    let _ = core.engine.send(Message::Gesture(id));
}

#[tauri::command]
fn pinch(core: State<Deck>, steps: i32) {
    let _ = core.engine.send(Message::Pinch(steps));
}

#[tauri::command]
fn gesture_armed(core: State<Deck>, armed: bool) {
    let _ = core.engine.send(Message::Armed(armed));
}

/// Enciende la cámara de la placa y envía sus imágenes, en JPEG, por `images`.
#[tauri::command]
fn start_board_camera(
    core: State<Deck>,
    images: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    if matches!(core.device.status(), Status::Connected { hello, .. } if !hello.camera) {
        return Err(tr!(
            "Esta placa no tiene cámara",
            "This board has no camera"
        ));
    }
    *core.board_video.lock().unwrap() = Some(images);
    core.device.send(BOARD_CAMERA);
    Ok(())
}

#[tauri::command]
fn stop_board_camera(core: State<Deck>) {
    *core.board_video.lock().unwrap() = None;
    core.device.send(HostMessage::SetCamera {
        mode: CameraMode::Off,
        quality: 30,
    });
}

/// Avisa en la bandeja de que hay una cámara encendida, aunque la ventana esté cerrada.
#[tauri::command]
fn camera_active(app: AppHandle, core: State<Deck>, active: bool) {
    if let Some(tray) = &core.tray {
        tray.set_camera(&app, active);
    }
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
        .ok_or(tr!(
            "El perfil ya no existe",
            "The profile no longer exists"
        ))?;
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

/// Error de la interfaz.
#[tauri::command]
fn log_error(text: String) {
    let text: String = text.chars().take(2000).collect();
    log::write(&format!("Interfaz: {text}"));
}

/// Devuelve `false` si se cancela.
#[tauri::command(async)]
fn export_log(app: AppHandle) -> Result<bool, String> {
    let chosen = app
        .dialog()
        .file()
        .set_file_name("owldeck.log")
        .add_filter(tr!("Registro", "Log"), &["log", "txt"])
        .blocking_save_file();
    let Some(path) = chosen.and_then(|path| path.into_path().ok()) else {
        return Ok(false);
    };
    fs::write(path, log::read()).map_err(|error| error.to_string())?;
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
        tr!("perfil", "profile")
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

struct Tray {
    open: MenuItem<Wry>,
    /// Apaga la cámara; solo se puede usar con ella encendida.
    camera: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

impl Tray {
    /// Textos en el idioma activo.
    fn translate(&self, app: &AppHandle) {
        let _ = self.open.set_text(tr!("Abrir OwlDeck", "Open OwlDeck"));
        let _ = self
            .camera
            .set_text(tr!("Apagar la cámara", "Turn off the camera"));
        let _ = self.quit.set_text(tr!("Salir", "Quit"));
        self.set_camera(app, self.camera.is_enabled().unwrap_or(false));
    }

    fn set_camera(&self, app: &AppHandle, active: bool) {
        let _ = self.camera.set_enabled(active);
        if let Some(icon) = app.tray_by_id(TRAY) {
            let text = if active {
                tr!("OwlDeck · cámara encendida", "OwlDeck · camera on")
            } else {
                "OwlDeck".into()
            };
            let _ = icon.set_tooltip(Some(text));
        }
    }
}

fn create_tray(app: &AppHandle) -> tauri::Result<Tray> {
    let item = |id| MenuItemBuilder::with_id(id, "").build(app);
    let items = Tray {
        open: item("open")?,
        camera: item("camera")?,
        quit: item("quit")?,
    };
    items.camera.set_enabled(false)?;
    let menu = MenuBuilder::new(app)
        .item(&items.open)
        .item(&items.camera)
        .separator()
        .item(&items.quit)
        .build()?;
    let mut tray = TrayIconBuilder::with_id(TRAY)
        .tooltip("OwlDeck")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "camera" => {
                let _ = app.emit("camera-off", ());
            }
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
    tray.build(app)?;
    items.translate(app);
    Ok(items)
}

fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let folder = match std::env::var_os("OWLDECK_DATA_DIR") {
        Some(folder) => PathBuf::from(folder),
        None => app.path().app_config_dir()?,
    };
    log::start(&folder.join("registro"));
    let config_path = folder.join("config.json");
    let state_path = folder.join("perfil.txt");
    language::set("system"); // para lo que diga o cree la carga
    let (config, warning) = Config::load(&config_path);
    language::set(&config.settings.language);
    if let Some(warning) = &warning {
        log::write(warning);
    }
    let last_profile = fs::read_to_string(&state_path).ok();

    let (engine, messages) = channel();
    let simulator = std::env::var_os("OWLDECK_SIMULATOR").map(|_| Simulator::default());
    let board_video = BoardVideo::default();
    let device = Device::start(simulator, {
        let app = app.clone();
        let board_video = board_video.clone();
        let engine = engine.clone();
        let video = Mutex::new(VideoLog::default());
        move |event| {
            let _ = match event {
                Event::Status(status) => {
                    log::write(&format!("Placa: {status:?}"));
                    let _ = engine.send(Message::Status(status.clone()));
                    // Al reconectar, la placa empieza con la cámara apagada
                    if matches!(status, Status::Connected { .. })
                        && board_video.lock().unwrap().is_some()
                        && let Some(deck) = app.try_state::<Deck>()
                    {
                        deck.device.send(BOARD_CAMERA);
                    }
                    app.emit("device-status", status)
                }
                Event::Input(input) => {
                    let _ = engine.send(Message::Input(input));
                    app.emit("device-input", input)
                }
                Event::Error(text) => {
                    log::write(&format!("Placa: {text}"));
                    app.emit("device-error", text)
                }
                Event::Image(jpeg) => match &*board_video.lock().unwrap() {
                    Some(images) => {
                        video.lock().unwrap().count();
                        images.send(InvokeResponseBody::Raw(jpeg))
                    }
                    None => Ok(()),
                },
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
                log::write(&format!("OBS: {error}"));
                let _ = app.emit("action-error", error);
            }
        }
    });
    let credentials = Credentials::new();
    if config.settings.obs.enabled {
        obs.configure(config.settings.obs.clone(), credentials.obs_password());
    }
    let integrations = Integrations::new(
        config.settings.clone(),
        credentials.clone(),
        folder.join("plugins"),
    );
    Runner {
        app: app.clone(),
        integrations: integrations.clone(),
        device: device.clone(),
        obs: obs.clone(),
        engine: engine.clone(),
        core: Core::new(config.clone(), last_profile.as_deref()),
        messages,
        state_path,
    }
    .spawn();

    let monitor = Monitor::start(engine.clone());

    let tray = create_tray(app)
        .inspect_err(|error| log::write(&format!("Sin icono en la bandeja: {error}")))
        .ok();
    let has_tray = tray.is_some();
    app.manage(Deck {
        device,
        engine,
        obs,
        monitor,
        credentials,
        integrations,
        config: Mutex::new(config),
        config_path,
        warning,
        tray,
        board_video,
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
                if core.tray.is_some() && core.config.lock().unwrap().settings.close_to_tray {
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
            usb_ports,
            install_firmware,
            gesture,
            pinch,
            gesture_armed,
            start_board_camera,
            stop_board_camera,
            camera_active,
            set_obs_password,
            set_secret,
            plugins,
            open_plugins_folder,
            recent_apps,
            set_autostart,
            export_profile,
            read_profile,
            choose_file,
            log_error,
            export_log,
            simulate_input
        ])
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar OwlDeck")
        .run(|_, event| {
            if let RunEvent::Exit = event {
                log::closed();
            }
        });
}
