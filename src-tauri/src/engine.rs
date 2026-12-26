//! Motor: convierte lo que hace el usuario con los controles en acciones.
//!
//! `Core` es lógica pura (recibe la hora y devuelve efectos), para poder probarla sin hilos.

use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};

use serde::Serialize;

use crate::{
    actions::Action,
    config::{Config, Control, Led, Page, Profile, Wheel},
    obs,
    protocol::{Input, WHEEL_MAX},
};

pub const LONG_PRESS: Duration = Duration::from_millis(500);
pub const DOUBLE_PRESS: Duration = Duration::from_millis(300);
/// Recorrido de la rueda que cuenta como un paso.
const WHEEL_STEP: i32 = 50;
/// Lo que hay que girarla tras conectar para que empiece a mandar en el volumen. La placa repite su
/// posición al conectar, y el ruido la mueve un poco: sin esto, el volumen saltaría solo.
const WHEEL_START: i32 = 25;
/// Lo que cambia el volumen con cada paso del pellizco.
const PINCH_VOLUME: i32 = 4;
const MAX_REPEAT: usize = 20;

#[derive(Debug, Clone, PartialEq)]
pub enum Effect {
    Run(Vec<Action>),
    SetLed {
        index: u8,
        on: bool,
    },
    SetVolume(f32),
    /// Ha cambiado el perfil o la página.
    Moved,
    /// Un botón ha pasado a su otro estado.
    Alternated,
    Warn(String),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Destination {
    Page(String),
    Back,
    Profile(String),
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Position {
    pub profile: String,
    pub page: String,
}

/// Estado real de lo que controla el deck.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct External {
    /// `None` si no hay micrófono.
    pub microphone_muted: Option<bool>,
    pub obs: obs::State,
}

enum Phase {
    /// Pulsado; `long_at` si tiene acción larga pendiente.
    Down { long_at: Option<Instant> },
    /// Soltado, a la espera de una segunda pulsación.
    Waiting { until: Instant },
    /// Ya ha ejecutado su acción; falta soltarlo.
    Done,
}

/// Una pulsación en curso. Guarda el control: la página puede cambiar antes de soltarlo.
struct Pressing {
    /// Página y botón.
    key: (String, String),
    control: Control,
    phase: Phase,
}

pub struct Core {
    config: Config,
    position: Position,
    /// Páginas por las que se ha pasado, para volver.
    history: Vec<String>,
    /// Perfil elegido a mano, al que se vuelve al salir de una aplicación con perfil propio.
    manual_profile: String,
    external: External,
    /// Esperando un gesto: se avisa con todos los LEDs.
    armed: bool,
    pressing: HashMap<String, Pressing>,
    /// Botones en su segundo estado: página y botón.
    alternated: HashSet<(String, String)>,
    buttons: Vec<bool>,
    /// Lo último enviado a la placa; `None` si no se sabe.
    leds: Vec<Option<bool>>,
    wheels: HashMap<u8, i32>,
    /// Ruedas que ya se han girado desde que se conectó la placa.
    turned: HashSet<u8>,
}

impl Core {
    pub fn new(config: Config, profile: Option<&str>) -> Self {
        let mut core = Self {
            position: Position {
                profile: String::new(),
                page: String::new(),
            },
            config,
            history: vec![],
            manual_profile: String::new(),
            external: External::default(),
            armed: false,
            pressing: HashMap::new(),
            alternated: HashSet::new(),
            buttons: vec![],
            leds: vec![],
            wheels: HashMap::new(),
            turned: HashSet::new(),
        };
        core.position.profile = profile.unwrap_or_default().into();
        core.fix_position();
        core.manual_profile = core.position.profile.clone();
        core
    }

    pub fn position(&self) -> &Position {
        &self.position
    }

    /// La placa acaba de conectarse: su estado anterior no vale.
    pub fn connected(&mut self, buttons: u8, leds: u8) -> Vec<Effect> {
        self.pressing.clear();
        self.wheels.clear();
        self.turned.clear();
        self.buttons = vec![false; buttons.into()];
        self.leds = vec![None; leds.into()];
        self.refresh_leds()
    }

