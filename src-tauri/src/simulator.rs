//! Placa simulada: habla el mismo protocolo que la real, para desarrollar y probar sin ella.
//! Se activa con la variable de entorno `OWLDECK_SIMULATOR=1`.

use std::{
    collections::VecDeque,
    io::{self, Read, Write},
    sync::{Arc, Condvar, Mutex},
    time::Duration,
};

use crate::protocol::{BoardMessage, Decoder, Hello, HostMessage, Input, VERSION};

#[derive(Default)]
struct State {
    decoder: Decoder,
    output: VecDeque<u8>,
    leds: [bool; 4],
    unplugged: bool,
    greeted: bool,
}

/// Extremo del PC: se usa como si fuera el puerto serie. Clonarlo da otro mando a la misma placa.
#[derive(Clone, Default)]
pub struct Simulator(Arc<(Mutex<State>, Condvar)>);

impl Simulator {
    pub fn send(&self, input: Input) {
        self.reply(&BoardMessage::Input(input));
    }

    #[cfg(test)]
    pub fn leds(&self) -> [bool; 4] {
        self.0.0.lock().unwrap().leds
    }

    /// Simula desenchufar (y volver a enchufar) el USB.
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn set_unplugged(&self, unplugged: bool) {
        let mut state = self.0.0.lock().unwrap();
        *state = State {
            unplugged,
            ..Default::default()
        };
        self.0.1.notify_all();
    }

    pub fn is_unplugged(&self) -> bool {
        self.0.0.lock().unwrap().unplugged
    }

    fn reply(&self, message: &BoardMessage) {
        let mut state = self.0.0.lock().unwrap();
        state.output.extend(message.encode());
        self.0.1.notify_all();
    }
}

fn unplugged() -> io::Error {
    io::Error::new(io::ErrorKind::BrokenPipe, "placa simulada desenchufada")
}

impl Read for Simulator {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let (lock, ready) = &*self.0;
        let (mut state, _) = ready
            .wait_timeout_while(lock.lock().unwrap(), Duration::from_millis(20), |state| {
                state.output.is_empty() && !state.unplugged
            })
            .unwrap();
        if state.unplugged {
            return Err(unplugged());
        }
        if state.output.is_empty() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        state.output.read(buffer)
    }
}

impl Write for Simulator {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let messages = {
            let mut state = self.0.0.lock().unwrap();
            if state.unplugged {
                return Err(unplugged());
            }
            state.decoder.push(bytes)
        };
        for (kind, payload) in messages {
            match HostMessage::decode(kind, &payload) {
                Some(HostMessage::GetHello) => {
                    self.reply(&BoardMessage::Hello(Hello {
                        protocol: VERSION,
                        firmware: [0, 1, 0],
                        buttons: 4,
                        wheels: 1,
                        leds: 4,
                        camera: false,
                    }));
                    let first = !std::mem::replace(&mut self.0.0.lock().unwrap().greeted, true);
                    if first {
                        self.send(Input::Wheel {
                            index: 0,
                            position: 500,
                        });
                    }
                }
                Some(HostMessage::Ping) => self.reply(&BoardMessage::Pong),
                Some(HostMessage::SetLed { index, on }) => {
                    if let Some(led) = self.0.0.lock().unwrap().leds.get_mut(usize::from(index)) {
                        *led = on;
                    }
                }
                Some(HostMessage::SetCamera { .. }) => self.reply(&BoardMessage::Error {
                    code: 2,
                    text: "la placa simulada no tiene cámara".into(),
                }),
                None => {}
            }
        }
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
