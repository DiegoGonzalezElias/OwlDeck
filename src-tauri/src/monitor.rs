//! Vigila lo que puede cambiar fuera de la app: la aplicación activa y el micrófono.

use std::{
    collections::VecDeque,
    sync::{Arc, Mutex, mpsc::Sender},
    thread,
    time::Duration,
};

use crate::{active_app::active_app, audio, runner::Message};

/// En Linux cada consulta lanza un proceso.
const INTERVAL: Duration = Duration::from_millis(if cfg!(windows) { 500 } else { 1500 });
const RECENT: usize = 8;

#[derive(Clone, Default)]
pub struct Monitor(Arc<Mutex<VecDeque<String>>>);

impl Monitor {
    pub fn start(engine: Sender<Message>) -> Self {
        let monitor = Self::default();
        let recent = monitor.clone();
        thread::Builder::new()
            .name("vigilante".into())
            .spawn(move || recent.run(&engine))
            .expect("no se pudo crear el hilo vigilante");
        monitor
    }

    fn run(self, engine: &Sender<Message>) {
        let own = std::env::current_exe()
            .ok()
            .and_then(|path| Some(path.file_name()?.to_str()?.to_lowercase()));
        let mut last_app = None;
        let mut last_muted = None;
        loop {
            let app = active_app();
            if app != last_app {
                last_app = app.clone();
                // Abrir OwlDeck no cambia el perfil: si no, no se podría editar
                if let Some(app) = app.filter(|app| Some(app) != own.as_ref()) {
                    self.remember(&app);
                    if engine.send(Message::ActiveApp(app)).is_err() {
                        return;
                    }
                }
            }
            let muted = audio::microphone_muted();
            if muted != last_muted {
                last_muted = muted;
                if engine.send(Message::Microphone(muted)).is_err() {
                    return;
                }
            }
            thread::sleep(INTERVAL);
        }
    }

    fn remember(&self, app: &str) {
        let mut recent = self.0.lock().unwrap();
        recent.retain(|name| name != app);
        recent.push_front(app.into());
        recent.truncate(RECENT);
    }

    pub fn recent_apps(&self) -> Vec<String> {
        self.0.lock().unwrap().iter().cloned().collect()
    }
}