    pub fn set_config(&mut self, config: Config) -> Vec<Effect> {
        self.config = config;
        let pages: Vec<_> = self.config.profiles.iter().flat_map(|p| &p.pages).collect();
        self.alternated.retain(|(page, control)| {
            pages.iter().any(|p| {
                p.id == *page
                    && p.controls
                        .get(control)
                        .is_some_and(|control| control.alternate.is_some())
            })
        });
        let before = self.position.clone();
        self.fix_position();
        let mut effects = self.refresh_leds();
        if self.position != before {
            effects.push(Effect::Moved);
        }
        effects
    }

    pub fn external(&self) -> &External {
        &self.external
    }

    /// Estado de los LEDs; vacío sin placa.
    pub fn leds(&self) -> Vec<bool> {
        self.leds.iter().map(|led| *led == Some(true)).collect()
    }

    /// Botones de la página actual que están en su segundo estado.
    pub fn alternated(&self) -> Vec<String> {
        let current = self.alternated.iter();
        let mut keys: Vec<_> = current
            .filter(|(page, _)| *page == self.position.page)
            .map(|(_, control)| control.clone())
            .collect();
        keys.sort();
        keys
    }

    /// Último perfil elegido a mano: el que se recuerda al cerrar.
    pub fn manual_profile(&self) -> &str {
        &self.manual_profile
    }

    pub fn set_external(&mut self, change: impl FnOnce(&mut External)) -> Vec<Effect> {
        change(&mut self.external);
        self.refresh_leds()
    }

    pub fn navigate(&mut self, destination: Destination) -> Vec<Effect> {
        match destination {
            Destination::Page(id) => {
                if !self.profile().pages.iter().any(|page| page.id == id) {
                    return vec![Effect::Warn(tr!(
                        "Esa página ya no existe",
                        "That page no longer exists"
                    ))];
                }
                if id != self.position.page {
                    self.history.push(self.position.page.clone());
                }
                self.show(&self.position.profile.clone(), &id)
            }
            Destination::Back => {
                // Sin historial, a la primera página
                let page = self.history.pop().unwrap_or_default();
                self.show(&self.position.profile.clone(), &page)
            }
            Destination::Profile(id) => {
                if !self.config.profiles.iter().any(|profile| profile.id == id) {
                    return vec![Effect::Warn(tr!(
                        "Ese perfil ya no existe",
                        "That profile no longer exists"
                    ))];
                }
                self.go_to(&id, "")
            }
        }
    }

    /// Elección a mano, desde la ventana o con una acción.
    pub fn go_to(&mut self, profile: &str, page: &str) -> Vec<Effect> {
        self.history.clear();
        let effects = self.show(profile, page);
        self.manual_profile = self.position.profile.clone();
        effects
    }

    /// Ha cambiado la aplicación en primer plano.
    pub fn app_changed(&mut self, app: &str) -> Vec<Effect> {
        let wanted = self
            .config
            .profiles
            .iter()
            .find(|profile| {
                profile
                    .apps
                    .iter()
                    .any(|name| name.eq_ignore_ascii_case(app))
            })
            .map_or(&self.manual_profile, |profile| &profile.id)
            .clone();
        if wanted == self.position.profile {
            return vec![];
        }
        self.history.clear();
        self.show(&wanted, "")
    }

    fn show(&mut self, profile: &str, page: &str) -> Vec<Effect> {
        let next = Position {
            profile: profile.into(),
            page: page.into(),
        };
        let before = std::mem::replace(&mut self.position, next);
        self.fix_position();
        if self.position == before {
            return vec![];
        }
        let mut effects = self.refresh_leds();
        effects.push(Effect::Moved);
        effects
    }

    pub fn input(&mut self, input: Input, now: Instant) -> Vec<Effect> {
        match input {
            Input::Button { index, pressed } => {
                if let Some(state) = self.buttons.get_mut(usize::from(index)) {
                    *state = pressed;
                }
                let id = format!("button:{index}");
                let mut effects = if pressed {
                    self.press(&id, now)
                } else {
                    self.release(&id, now)
                };
                effects.extend(self.refresh_leds());
                effects
            }
            Input::Wheel { index, position } => self.turn(index, position.into()),
        }
    }

