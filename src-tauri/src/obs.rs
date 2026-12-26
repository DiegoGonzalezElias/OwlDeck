//! Cliente de obs-websocket v5 (incluido en OBS desde la versión 28).
//! <https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md>

use std::{
    collections::BTreeSet,
    io::ErrorKind,
    net::{TcpStream, ToSocketAddrs},
    sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel},
    thread,
    time::Duration,
};

use base64::{Engine, prelude::BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tungstenite::{Error, Message, WebSocket, protocol::CloseFrame};

const TIMEOUT: Duration = Duration::from_secs(3);
const RETRY: Duration = Duration::from_secs(3);
/// Cuánto puede tardar en salir una orden mientras se espera a OBS.
const POLL: Duration = Duration::from_millis(20);
/// General, escenas, fuentes y salidas.
const EVENTS: u32 = 1 | 1 << 2 | 1 << 3 | 1 << 6;
const AUTHENTICATION_FAILED: u16 = 4009;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub enabled: bool,
    pub host: String,
    pub port: u16,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: false,
            host: "localhost".into(),
            port: 4455,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "command", rename_all = "camelCase")]
pub enum Command {
    Scene { name: String },
    ToggleRecord,
    ToggleStream,
    ToggleMute { input: String },
}

impl Command {
    fn request(&self) -> (&'static str, Value) {
        match self {
            Self::Scene { name } => ("SetCurrentProgramScene", json!({ "sceneName": name })),
            Self::ToggleRecord => ("ToggleRecord", json!({})),
            Self::ToggleStream => ("ToggleStream", json!({})),
            Self::ToggleMute { input } => ("ToggleInputMute", json!({ "inputName": input })),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Connection {
    #[default]
    Off,
    Connecting,
    Connected,
    WrongPassword,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub connection: Connection,
    pub scene: String,
    pub scenes: Vec<String>,
    pub inputs: Vec<String>,
    pub muted: BTreeSet<String>,
    pub recording: bool,
    pub streaming: bool,
}

pub enum Event {
    State(State),
    Error(String),
}

enum Order {
    Configure(Settings, String),
    Run(Command),
}

#[derive(Clone)]
pub struct Obs(Sender<Order>);

impl Obs {
    pub fn start(on_event: impl Fn(Event) + Send + 'static) -> Self {
        let (orders, received) = channel();
        let client = Client {
            orders: received,
            on_event: Box::new(on_event),
            settings: Settings::default(),
            password: String::new(),
            state: State::default(),
        };
        thread::Builder::new()
            .name("obs".into())
            .spawn(move || client.run())
            .expect("no se pudo crear el hilo de OBS");
        Self(orders)
    }

    pub fn configure(&self, settings: Settings, password: String) {
        let _ = self.0.send(Order::Configure(settings, password));
    }

    pub fn run(&self, command: Command) {
        let _ = self.0.send(Order::Run(command));
    }
}

/// Por qué ha terminado una conexión.
enum End {
    Reconfigured,
    WrongPassword,
    Lost,
    /// La app se cierra.
    Quit,
}

struct Client {
    orders: Receiver<Order>,
    on_event: Box<dyn Fn(Event) + Send>,
    settings: Settings,
    password: String,
    state: State,
}

type Socket = WebSocket<TcpStream>;

impl Client {
    fn run(mut self) {
        loop {
            let end = if self.settings.enabled {
                self.set_state(|state| {
                    if state.connection != Connection::Connecting {
                        *state = State {
                            connection: Connection::Connecting,
                            ..Default::default()
                        };
                    }
                });
                self.connect()
            } else {
                self.set_state(|state| *state = State::default());
                self.wait(None)
            };
            let end = match end {
                End::WrongPassword => {
                    // Insistir con la misma contraseña no sirve de nada
                    self.set_state(|state| {
                        *state = State {
                            connection: Connection::WrongPassword,
                            ..Default::default()
                        }
                    });
                    self.wait(None)
                }
                End::Lost => {
                    self.set_state(|state| {
                        *state = State {
                            connection: Connection::Connecting,
                            ..Default::default()
                        }
                    });
                    self.wait(Some(RETRY))
                }
                end => end,
            };
            if matches!(end, End::Quit) {
                return;
            }
        }
    }

    fn set_state(&mut self, change: impl FnOnce(&mut State)) {
        let before = self.state.clone();
        change(&mut self.state);
        if self.state != before {
            (self.on_event)(Event::State(self.state.clone()));
        }
    }

    /// Espera sin conexión: hasta que cambie la configuración o pase el tiempo.
    fn wait(&mut self, limit: Option<Duration>) -> End {
        loop {
            let order = match limit {
                Some(limit) => self.orders.recv_timeout(limit),
                None => self
                    .orders
                    .recv()
                    .map_err(|_| RecvTimeoutError::Disconnected),
            };
            match order {
                Ok(Order::Configure(settings, password)) => {
                    (self.settings, self.password) = (settings, password);
                    return End::Reconfigured;
                }
                Ok(Order::Run(_)) => {
                    (self.on_event)(Event::Error(tr!(
                        "OBS no está conectado",
                        "OBS is not connected"
                    )));
                }
                Err(RecvTimeoutError::Timeout) => return End::Lost,
                Err(RecvTimeoutError::Disconnected) => return End::Quit,
            }
        }
    }

    fn connect(&mut self) -> End {
        let Some(mut socket) = open(&self.settings) else {
            return End::Lost;
        };
        loop {
            loop {
                match self.orders.try_recv() {
                    Ok(Order::Configure(settings, password)) => {
                        (self.settings, self.password) = (settings, password);
                        return End::Reconfigured;
                    }
                    Ok(Order::Run(command)) => {
                        let (kind, data) = command.request();
                        if request(&mut socket, kind, "orden", data).is_err() {
                            return End::Lost;
                        }
                    }
                    Err(std::sync::mpsc::TryRecvError::Empty) => break,
                    Err(_) => return End::Quit,
                }
            }
            match socket.read() {
                Ok(Message::Text(text)) => {
                    let Ok(message) = serde_json::from_str::<Value>(&text) else {
                        return End::Lost;
                    };
                    if self.handle(&mut socket, &message).is_err() {
                        return End::Lost;
                    }
                }
                Ok(Message::Close(Some(CloseFrame { code, .. })))
                    if u16::from(code) == AUTHENTICATION_FAILED =>
                {
                    return End::WrongPassword;
                }
                Ok(_) => {}
                Err(Error::Io(error))
                    if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                Err(_) => return End::Lost,
            }
        }
    }

    fn handle(&mut self, socket: &mut Socket, message: &Value) -> Result<(), Error> {
        let data = &message["d"];
        match message["op"].as_u64() {
            Some(0) => {
                let mut identify = json!({ "rpcVersion": 1, "eventSubscriptions": EVENTS });
                if let (Some(challenge), Some(salt)) = (
                    data["authentication"]["challenge"].as_str(),
                    data["authentication"]["salt"].as_str(),
                ) {
                    identify["authentication"] =
                        authentication(&self.password, salt, challenge).into();
                }
                send(socket, 1, identify)
            }
            Some(2) => {
                self.set_state(|state| state.connection = Connection::Connected);
                for kind in [
                    "GetSceneList",
                    "GetInputList",
                    "GetRecordStatus",
                    "GetStreamStatus",
                ] {
                    request(socket, kind, "estado", json!({}))?;
                }
                Ok(())
            }
            Some(5) => self.event(socket, &data["eventType"], &data["eventData"]),
            Some(7) => self.response(socket, data),
            _ => Ok(()),
        }
    }

    fn event(&mut self, socket: &mut Socket, kind: &Value, data: &Value) -> Result<(), Error> {
        match kind.as_str().unwrap_or_default() {
            "CurrentProgramSceneChanged" => {
                let scene = text(&data["sceneName"]);
                self.set_state(|state| state.scene = scene);
            }
            "RecordStateChanged" => {
                let active = data["outputActive"] == true;
                self.set_state(|state| state.recording = active);
            }
            "StreamStateChanged" => {
                let active = data["outputActive"] == true;
                self.set_state(|state| state.streaming = active);
            }
            "InputMuteStateChanged" => {
                self.set_muted(text(&data["inputName"]), data["inputMuted"] == true);
            }
            "SceneListChanged" | "SceneNameChanged" => {
                request(socket, "GetSceneList", "estado", json!({}))?;
            }
            "InputCreated" | "InputRemoved" | "InputNameChanged" => {
                request(socket, "GetInputList", "estado", json!({}))?;
            }
            _ => {}
        }
        Ok(())
    }

    fn response(&mut self, socket: &mut Socket, data: &Value) -> Result<(), Error> {
        let id = data["requestId"].as_str().unwrap_or_default();
        if data["requestStatus"]["result"] != true {
            if id == "orden" {
                let reason = text(&data["requestStatus"]["comment"]);
                (self.on_event)(Event::Error(tr!(
                    "OBS rechazó la orden: {reason}",
                    "OBS rejected the command: {reason}"
                )));
            }
            return Ok(());
        }
        let answer = &data["responseData"];
        match data["requestType"].as_str().unwrap_or_default() {
            "GetSceneList" => {
                // OBS los da de abajo arriba
                let mut scenes = names(&answer["scenes"], "sceneName");
                scenes.reverse();
                let scene = text(&answer["currentProgramSceneName"]);
                self.set_state(|state| (state.scenes, state.scene) = (scenes, scene));
            }
            "GetInputList" => {
                let inputs = names(&answer["inputs"], "inputName");
                self.set_state(|state| {
                    // Se añaden cuando OBS confirma que tienen sonido
                    state.inputs.retain(|input| inputs.contains(input));
                    state.muted.retain(|input| inputs.contains(input));
                });
                for input in inputs {
                    request(
                        socket,
                        "GetInputMute",
                        &input,
                        json!({ "inputName": input }),
                    )?;
                }
            }
            "GetInputMute" => self.set_muted(id.into(), answer["inputMuted"] == true),
            "GetRecordStatus" => {
                let active = answer["outputActive"] == true;
                self.set_state(|state| state.recording = active);
            }
            "GetStreamStatus" => {
                let active = answer["outputActive"] == true;
                self.set_state(|state| state.streaming = active);
            }
            _ => {}
        }
        Ok(())
    }

    fn set_muted(&mut self, input: String, muted: bool) {
        self.set_state(|state| {
            if !state.inputs.contains(&input) {
                state.inputs.push(input.clone());
                state.inputs.sort();
            }
            if muted {
                state.muted.insert(input);
            } else {
                state.muted.remove(&input);
            }
        });
    }
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().into()
}

fn names(list: &Value, key: &str) -> Vec<String> {
    let list = list.as_array().map(Vec::as_slice).unwrap_or_default();
    list.iter().map(|item| text(&item[key])).collect()
}

fn open(settings: &Settings) -> Option<Socket> {
    // `localhost` puede dar primero IPv6, donde OBS no siempre escucha
    let addresses = (settings.host.as_str(), settings.port)
        .to_socket_addrs()
        .ok()?;
    let stream = addresses
        .into_iter()
        .find_map(|address| TcpStream::connect_timeout(&address, TIMEOUT).ok())?;
    stream.set_read_timeout(Some(TIMEOUT)).ok()?;
    stream.set_write_timeout(Some(TIMEOUT)).ok()?;
    let _ = stream.set_nodelay(true);
    let url = format!("ws://{}:{}", settings.host, settings.port);
    let (socket, _) = tungstenite::client(url, stream).ok()?;
    socket.get_ref().set_read_timeout(Some(POLL)).ok()?;
    Some(socket)
}

fn send(socket: &mut Socket, op: u8, data: Value) -> Result<(), Error> {
    socket.send(Message::text(json!({ "op": op, "d": data }).to_string()))
}

fn request(socket: &mut Socket, kind: &str, id: &str, data: Value) -> Result<(), Error> {
    let request = json!({ "requestType": kind, "requestId": id, "requestData": data });
    send(socket, 6, request)
}

fn authentication(password: &str, salt: &str, challenge: &str) -> String {
    let hash = |text: String| BASE64_STANDARD.encode(Sha256::digest(text));
    hash(hash(format!("{password}{salt}")) + challenge)
}

#[cfg(test)]
mod tests {
    use std::{net::TcpListener, time::Instant};

    use super::*;

    const PASSWORD: &str = "clave de prueba";

    /// OBS de mentira: comprueba la contraseña y mantiene escena, grabación y silencio.
    fn fake_obs(listener: TcpListener) {
        for stream in listener.incoming().flatten() {
            let Ok(mut socket) = tungstenite::accept(stream) else {
                continue;
            };
            let hello = json!({ "authentication": { "challenge": "reto", "salt": "sal" } });
            send(&mut socket, 0, hello).unwrap();
            let mut recording = false;
            while let Ok(Message::Text(message)) = socket.read() {
                let message: Value = serde_json::from_str(&message).unwrap();
                let data = &message["d"];
                if message["op"] == 1 {
                    if data["authentication"] != authentication(PASSWORD, "sal", "reto") {
                        let _ = socket.close(Some(CloseFrame {
                            code: AUTHENTICATION_FAILED.into(),
                            reason: "".into(),
                        }));
                        continue;
                    }
                    send(&mut socket, 2, json!({})).unwrap();
                    continue;
                }
                let kind = data["requestType"].as_str().unwrap();
                let name = &data["requestData"]["inputName"];
                let (ok, answer) = match kind {
                    "GetSceneList" => (
                        true,
                        json!({ "currentProgramSceneName": "Juego", "scenes": [{ "sceneName": "Pausa" }, { "sceneName": "Juego" }] }),
                    ),
                    "GetInputList" => (
                        true,
                        json!({ "inputs": [{ "inputName": "Micro" }, { "inputName": "Imagen" }] }),
                    ),
                    "GetInputMute" => (name == "Micro", json!({ "inputMuted": true })),
                    "SetCurrentProgramScene" => {
                        (data["requestData"]["sceneName"] == "Pausa", json!({}))
                    }
                    _ => (true, json!({ "outputActive": false })),
                };
                let status = json!({ "result": ok, "comment": "no existe" });
                send(
                    &mut socket,
                    7,
                    json!({ "requestType": kind, "requestId": data["requestId"], "requestStatus": status, "responseData": answer }),
                )
                .unwrap();
                let event = match kind {
                    "SetCurrentProgramScene" if ok => {
                        json!({ "eventType": "CurrentProgramSceneChanged", "eventData": data["requestData"] })
                    }
                    "ToggleRecord" => {
                        recording = !recording;
                        json!({ "eventType": "RecordStateChanged", "eventData": { "outputActive": recording } })
                    }
                    "ToggleInputMute" => {
                        json!({ "eventType": "InputMuteStateChanged", "eventData": { "inputName": name, "inputMuted": false } })
                    }
                    _ => continue,
                };
                send(&mut socket, 5, event).unwrap();
            }
        }
    }

    fn connect(password: &str) -> (Obs, Receiver<Event>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        thread::spawn(move || fake_obs(listener));
        let (events, received) = channel();
        let obs = Obs::start(move |event| {
            let _ = events.send(event);
        });
        let settings = Settings {
            enabled: true,
            host: "127.0.0.1".into(),
            port,
        };
        obs.configure(settings, password.into());
        (obs, received)
    }

    fn wait_state(events: &Receiver<Event>, wanted: impl Fn(&State) -> bool) -> State {
        let limit = Instant::now() + Duration::from_secs(5);
        while let Ok(event) = events.recv_timeout(limit.saturating_duration_since(Instant::now())) {
            match event {
                Event::State(state) if wanted(&state) => return state,
                _ => {}
            }
        }
        panic!("OBS no llegó al estado esperado");
    }

    #[test]
    fn autenticacion_del_ejemplo_oficial() {
        // Salt y challenge del ejemplo de la documentación de obs-websocket
        let result = authentication(
            "supersecretpassword",
            "lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=",
            "+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=",
        );
        assert_eq!(result, "1Ct943GAT+6YQUUX47Ia/ncufilbe6+oD6lY+5kaCu4=");
    }

    #[test]
    fn lee_el_estado_y_lo_mantiene_al_dia() {
        let (obs, events) = connect(PASSWORD);
        let state = wait_state(&events, |state| state.muted.contains("Micro"));
        assert_eq!(state.scenes, ["Juego", "Pausa"]);
        assert_eq!((state.scene.as_str(), state.recording), ("Juego", false));
        assert_eq!(state.inputs, ["Micro"]); // «Imagen» no tiene sonido
        obs.run(Command::Scene {
            name: "Pausa".into(),
        });
        wait_state(&events, |state| state.scene == "Pausa");
        obs.run(Command::ToggleRecord);
        wait_state(&events, |state| state.recording);
        obs.run(Command::ToggleMute {
            input: "Micro".into(),
        });
        wait_state(&events, |state| state.muted.is_empty());
    }

    #[test]
    fn avisa_si_obs_rechaza_una_orden() {
        let (obs, events) = connect(PASSWORD);
        wait_state(&events, |state| !state.scene.is_empty());
        obs.run(Command::Scene {
            name: "Otra".into(),
        });
        let error = events.iter().find_map(|event| match event {
            Event::Error(error) => Some(error),
            Event::State(_) => None,
        });
        assert!(error.unwrap().contains("no existe"));
    }

    #[test]
    fn contrasena_incorrecta() {
        let (_obs, events) = connect("otra");
        wait_state(&events, |state| {
            state.connection == Connection::WrongPassword
        });
    }
}
