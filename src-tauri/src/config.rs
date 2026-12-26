//! Configuración del usuario: perfiles, páginas y lo que hace cada control.
//! Debe coincidir con `src/config.ts`.

use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};

use crate::{actions::Action, obs, plugins::PluginSettings};

pub const VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub version: u32,
    pub profiles: Vec<Profile>,
    #[serde(default)]
    pub settings: Settings,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Al cerrar la ventana, seguir en la bandeja.
    pub close_to_tray: bool,
    /// Ya se ha pasado por el asistente inicial.
    pub setup_done: bool,
    pub obs: obs::Settings,
    pub gestures: GestureSettings,
    /// Dirección de Home Assistant; vacía si no se usa.
    pub home_assistant: String,
    pub plugins: BTreeMap<String, PluginSettings>,
    /// Los reconoce la interfaz, que compara la mano con las muestras.
    pub custom_gestures: Vec<CustomGesture>,
    /// `system`, `es` o `en`.
    pub language: String,
    /// `system`, `dark` o `light`.
    pub theme: String,
    /// Color de realce, como `#38bdf8`; vacío, el del tema.
    pub accent: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomGesture {
    pub id: String,
    pub name: String,
    pub samples: Vec<Vec<f32>>,
}

/// Los usa la interfaz, que es quien procesa la imagen (`src/gestures`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GestureSettings {
    /// Cámara encendida.
    pub enabled: bool,
    /// `webcam` o `board`.
    pub source: String,
    /// Identificador de la webcam; vacío, la predeterminada.
    pub webcam: String,
    /// Confianza mínima, de 0 a 1.
    pub min_score: f32,
    /// Tiempo que hay que mantener un gesto.
    pub hold_ms: u32,
    /// Espera entre un gesto y el siguiente.
    pub cooldown_ms: u32,
    /// `none`, `gesture` o `button`.
    pub activation: String,
    pub activation_gesture: String,
    pub activation_button: u8,
}

impl Default for GestureSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            source: "webcam".into(),
            webcam: String::new(),
            min_score: 0.6,
            hold_ms: 400,
            cooldown_ms: 1000,
            activation: "gesture".into(),
            activation_gesture: "Open_Palm".into(),
            activation_button: 0,
        }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            setup_done: false,
            obs: obs::Settings::default(),
            gestures: GestureSettings::default(),
            home_assistant: String::new(),
            plugins: BTreeMap::new(),
            custom_gestures: vec![],
            language: "system".into(),
            theme: "dark".into(),
            accent: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub pages: Vec<Page>,
    /// Se activa solo cuando una de estas aplicaciones está en primer plano.
    #[serde(default)]
    pub apps: Vec<String>,
    /// Lo que hace cada gesto (`Victory`, `swipeLeft`, `pinch`…), en cualquier página.
    /// `Victory+0` es el gesto con el botón 0 pulsado.
    #[serde(default)]
    pub gestures: BTreeMap<String, Control>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: String,
    pub name: String,
    /// Clave: `button:0`, `wheel:0`…
    #[serde(default)]
    pub controls: BTreeMap<String, Control>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Control {
    pub label: String,
    pub icon: String,
    pub press: Vec<Action>,
    pub double: Vec<Action>,
    pub long: Vec<Action>,
    pub led: Led,
    pub wheel: Wheel,
    /// Segundo estado de un botón: cada pulsación simple pasa de uno a otro.
    pub alternate: Option<Alternate>,
}

/// Lo que cambia en el segundo estado. El nombre y el icono, si están vacíos, son los del primero.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Alternate {
    pub label: String,
    pub icon: String,
    pub press: Vec<Action>,
}

/// Qué indica el LED de un botón.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Led {
    /// Se enciende mientras se pulsa.
    #[default]
    Pressed,
    On,
    Off,
    /// Encendido en el segundo estado.
    Alternate,
    /// Encendido con el micrófono silenciado.
    MicrophoneMuted,
    ObsScene {
        name: String,
    },
    ObsRecording,
    ObsStreaming,
    ObsMuted {
        input: String,
    },
}

/// Qué hace la rueda.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Wheel {
    #[default]
    None,
    /// La posición es el volumen del sistema.
    Volume,
    /// Ejecuta acciones a cada paso, según el sentido.
    Steps { up: Vec<Action>, down: Vec<Action> },
}

impl Default for Config {
    fn default() -> Self {
        let media = |label: &str, icon: &str, key: &str| Control {
            label: label.into(),
            icon: icon.into(),
            press: vec![Action::Media { key: key.into() }],
            ..Default::default()
        };
        let controls = BTreeMap::from([
            (
                "button:0".into(),
                media(&tr!("Anterior", "Previous"), "⏮️", "previous"),
            ),
            (
                "button:1".into(),
                media(&tr!("Play / pausa", "Play / pause"), "⏯️", "playPause"),
            ),
            (
                "button:2".into(),
                media(&tr!("Siguiente", "Next"), "⏭️", "next"),
            ),
            (
                "button:3".into(),
                media(&tr!("Silencio", "Mute"), "🔇", "mute"),
            ),
            (
                "wheel:0".into(),
                Control {
                    label: tr!("Volumen", "Volume"),
                    icon: "🔊".into(),
                    wheel: Wheel::Volume,
                    ..Default::default()
                },
            ),
        ]);
        Self {
            version: VERSION,
            profiles: vec![Profile {
                id: "general".into(),
                name: "General".into(),
                pages: vec![Page {
                    id: "principal".into(),
                    name: tr!("Principal", "Main"),
                    controls,
                }],
                apps: vec![],
                gestures: BTreeMap::new(),
            }],
            settings: Settings::default(),
        }
    }
}