    /// Si hay algún gesto que se hace con este botón pulsado.
    fn combines(&self, button: &str) -> bool {
        let Some(index) = button.strip_prefix("button:") else {
            return false;
        };
        self.profile()
            .gestures
            .iter()
            .any(|(id, control)| !control.press.is_empty() && id.ends_with(&format!("+{index}")))
    }

    pub fn gesture(&mut self, id: &str) -> Vec<Effect> {
        for index in 0..self.buttons.len() {
            if !self.buttons[index] {
                continue;
            }
            let combined = self.profile().gestures.get(&format!("{id}+{index}"));
            if let Some(control) = combined.filter(|control| !control.press.is_empty()) {
                let effect = Effect::Run(control.press.clone());
                // El botón ya ha servido: al soltarlo no hace lo suyo
                if let Some(pressing) = self.pressing.get_mut(&format!("button:{index}")) {
                    pressing.phase = Phase::Done;
                }
                return vec![effect];
            }
        }
        match self.profile().gestures.get(id) {
            Some(control) if !control.press.is_empty() => {
                vec![Effect::Run(control.press.clone())]
            }
            _ => vec![],
        }
    }

    /// Mano que sube (positivo) o baja mientras pellizca.
    pub fn pinch(&mut self, steps: i32) -> Vec<Effect> {
        let wheel = self
            .profile()
            .gestures
            .get("pinch")
            .map(|c| c.wheel.clone());
        match wheel.unwrap_or_default() {
            Wheel::None => vec![],
            Wheel::Volume => vec![Effect::Run(vec![Action::Volume {
                change: steps.saturating_mul(PINCH_VOLUME),
            }])],
            Wheel::Steps { up, down } => repeat(steps, up, down),
        }
    }

    pub fn set_armed(&mut self, armed: bool) -> Vec<Effect> {
        self.armed = armed;
        self.refresh_leds()
    }

    /// Cuándo hay que llamar a `tick`, si hay algo pendiente.
    pub fn next_deadline(&self) -> Option<Instant> {
        self.pressing
            .values()
            .filter_map(|pressing| match pressing.phase {
                Phase::Down { long_at } => long_at,
                Phase::Waiting { until } => Some(until),
                Phase::Done => None,
            })
            .min()
    }

    pub fn tick(&mut self, now: Instant) -> Vec<Effect> {
        let mut effects = vec![];
        let mut simple = vec![];
        self.pressing.retain(|_, pressing| match pressing.phase {
            Phase::Down { long_at: Some(at) } if now >= at => {
                effects.push(Effect::Run(pressing.control.long.clone()));
                pressing.phase = Phase::Done;
                true
            }
            Phase::Waiting { until } if now >= until => {
                simple.push((pressing.key.clone(), pressing.control.clone()));
                false
            }
            _ => true,
        });
        effects.retain(|effect| *effect != Effect::Run(vec![]));
        for (key, control) in simple {
            effects.extend(self.run_press(key, control));
        }
        effects
    }

    /// Pulsación simple: ejecuta sus acciones y, si tiene dos estados, pasa al otro.
    fn run_press(&mut self, key: (String, String), control: Control) -> Vec<Effect> {
        let mut effects = vec![];
        if !control.press.is_empty() {
            effects.push(Effect::Run(control.press));
        }
        if control.alternate.is_some() {
            if !self.alternated.remove(&key) {
                self.alternated.insert(key);
            }
            effects.push(Effect::Alternated);
            effects.extend(self.refresh_leds());
        }
        effects
    }

    fn press(&mut self, id: &str, now: Instant) -> Vec<Effect> {
        if let Some(pressing) = self.pressing.get_mut(id)
            && matches!(pressing.phase, Phase::Waiting { until } if now < until)
        {
            pressing.phase = Phase::Done;
            return vec![Effect::Run(pressing.control.double.clone())];
        }
        let mut effects = self.tick(now); // una espera ya vencida cuenta como pulsación simple
        let key = (self.position.page.clone(), id.to_string());
        let mut control = self.page().controls.get(id).cloned().unwrap_or_default();
        if let Some(alternate) = &control.alternate
            && self.alternated.contains(&key)
        {
            control.press = alternate.press.clone();
        }
        // Si combina con gestos, mantenerlo pulsado no debe hacer nada más
        let combines = self.combines(id);
        // Sin doble ni larga no hay nada que esperar: se ejecuta al pulsar
        let phase = if !combines && control.double.is_empty() && control.long.is_empty() {
            effects.extend(self.run_press(key.clone(), control.clone()));
            Phase::Done
        } else {
            Phase::Down {
                long_at: (!combines && !control.long.is_empty()).then(|| now + LONG_PRESS),
            }
        };
        let pressing = Pressing {
            key,
            control,
            phase,
        };
        self.pressing.insert(id.into(), pressing);
        effects
    }

