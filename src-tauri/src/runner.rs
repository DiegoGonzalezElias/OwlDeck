//! Hilo del motor: recibe lo que pasa y aplica los efectos.

use std::{
    path::PathBuf,
    sync::mpsc::{Receiver, RecvTimeoutError, Sender},
    thread,
    time::{Duration, Instant},
};

use tauri::{AppHandle, Emitter};

use crate::{
    actions::{self, Action},
    audio,
    config::{Config, write_atomic},
    device::{Device, Status},
    engine::{Core, Effect, Position},
    protocol::{HostMessage, Input},
};

pub enum Message {
    Status(Status),
    Input(Input),
    Config(Box<Config>),
    GoTo { profile: String, page: String },
    Run(Vec<Action>),
    Position(Sender<Position>),
}

pub struct Runner {
    pub app: AppHandle,
    pub device: Device,
    pub core: Core,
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
            let effects = match self.messages.recv_timeout(wait) {
                Ok(message) => self.handle(message),
                Err(RecvTimeoutError::Timeout) => self.core.tick(Instant::now()),
                Err(RecvTimeoutError::Disconnected) => return,
            };
            for effect in effects {
                self.apply(effect);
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
            Message::Position(reply) => {
                let _ = reply.send(self.core.position().clone());
                vec![]
            }
        }
    }

    fn apply(&self, effect: Effect) {
        match effect {
            Effect::SetLed { index, on } => self.device.send(HostMessage::SetLed { index, on }),
            Effect::SetVolume(volume) => self.report(audio::set_volume(volume)),
            Effect::Run(list) => {
                // En su hilo: una secuencia con esperas no debe parar el deck
                let app = self.app.clone();
                thread::spawn(move || {
                    if let Err(error) = actions::run(&list) {
                        let _ = app.emit("action-error", error);
                    }
                });
            }
            Effect::Moved => {
                let position = self.core.position();
                let _ = self.app.emit("position", position);
                self.report(write_atomic(&self.state_path, &position.profile));
            }
        }
    }

    fn report(&self, result: Result<(), String>) {
        if let Err(error) = result {
            let _ = self.app.emit("action-error", error);
        }
    }
}
