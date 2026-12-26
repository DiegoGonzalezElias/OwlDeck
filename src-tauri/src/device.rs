//! Conexión con la placa: la busca, habla con ella y se reconecta sola si se desenchufa.

use std::{
    collections::HashMap,
    io::{self, ErrorKind, Read, Write},
    sync::{
        Arc, Mutex,
        mpsc::{Receiver, Sender, channel},
    },
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use serialport::{SerialPort, SerialPortType};

use crate::{
    protocol::{self, BoardMessage, Decoder, Hello, HostMessage, ImageAssembler, Input},
    simulator::Simulator,
};

const HELLO_INTERVAL: Duration = Duration::from_millis(300);
const HELLO_TIMEOUT: Duration = Duration::from_secs(4);
const PING_INTERVAL: Duration = Duration::from_secs(1);
const SILENCE_TIMEOUT: Duration = Duration::from_secs(3);
/// A 500000 baudios llegan unos 150 bytes en este tiempo; el controlador guarda miles.
const POLL_INTERVAL: Duration = Duration::from_millis(3);
const SEARCH_INTERVAL: Duration = Duration::from_millis(1000);
/// Un puerto que no respondió puede ser otro aparato: abrirlo a menudo podría reiniciarlo.
const RETRY_UNKNOWN: Duration = Duration::from_secs(15);

/// Fabricantes de adaptadores USB-serie habituales en placas ESP32: CH340, CP210x, FTDI y Espressif.
const USB_VENDORS: [u16; 4] = [0x1a86, 0x10c4, 0x0403, 0x303a];

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Status {
    Searching,
    #[serde(rename_all = "camelCase")]
    Connected {
        port: String,
        hello: Hello,
    },
    /// La placa responde, pero con otra versión del protocolo.
    #[serde(rename_all = "camelCase")]
    Incompatible {
        port: String,
        protocol: u8,
    },
    /// El sistema no deja abrir el puerto: lo usa otro programa o faltan permisos.
    #[serde(rename_all = "camelCase")]
    Blocked {
        port: String,
        reason: String,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Status(Status),
    Input(Input),
    Image(Vec<u8>),
    Error(String),
}

#[derive(Debug, Clone, Serialize)]
pub struct UsbPort {
    pub port: String,
    pub name: String,
}

/// Puertos en los que puede haber una placa.
pub fn usb_ports() -> Vec<UsbPort> {
    serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|port| match port.port_type {
            SerialPortType::UsbPort(usb) if USB_VENDORS.contains(&usb.vid) => Some(UsbPort {
                port: port.port_name,
                name: usb.product.unwrap_or_default(),
            }),
            _ => None,
        })
        .collect()
}

trait Link: Read + Write + Send {}
impl<T: Read + Write + Send> Link for T {}

/// Lee solo lo que ya ha llegado, sin dejar lecturas a la espera dentro del controlador.
///
/// El del CH340 en Windows puede tumbar el sistema con lecturas en espera y muchos datos seguidos,
/// como el vídeo: <https://github.com/arduino/go-serial/pull/200>.
struct Polled(Box<dyn SerialPort>);

impl Read for Polled {
    /// Si no hay nada, espera un momento y devuelve 0.
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let waiting = self.0.bytes_to_read()? as usize;
        if waiting == 0 {
            thread::sleep(POLL_INTERVAL);
            return Ok(0);
        }
        let length = waiting.min(buffer.len());
        self.0.read(&mut buffer[..length])
    }
}

impl Write for Polled {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.0.write(data)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.0.flush()
    }
}

/// De dónde salen los puertos: el sistema o la placa simulada.
enum Source {
    Serial,
    Simulator(Simulator),
}

impl Source {
    fn ports(&self) -> Vec<String> {
        match self {
            Self::Simulator(board) if board.is_unplugged() => vec![],
            Self::Simulator(_) => vec!["simulada".into()],
            Self::Serial => usb_ports().into_iter().map(|port| port.port).collect(),
        }
    }

    fn open(&self, port: &str) -> Result<Box<dyn Link>, String> {
        match self {
            Self::Simulator(board) => Ok(Box::new(board.clone())),
            Self::Serial => {
                let mut serial = serialport::new(port, protocol::BAUD)
                    .timeout(Duration::from_millis(20))
                    .open()
                    .map_err(|error| error.to_string())?;
                // Con DTR y RTS sueltos la placa no se queda en reinicio
                let _ = serial.write_data_terminal_ready(false);
                let _ = serial.write_request_to_send(false);
                Ok(Box::new(Polled(serial)))
            }
        }
    }
}

struct Shared {
    status: Mutex<Status>,
    /// Libera el puerto mientras se instala el firmware.
    paused: Mutex<bool>,
}

