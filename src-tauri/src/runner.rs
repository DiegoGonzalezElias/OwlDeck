//! Hilo del motor: recibe lo que pasa y aplica los efectos.

use std::{
    path::PathBuf,
    sync::mpsc::{Receiver, RecvTimeoutError, Sender},
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::{
    actions::{self, Action},
    audio,
    config::{Config, write_atomic},
    device::{Device, Status},
    engine::{Core, Destination, Effect, External, Position},
    integrations::Integrations,
    log,
    obs::{self, Obs},
    protocol::{HostMessage, Input},
};

pub enum Message {
    Status(Status),
    Input(Input),
    Config(Box<Config>),
    GoTo { profile: String, page: String },
    Run(Vec<Action>),
    Navigate(Destination),
    ActiveApp(String),
    Microphone(Option<bool>),
    Obs(obs::State),
    Gesture(String),
    Pinch(i32),
    Armed(bool),
    Snapshot(Sender<Snapshot>),
}

/// Lo que cambia mientras se usa el deck. Debe coincidir con `Live` en `src/api.ts`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    position: Position,
    leds: Vec<bool>,
    /// Botones de la página en su segundo estado.
    alternated: Vec<String>,
    external: External,
}

/// Acceso de las acciones a la app.
struct ActionContext {
    engine: Sender<Message>,
    obs: Obs,
    integrations: Integrations,
}

impl actions::Context for ActionContext {
    fn navigate(&self, destination: Destination) {
        let _ = self.engine.send(Message::Navigate(destination));
    }

    fn microphone(&self, muted: bool) {
        let _ = self.engine.send(Message::Microphone(Some(muted)));
    }

    fn obs(&self) -> &Obs {
        &self.obs
    }

    fn integrations(&self) -> &Integrations {
        &self.integrations
    }
}

pub struct Runner {
    pub app: AppHandle,
    pub device: Device,
    pub core: Core,
    pub obs: Obs,
    pub integrations: Integrations,
    pub engine: Sender<Message>,
    pub messages: Receiver<Message>,
    /// Recuerda el último perfil usado.
    pub state_path: PathBuf,
}

impl Runner {
    pub fn spawn(self) {
        thread::Builder::new()
            .name("motor".into())
            .spawn(move || self.run())
            .expect("no se pudo crear el hilo del motor");
    }

    fn run(mut self) {
        loop {
            let wait = self
                .core
                .next_deadline()
                .map_or(Duration::from_secs(3600), |at| {
                    at.saturating_duration_since(Instant::now())
                });
            let mut changed;
            let effects = match self.messages.recv_timeout(wait) {
                Ok(Message::Snapshot(reply)) => {
                    let _ = reply.send(self.snapshot());
                    continue;
                }
                Ok(message) => {
                    changed = matches!(message, Message::Microphone(_) | Message::Obs(_));
                    self.handle(message)
                }
                Err(RecvTimeoutError::Timeout) => {
                    changed = false;
                    self.core.tick(Instant::now())
                }
                Err(RecvTimeoutError::Disconnected) => return,
            };
            for effect in effects {
                changed |= matches!(
                    effect,
                    Effect::SetLed { .. } | Effect::Moved | Effect::Alternated
                );
                self.apply(effect);
            }
            if changed {
                let _ = self.app.emit("live", self.snapshot());
            }
        }
    }

    fn handle(&mut self, message: Message) -> Vec<Effect> {
        match message {
            Message::Status(Status::Connected { hello, .. }) => {
                self.core.connected(hello.buttons, hello.leds)
            }
            Message::Status(_) => self.core.connected(0, 0), // no dejar pulsaciones a medias
            Message::Input(input) => self.core.input(input, Instant::now()),
            Message::Config(config) => self.core.set_config(*config),
            Message::GoTo { profile, page } => self.core.go_to(&profile, &page),
            Message::Run(actions) => vec![Effect::Run(actions)],
            Message::Navigate(destination) => self.core.navigate(destination),
            Message::ActiveApp(app) => self.core.app_changed(&app),
            Message::Microphone(muted) => self
                .core
                .set_external(|external| external.microphone_muted = muted),
            Message::Obs(state) => self.core.set_external(|external| external.obs = state),
            Message::Gesture(id) => self.core.gesture(&id),
            Message::Pinch(steps) => self.core.pinch(steps),
            Message::Armed(armed) => self.core.set_armed(armed),
            Message::Snapshot(_) => vec![],
        }
    }

    fn snapshot(&self) -> Snapshot {
        Snapshot {
            position: self.core.position().clone(),
            leds: self.core.leds(),
            alternated: self.core.alternated(),
            external: self.core.external().clone(),
        }
    }

    fn apply(&self, effect: Effect) {
        match effect {
            Effect::SetLed { index, on } => self.device.send(HostMessage::SetLed { index, on }),
            Effect::SetVolume(volume) => self.report(audio::set_volume(volume)),
            Effect::Run(list) => {
                // En su hilo: una secuencia con esperas no debe parar el deck
                let app = self.app.clone();
                let context = ActionContext {
                    engine: self.engine.clone(),
                    obs: self.obs.clone(),
                    integrations: self.integrations.clone(),
                };
                thread::spawn(move || {
                    if let Err(error) = actions::run(&list, &context) {
                        log::write(&format!("Acción: {error}"));
                        let _ = app.emit("action-error", error);
                    }
                });
            }
            Effect::Moved => {
                self.report(write_atomic(&self.state_path, self.core.manual_profile()));
            }
            Effect::Alternated => {}
            Effect::Warn(text) => self.report(Err(text)),
        }
    }

    fn report(&self, result: Result<(), String>) {
        if let Err(error) = result {
            log::write(&format!("Acción: {error}"));
            let _ = self.app.emit("action-error", error);
        }
    }
}