    fn release(&mut self, id: &str, now: Instant) -> Vec<Effect> {
        let mut effects = self.tick(now);
        let Some(pressing) = self.pressing.get_mut(id) else {
            return effects;
        };
        match pressing.phase {
            Phase::Down { .. } if !pressing.control.double.is_empty() => {
                pressing.phase = Phase::Waiting {
                    until: now + DOUBLE_PRESS,
                };
                effects
            }
            Phase::Down { .. } => {
                if let Some(Pressing { key, control, .. }) = self.pressing.remove(id) {
                    effects.extend(self.run_press(key, control));
                }
                effects
            }
            Phase::Waiting { .. } => effects,
            Phase::Done => {
                self.pressing.remove(id);
                effects
            }
        }
    }

    fn turn(&mut self, index: u8, position: i32) -> Vec<Effect> {
        // La primera lectura solo dice dónde está: no debe cambiar el volumen al conectar
        let Some(last) = self.wheels.get(&index).copied() else {
            self.wheels.insert(index, position);
            return vec![];
        };
        if (position - last).abs() >= WHEEL_START {
            self.turned.insert(index);
        }
        let wheel = self
            .page()
            .controls
            .get(&format!("wheel:{index}"))
            .map(|control| control.wheel.clone())
            .unwrap_or_default();
        let Wheel::Steps { up, down } = wheel else {
            if !self.turned.contains(&index) {
                return vec![];
            }
            self.wheels.insert(index, position);
            return match wheel {
                Wheel::Volume => vec![Effect::SetVolume(position as f32 / f32::from(WHEEL_MAX))],
                _ => vec![],
            };
        };
        let steps = (position - last) / WHEEL_STEP;
        self.wheels.insert(index, last + steps * WHEEL_STEP);
        repeat(steps, up, down)
    }

    fn refresh_leds(&mut self) -> Vec<Effect> {
        let mut effects = vec![];
        for index in 0..self.leds.len() {
            let pressed = self.buttons.get(index).copied().unwrap_or(false);
            let key = (self.position.page.clone(), format!("button:{index}"));
            let led = self
                .page()
                .controls
                .get(&key.1)
                .map(|control| control.led.clone())
                .unwrap_or_default();
            let on = match led {
                Led::Pressed => pressed,
                Led::On => true,
                Led::Off => false,
                Led::Alternate => self.alternated.contains(&key),
                Led::MicrophoneMuted => self.external.microphone_muted == Some(true),
                Led::ObsScene { name } => !name.is_empty() && self.external.obs.scene == name,
                Led::ObsRecording => self.external.obs.recording,
                Led::ObsStreaming => self.external.obs.streaming,
                Led::ObsMuted { input } => self.external.obs.muted.contains(&input),
            };
            let on = on || self.armed;
            if self.leds[index].replace(on) != Some(on) {
                effects.push(Effect::SetLed {
                    index: index as u8,
                    on,
                });
            }
        }
        effects
    }

    fn profile(&self) -> &Profile {
        self.config
            .profiles
            .iter()
            .find(|profile| profile.id == self.position.profile)
            .unwrap_or(&self.config.profiles[0])
    }

    fn page(&self) -> &Page {
        let profile = self.profile();
        profile
            .pages
            .iter()
            .find(|page| page.id == self.position.page)
            .unwrap_or(&profile.pages[0])
    }