impl Config {
    /// El motor da por hecho que siempre hay al menos un perfil con una página.
    pub fn validate(&self) -> Result<(), String> {
        if self.version != VERSION {
            return Err(tr!(
                "versión de configuración desconocida: {}",
                "unknown configuration version: {}",
                self.version
            ));
        }
        if self.profiles.is_empty() || self.profiles.iter().any(|p| p.pages.is_empty()) {
            return Err(tr!(
                "tiene que haber al menos un perfil, y una página en cada uno",
                "there must be at least one profile, with a page in each"
            ));
        }
        let mut ids: Vec<_> = self.profiles.iter().map(|p| &p.id).collect();
        ids.extend(
            self.profiles
                .iter()
                .flat_map(|p| p.pages.iter().map(|page| &page.id)),
        );
        let total = ids.len();
        ids.sort();
        ids.dedup();
        if ids.len() != total {
            return Err(tr!(
                "hay perfiles o páginas con el mismo identificador",
                "some profiles or pages have the same identifier"
            ));
        }
        Ok(())
    }

    fn parse(text: &str) -> Result<Self, String> {
        let config: Self = serde_json::from_str(text).map_err(|error| error.to_string())?;
        config.validate()?;
        Ok(config)
    }

    /// Si el archivo no se entiende, lo aparta sin borrarlo y empieza de cero. Devuelve también
    /// el aviso para el usuario.
    pub fn load(path: &Path) -> (Self, Option<String>) {
        let problem = match fs::read_to_string(path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return (Self::default(), None);
            }
            Err(error) => error.to_string(),
            Ok(text) => match Self::parse(&text) {
                Ok(config) => return (config, None),
                Err(error) => error,
            },
        };
        let seconds = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |time| time.as_secs());
        let backup = path.with_extension(format!("no-valida-{seconds}.json"));
        let kept = match fs::rename(path, &backup) {
            Ok(()) => tr!(
                "La anterior está en {}",
                "The previous one is in {}",
                backup.display()
            ),
            Err(error) => tr!(
                "No se pudo apartar la anterior: {error}",
                "Could not set the previous one aside: {error}"
            ),
        };
        let warning = tr!(
            "No se pudo leer la configuración ({problem}). {kept}",
            "Could not read the configuration ({problem}). {kept}"
        );
        (Self::default(), Some(warning))
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        let text = serde_json::to_string_pretty(self).map_err(|error| error.to_string())?;
        write_atomic(path, &text)
    }
}

/// Escribe aparte y renombra: un corte de luz no deja el archivo a medias.
pub fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let temporary: PathBuf = path.with_extension("tmp");
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    }
    fs::write(&temporary, text)
        .and_then(|()| fs::rename(&temporary, path))
        .map_err(|error| {
            tr!(
                "No se pudo guardar {}: {error}",
                "Could not save {}: {error}",
                path.display()
            )
        })
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub struct TempDir(pub PathBuf);

    impl TempDir {
        pub fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("owldeck-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn guarda_y_vuelve_a_leer_lo_mismo() {
        let folder = TempDir::new("guardar");
        let path = folder.0.join("nueva").join("config.json");
        let mut config = Config::default();
        config.profiles[0].name = "Edición de vídeo ñ".into();
        config.save(&path).unwrap();
        config.save(&path).unwrap(); // también sobre un archivo que ya existe
        assert_eq!(Config::load(&path), (config, None));
    }

    #[test]
    fn sin_archivo_usa_la_configuracion_inicial() {
        let folder = TempDir::new("inicial");
        let (config, warning) = Config::load(&folder.0.join("config.json"));
        assert_eq!((config.validate(), warning), (Ok(()), None));
    }

    #[test]
    fn aparta_lo_que_no_entiende_sin_borrarlo() {
        for text in [
            "{ roto",
            r#"{"version":99,"profiles":[]}"#,
            r#"{"version":1,"profiles":[]}"#,
        ] {
            let folder = TempDir::new("rota");
            let path = folder.0.join("config.json");
            fs::write(&path, text).unwrap();
            let (config, warning) = Config::load(&path);
            assert_eq!(config, Config::default());
            assert!(warning.is_some());
            let files: Vec<_> = fs::read_dir(&folder.0).unwrap().flatten().collect();
            assert_eq!(files.len(), 1);
            assert_eq!(fs::read_to_string(files[0].path()).unwrap(), text);
        }
    }

    #[test]
    fn rechaza_identificadores_repetidos() {
        let mut config = Config::default();
        let copy = config.profiles[0].clone();
        config.profiles.push(copy);
        assert!(config.validate().is_err());
    }
}