#[derive(Clone)]
pub struct Device {
    shared: Arc<Shared>,
    outgoing: Sender<HostMessage>,
    pub simulator: Option<Simulator>,
}

impl Device {
    /// `on_event` se llama desde el hilo de la conexión: no debe tardar.
    pub fn start(simulator: Option<Simulator>, on_event: impl Fn(Event) + Send + 'static) -> Self {
        let (outgoing, incoming) = channel();
        let shared = Arc::new(Shared {
            status: Mutex::new(Status::Searching),
            paused: Mutex::new(false),
        });
        let source = match &simulator {
            Some(board) => Source::Simulator(board.clone()),
            None => Source::Serial,
        };
        let worker = Worker {
            source,
            shared: shared.clone(),
            incoming,
            on_event: Box::new(on_event),
        };
        thread::Builder::new()
            .name("placa".into())
            .spawn(move || worker.run())
            .expect("no se pudo crear el hilo de la placa");
        Self {
            shared,
            outgoing,
            simulator,
        }
    }

    pub fn status(&self) -> Status {
        self.shared.status.lock().unwrap().clone()
    }

    /// Si no hay placa, el mensaje se pierde: al conectar se envía otra vez el estado completo.
    pub fn send(&self, message: HostMessage) {
        let _ = self.outgoing.send(message);
    }

    /// Suelta el puerto (en unos instantes) y no busca placas hasta quitar la pausa.
    pub fn set_paused(&self, paused: bool) {
        *self.shared.paused.lock().unwrap() = paused;
    }
}

struct Worker {
    source: Source,
    shared: Arc<Shared>,
    incoming: Receiver<HostMessage>,
    on_event: Box<dyn Fn(Event) + Send>,
}

impl Worker {
    fn run(self) {
        let mut retry_after: HashMap<String, Instant> = HashMap::new();
        loop {
            let ports = if self.is_paused() {
                vec![]
            } else {
                self.source.ports()
            };
            retry_after.retain(|port, _| ports.contains(port)); // al reenchufar, probar ya
            let mut problem = None;
            for port in ports {
                if let Some(at) = retry_after.get(&port)
                    && Instant::now() < *at
                {
                    problem = problem.or_else(|| self.last_problem(&port));
                    continue;
                }
                match self.source.open(&port) {
                    Ok(link) => match self.talk(&port, link) {
                        Outcome::Lost => {}
                        Outcome::Silent => {
                            retry_after.insert(port, Instant::now() + RETRY_UNKNOWN);
                        }
                        Outcome::Incompatible(protocol) => {
                            retry_after.insert(port.clone(), Instant::now() + RETRY_UNKNOWN);
                            problem = Some(Status::Incompatible { port, protocol });
                        }
                    },
                    Err(reason) => problem = Some(Status::Blocked { port, reason }),
                }
            }
            self.set_status(problem.unwrap_or(Status::Searching));
            thread::sleep(SEARCH_INTERVAL);
        }
    }

    fn is_paused(&self) -> bool {
        *self.shared.paused.lock().unwrap()
    }

    /// Mantiene el aviso de incompatibilidad mientras se espera para volver a probar.
    fn last_problem(&self, port: &str) -> Option<Status> {
        let status = self.shared.status.lock().unwrap().clone();
        matches!(&status, Status::Incompatible { port: p, .. } if p == port).then_some(status)
    }

    fn set_status(&self, status: Status) {
        let mut current = self.shared.status.lock().unwrap();
        if *current != status {
            *current = status.clone();
            drop(current);
            (self.on_event)(Event::Status(status));
        }
    }