    /// Si el perfil o la página ya no existen, pasa al primero.
    fn fix_position(&mut self) {
        self.position = Position {
            profile: self.profile().id.clone(),
            page: self.page().id.clone(),
        };
    }
}

/// En un solo efecto, para que los pasos se ejecuten en orden.
fn repeat(steps: i32, up: Vec<Action>, down: Vec<Action>) -> Vec<Effect> {
    let actions = if steps > 0 { up } else { down };
    // Un giro brusco no debe lanzar cientos de acciones
    let count = (steps.unsigned_abs() as usize).min(MAX_REPEAT);
    let repeated: Vec<_> = std::iter::repeat_n(actions, count).flatten().collect();
    if repeated.is_empty() {
        vec![]
    } else {
        vec![Effect::Run(repeated)]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Alternate;

    fn action(name: &str) -> Vec<Action> {
        vec![Action::Text { text: name.into() }]
    }

    fn run(name: &str) -> Vec<Effect> {
        vec![Effect::Run(action(name))]
    }

    /// Motor con un botón cuyo LED no cambia, para ver solo las acciones.
    fn core(control: Control) -> Core {
        let mut config = Config::default();
        config.profiles[0].pages[0].controls = [
            ("button:0".to_string(), control.clone()),
            ("wheel:0".to_string(), control),
        ]
        .into();
        let mut core = Core::new(config, None);
        core.connected(4, 0);
        core
    }

    fn button(pressed: bool) -> Input {
        Input::Button { index: 0, pressed }
    }

    fn wheel(position: u16) -> Input {
        Input::Wheel { index: 0, position }
    }

    fn ms(ms: u64) -> Duration {
        Duration::from_millis(ms)
    }

    fn full() -> Control {
        Control {
            press: action("simple"),
            double: action("doble"),
            long: action("larga"),
            ..Default::default()
        }
    }

    #[test]
    fn sin_doble_ni_larga_responde_al_pulsar() {
        let mut core = core(Control {
            press: action("simple"),
            ..Default::default()
        });
        let t = Instant::now();
        assert_eq!(core.input(button(true), t), run("simple"));
        assert_eq!(core.input(button(false), t + ms(900)), []);
        assert_eq!(core.next_deadline(), None);
    }

    #[test]
    fn pulsacion_simple_espera_por_si_es_doble() {
        let mut core = core(full());
        let t = Instant::now();
        assert_eq!(core.input(button(true), t), []);
        assert_eq!(core.input(button(false), t + ms(100)), []);
        assert_eq!(core.next_deadline(), Some(t + ms(400)));
        assert_eq!(core.tick(t + ms(399)), []);
        assert_eq!(core.tick(t + ms(400)), run("simple"));
        assert_eq!(core.tick(t + ms(900)), []);
    }

    #[test]
    fn pulsacion_doble() {
        let mut core = core(full());
        let t = Instant::now();
        core.input(button(true), t);
        core.input(button(false), t + ms(80));
        assert_eq!(core.input(button(true), t + ms(200)), run("doble"));
        assert_eq!(core.input(button(false), t + ms(900)), []);
        assert_eq!(core.next_deadline(), None);
    }

    #[test]
    fn pulsacion_larga_se_dispara_sin_soltar() {
        let mut core = core(full());
        let t = Instant::now();
        core.input(button(true), t);
        assert_eq!(core.next_deadline(), Some(t + ms(500)));
        assert_eq!(core.tick(t + ms(500)), run("larga"));
        assert_eq!(core.input(button(false), t + ms(800)), []);
        assert_eq!(core.tick(t + ms(2000)), []);
    }

    #[test]
    fn dos_pulsaciones_lentas_son_dos_simples() {
        let mut core = core(full());
        let t = Instant::now();
        core.input(button(true), t);
        core.input(button(false), t + ms(50));
        // El aviso del reloj llega tarde, junto con la segunda pulsación
        assert_eq!(core.input(button(true), t + ms(600)), run("simple"));
        core.input(button(false), t + ms(650));
        assert_eq!(core.tick(t + ms(950)), run("simple"));
    }

    /// Botón con dos estados y el LED que lo indica.
    fn two_states() -> Control {
        Control {
            press: action("uno"),
            led: Led::Alternate,
            alternate: Some(Alternate {
                press: action("dos"),
                ..Default::default()
            }),
            ..Default::default()
        }
    }

    #[test]
    fn alterna_entre_dos_estados() {
        let mut core = core(two_states());
        core.connected(1, 1);
        let t = Instant::now();
        let led = |on| Effect::SetLed { index: 0, on };
        let effects = |name, on| [run(name), vec![Effect::Alternated, led(on)]].concat();
        assert_eq!(core.input(button(true), t), effects("uno", true));
        assert_eq!(core.alternated(), ["button:0"]);
        assert_eq!(core.input(button(false), t), []);
        assert_eq!(core.input(button(true), t), effects("dos", false));
        assert!(core.alternated().is_empty());
    }

    #[test]
    fn solo_alterna_la_pulsacion_simple() {
        let mut core = core(Control {
            double: action("doble"),
            long: action("larga"),
            ..two_states()
        });
        let t = Instant::now();
        // Doble y larga: sigue en el primero
        core.input(button(true), t);
        core.input(button(false), t + ms(50));
        core.input(button(true), t + ms(100));
        core.input(button(false), t + ms(150));
        core.input(button(true), t + ms(1000));
        core.tick(t + ms(1600));
        core.input(button(false), t + ms(1700));
        assert!(core.alternated().is_empty());
        // Simple: alterna al vencer la espera
        core.input(button(true), t + ms(3000));
        core.input(button(false), t + ms(3050));
        assert_eq!(
            core.tick(t + ms(3400)),
            [run("uno"), vec![Effect::Alternated]].concat()
        );
        assert_eq!(core.alternated(), ["button:0"]);
        // Si se le quita el segundo estado, se olvida
        core.set_config(Config::default());
        assert!(core.alternated().is_empty());
    }

    #[test]
    fn la_rueda_no_cambia_el_volumen_al_conectar() {
        let mut core = core(Control {
            wheel: Wheel::Volume,
            ..Default::default()
        });
        let t = Instant::now();
        assert_eq!(core.input(wheel(900), t), []);
        // La placa repite la posición, y hay algo de ruido
        for position in [900, 910, 890, 905] {
            assert_eq!(core.input(wheel(position), t), []);
        }
        assert_eq!(core.input(wheel(250), t), [Effect::SetVolume(0.25)]);
        core.connected(4, 0);
        assert_eq!(core.input(wheel(700), t), []);
    }

    #[test]
    fn la_rueda_por_pasos_acumula_los_giros_lentos() {
        let mut core = core(Control {
            wheel: Wheel::Steps {
                up: action("+"),
                down: action("-"),
            },
            ..Default::default()
        });
        let t = Instant::now();
        core.input(wheel(500), t);
        assert_eq!(core.input(wheel(530), t), []);
        assert_eq!(core.input(wheel(550), t), run("+"));
        assert_eq!(
            core.input(wheel(445), t),
            [Effect::Run([action("-"), action("-")].concat())]
        );
    }

    #[test]
    fn los_leds_solo_se_envian_cuando_cambian() {
        let mut config = Config::default();
        config.profiles[0].pages[0].controls = [(
            "button:1".to_string(),
            Control {
                led: Led::On,
                ..Default::default()
            },
        )]
        .into();
        let mut core = Core::new(config, None);
        let led = |index, on| Effect::SetLed { index, on };
        assert_eq!(core.connected(2, 2), [led(0, false), led(1, true)]);
        let t = Instant::now();
        assert_eq!(core.input(button(true), t), [led(0, true)]);
        assert_eq!(core.input(button(true), t), []);
        assert_eq!(core.input(button(false), t), [led(0, false)]);
    }

    /// Dos perfiles; el primero, con tres páginas; el segundo, para `juego.exe`.
    fn big_config() -> Config {
        let mut config = Config::default();
        for id in ["b", "c"] {
            let mut page = config.profiles[0].pages[0].clone();
            page.id = id.into();
            config.profiles[0].pages.push(page);
        }
        let mut game = Config::default().profiles.remove(0);
        game.id = "juego".into();
        game.pages[0].id = "juego-1".into();
        game.apps = vec!["Juego.exe".into()];
        config.profiles.push(game);
        config.validate().unwrap();
        config
    }

    #[test]
    fn las_carpetas_vuelven_por_donde_se_entro() {
        let mut core = Core::new(big_config(), None);
        let page = |id: &str| Destination::Page(id.into());
        core.navigate(page("b"));
        core.navigate(page("c"));
        assert_eq!(core.navigate(page("c")), []); // repetir no llena el historial
        core.navigate(Destination::Back);
        assert_eq!(core.position().page, "b");
        core.navigate(Destination::Back);
        assert_eq!(core.position().page, "principal");
        assert_eq!(core.navigate(Destination::Back), []);
        assert!(matches!(
            core.navigate(page("juego-1"))[..],
            [Effect::Warn(_)]
        ));
    }

    #[test]
    fn el_perfil_sigue_a_la_aplicacion_y_luego_vuelve() {
        let mut core = Core::new(big_config(), None);
        assert_eq!(core.app_changed("juego.exe"), [Effect::Moved]);
        assert_eq!(core.position().profile, "juego");
        assert_eq!(core.manual_profile(), "general");
        assert_eq!(core.app_changed("otra.exe"), [Effect::Moved]);
        assert_eq!(core.position().profile, "general");
        // Cambiar entre aplicaciones sin perfil no mueve la página
        core.navigate(Destination::Page("b".into()));
        assert_eq!(core.app_changed("tercera.exe"), []);
        assert_eq!(core.position().page, "b");
    }

    #[test]
    fn los_leds_reflejan_el_estado_real() {
        let mut config = Config::default();
        let led = |led| Control {
            led,
            ..Default::default()
        };
        config.profiles[0].pages[0].controls = [
            ("button:0".to_string(), led(Led::MicrophoneMuted)),
            (
                "button:1".to_string(),
                led(Led::ObsScene {
                    name: "Juego".into(),
                }),
            ),
        ]
        .into();
        let mut core = Core::new(config, None);
        core.connected(2, 2);
        core.set_external(|external| external.microphone_muted = Some(true));
        core.set_external(|external| external.obs.scene = "Juego".into());
        assert_eq!(core.leds(), [true, true]);
        let effects = core.set_external(|external| external.obs.scene = "Pausa".into());
        assert_eq!(
            effects,
            [Effect::SetLed {
                index: 1,
                on: false
            }]
        );
    }

    #[test]
    fn gestos_y_pellizco() {
        let mut config = Config::default();
        let control = |press, wheel| Control {
            press,
            wheel,
            ..Default::default()
        };
        config.profiles[0].gestures = [
            ("Victory".to_string(), control(action("v"), Wheel::None)),
            ("pinch".to_string(), control(vec![], Wheel::Volume)),
        ]
        .into();
        let mut core = Core::new(config, None);
        assert_eq!(core.gesture("Victory"), run("v"));
        assert_eq!(core.gesture("Thumb_Up"), []);
        let change = Effect::Run(vec![Action::Volume { change: -8 }]);
        assert_eq!(core.pinch(-2), [change]);
        core.connected(2, 2);
        core.set_armed(true);
        assert_eq!(core.leds(), [true, true]);
        core.set_armed(false);
        assert_eq!(core.leds(), [false, false]);
    }

    #[test]
    fn gesto_con_un_boton_pulsado() {
        let mut core = core(Control {
            press: action("boton"),
            long: action("larga"),
            ..Default::default()
        });
        let gesture = |name: &str| Control {
            press: action(name),
            ..Default::default()
        };
        let mut config = core.config.clone();
        config.profiles[0].gestures = [
            ("Victory".to_string(), gesture("solo")),
            ("Victory+0".to_string(), gesture("juntos")),
        ]
        .into();
        core.set_config(config);
        let t = Instant::now();
        assert_eq!(core.gesture("Victory"), run("solo"));
        // Sin gesto, el botón actúa al soltarlo
        assert_eq!(core.input(button(true), t), []);
        assert_eq!(core.next_deadline(), None);
        assert_eq!(core.input(button(false), t + ms(900)), run("boton"));
        // Con gesto, solo la combinación
        core.input(button(true), t + ms(1000));
        assert_eq!(core.gesture("Victory"), run("juntos"));
        assert_eq!(core.input(button(false), t + ms(1900)), []);
    }

    #[test]
    fn si_se_borra_la_pagina_actual_vuelve_a_la_primera() {
        let mut config = Config::default();
        let mut second = config.profiles[0].pages[0].clone();
        second.id = "segunda".into();
        config.profiles[0].pages.push(second);
        let mut core = Core::new(config, None);
        assert_eq!(core.go_to("general", "segunda"), [Effect::Moved]);
        assert_eq!(core.set_config(Config::default()), [Effect::Moved]);
        assert_eq!(core.position().page, "principal");
    }
}