    fn talk(&self, port: &str, mut link: Box<dyn Link>) -> Outcome {
        let mut decoder = Decoder::default();
        let mut images = ImageAssembler::default();
        let mut buffer = [0; 2048];
        let opened = Instant::now();
        let mut last_sent: Option<Instant> = None;
        let mut last_received = opened;
        let mut connected = false;
        while self.incoming.try_recv().is_ok() {} // órdenes viejas, de cuando no había placa

        loop {
            if self.is_paused() {
                return Outcome::Lost;
            }
            let interval = if connected {
                PING_INTERVAL
            } else {
                HELLO_INTERVAL
            };
            if last_sent.is_none_or(|at| at.elapsed() >= interval) {
                let message = if connected {
                    HostMessage::Ping
                } else {
                    HostMessage::GetHello
                };
                if link.write_all(&message.encode()).is_err() {
                    return Outcome::Lost;
                }
                last_sent = Some(Instant::now());
            }
            if connected {
                while let Ok(message) = self.incoming.try_recv() {
                    if link.write_all(&message.encode()).is_err() {
                        return Outcome::Lost;
                    }
                }
                if last_received.elapsed() > SILENCE_TIMEOUT {
                    return Outcome::Lost;
                }
            } else if opened.elapsed() > HELLO_TIMEOUT {
                return Outcome::Silent;
            }

            let read = match read_some(&mut link, &mut buffer) {
                Ok(read) => read,
                Err(_) => return Outcome::Lost,
            };
            for (kind, payload) in decoder.push(&buffer[..read]) {
                let Some(message) = BoardMessage::decode(kind, &payload) else {
                    continue;
                };
                last_received = Instant::now();
                match message {
                    BoardMessage::Hello(hello) if hello.protocol != protocol::VERSION => {
                        return Outcome::Incompatible(hello.protocol);
                    }
                    // Un HELLO con la conexión hecha significa que la placa se ha reiniciado
                    BoardMessage::Hello(hello) => {
                        if connected && opened.elapsed() > HELLO_TIMEOUT {
                            self.set_status(Status::Searching);
                        }
                        connected = true;
                        self.set_status(Status::Connected {
                            port: port.into(),
                            hello,
                        });
                    }
                    _ if !connected => {}
                    BoardMessage::Input(input) => (self.on_event)(Event::Input(input)),
                    BoardMessage::Error { text, .. } => {
                        (self.on_event)(Event::Error(translate(text)));
                    }
                    BoardMessage::Video {
                        image,
                        part,
                        parts,
                        data,
                    } => {
                        if let Some(jpeg) = images.push(image, part, parts, &data) {
                            (self.on_event)(Event::Image(jpeg));
                        }
                    }
                    BoardMessage::Pong => {}
                }
            }
        }
    }
}

enum Outcome {
    /// Se desenchufó o dejó de responder.
    Lost,
    /// Nunca respondió: no es una placa con OwlDeck.
    Silent,
    Incompatible(u8),
}

fn read_some(link: &mut Box<dyn Link>, buffer: &mut [u8]) -> io::Result<usize> {
    match link.read(buffer) {
        Err(error) if matches!(error.kind(), ErrorKind::TimedOut | ErrorKind::Interrupted) => Ok(0),
        result => result,
    }
}

/// Los avisos del firmware vienen en español.
fn translate(text: String) -> String {
    match text.as_str() {
        "no se pudo iniciar" => tr!(
            "La cámara no se pudo iniciar",
            "The camera could not be started"
        ),
        "no detectada" => tr!("Cámara no detectada", "Camera not detected"),
        "tipo desconocido" => tr!(
            "La placa no entiende un mensaje",
            "The board does not understand a message"
        ),
        _ => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn connect() -> (Device, Simulator, Receiver<Event>) {
        let board = Simulator::default();
        let (events, received) = channel();
        let device = Device::start(Some(board.clone()), move |event| {
            let _ = events.send(event);
        });
        (device, board, received)
    }

    fn wait_for(events: &Receiver<Event>, wanted: impl Fn(&Event) -> bool) -> Event {
        let limit = Instant::now() + Duration::from_secs(5);
        while let Ok(event) = events.recv_timeout(limit - Instant::now()) {
            if wanted(&event) {
                return event;
            }
        }
        panic!("no llegó el evento esperado");
    }

    fn is_connected(event: &Event) -> bool {
        matches!(event, Event::Status(Status::Connected { .. }))
    }

    #[test]
    fn conecta_y_recibe_los_controles() {
        let (device, board, events) = connect();
        wait_for(&events, is_connected);
        assert!(matches!(device.status(), Status::Connected { .. }));
        wait_for(&events, |event| {
            matches!(event, Event::Input(Input::Wheel { position: 500, .. }))
        });
        let press = Input::Button {
            index: 2,
            pressed: true,
        };
        board.send(press);
        wait_for(&events, |event| *event == Event::Input(press));
    }

    #[test]
    fn enciende_los_leds() {
        let (device, board, events) = connect();
        wait_for(&events, is_connected);
        device.send(HostMessage::SetLed { index: 1, on: true });
        let limit = Instant::now() + Duration::from_secs(2);
        while !board.leds()[1] {
            assert!(Instant::now() < limit, "el LED no se encendió");
            thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(board.leds(), [false, true, false, false]);
    }

    #[test]
    fn se_reconecta_al_volver_a_enchufar() {
        let (_device, board, events) = connect();
        wait_for(&events, is_connected);
        board.set_unplugged(true);
        wait_for(&events, |event| *event == Event::Status(Status::Searching));
        board.set_unplugged(false);
        wait_for(&events, is_connected);
    }
}
