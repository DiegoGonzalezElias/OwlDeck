//! Acciones que puede ejecutar un control. Debe coincidir con `Action` en `src/config.ts`.

use std::{collections::BTreeMap, process::Command, thread, time::Duration};

use serde::{Deserialize, Serialize};

use crate::{
    audio,
    engine::Destination,
    http,
    integrations::Integrations,
    keyboard,
    obs::{self, Obs},
};

const MAX_DELAY_MS: u64 = 60_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    /// Modificadores primero: `["Control", "Shift", "m"]`.
    Hotkey {
        keys: Vec<String>,
    },
    Media {
        key: String,
    },
    Text {
        text: String,
    },
    /// Un programa, un archivo, una carpeta o una dirección (`https://…`, `spotify:…`).
    Open {
        target: String,
        #[serde(default)]
        arguments: String,
    },
    /// Cambia el volumen en tantos puntos porcentuales.
    Volume {
        change: i32,
    },
    Delay {
        ms: u64,
    },
    /// Va a otra página del mismo perfil. Con `Back` se vuelve, como en una carpeta.
    Page {
        id: String,
    },
    Back,
    Profile {
        id: String,
    },
    ToggleMicrophone,
    Http(http::Request),
    /// Servicio como `light.toggle`.
    HomeAssistant {
        service: String,
        entity: String,
    },
    Plugin {
        plugin: String,
        action: String,
        #[serde(default)]
        values: BTreeMap<String, String>,
    },
    Obs {
        request: obs::Command,
    },
}

/// Lo que necesitan las acciones que actúan sobre la propia app.
pub trait Context {
    fn navigate(&self, destination: Destination);
    fn microphone(&self, muted: bool);
    fn obs(&self) -> &Obs;
    fn integrations(&self) -> &Integrations;
}

/// Para probar la app sin tocar el sistema.
pub fn dry_run() -> bool {
    std::env::var_os("OWLDECK_DRY_RUN").is_some()
}

/// Ejecuta una secuencia en orden. Se detiene en el primer error.
pub fn run(actions: &[Action], context: &impl Context) -> Result<(), String> {
    actions
        .iter()
        .try_for_each(|action| run_one(action, context))
}

fn run_one(action: &Action, context: &impl Context) -> Result<(), String> {
    // Las que solo cambian la app se ejecutan siempre
    match action {
        Action::Page { id } => context.navigate(Destination::Page(id.clone())),
        Action::Back => context.navigate(Destination::Back),
        Action::Profile { id } => context.navigate(Destination::Profile(id.clone())),
        _ => return run_external(action, context),
    }
    Ok(())
}

fn run_external(action: &Action, context: &impl Context) -> Result<(), String> {
    if dry_run() {
        println!(
            "ACCION {}",
            serde_json::to_string(action).unwrap_or_default()
        );
        return Ok(());
    }
    match action {
        Action::Hotkey { keys } => keyboard::hotkey(keys),
        Action::Media { key } => keyboard::media(key),
        Action::Text { text } => keyboard::text(text),
        Action::Open { target, arguments } => open(target, arguments),
        Action::Volume { change } => audio::change_volume(*change),
        Action::Delay { ms } => {
            thread::sleep(Duration::from_millis((*ms).min(MAX_DELAY_MS)));
            Ok(())
        }
        Action::ToggleMicrophone => {
            context.microphone(audio::toggle_microphone()?);
            Ok(())
        }
        Action::Obs { request } => {
            context.obs().run(request.clone());
            Ok(())
        }
        Action::Http(request) => http::send(request),
        Action::HomeAssistant { service, entity } => {
            context.integrations().home_assistant(service, entity)
        }
        Action::Plugin {
            plugin,
            action,
            values,
        } => context.integrations().run_plugin(plugin, action, values),
        Action::Page { .. } | Action::Back | Action::Profile { .. } => Ok(()),
    }
}

fn open(target: &str, arguments: &str) -> Result<(), String> {
    let target = target.trim();
    if target.is_empty() {
        return Err(tr!(
            "Falta indicar qué abrir",
            "Nothing to open has been set"
        ));
    }
    let result = if arguments.trim().is_empty() {
        open::that_detached(target)
    } else {
        launch(target, arguments)
    };
    result.map_err(|error| {
        tr!(
            "No se pudo abrir {target}: {error}",
            "Could not open {target}: {error}"
        )
    })
}

#[cfg(windows)]
fn launch(program: &str, arguments: &str) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    // Tal cual: cada programa de Windows interpreta sus comillas
    Command::new(program).raw_arg(arguments).spawn().map(drop)
}

#[cfg(not(windows))]
fn launch(program: &str, arguments: &str) -> std::io::Result<()> {
    let arguments = shell_words::split(arguments).map_err(std::io::Error::other)?;
    let mut child = Command::new(program).args(arguments).spawn()?;
    thread::spawn(move || child.wait()); // para no dejar procesos zombis
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Nothing;

    impl Context for Nothing {
        fn navigate(&self, _: Destination) {}
        fn microphone(&self, _: bool) {}
        fn obs(&self) -> &Obs {
            unreachable!()
        }
        fn integrations(&self) -> &Integrations {
            unreachable!()
        }
    }

    #[test]
    fn formato_json_estable() {
        // Los archivos guardados dependen de estos nombres
        let json = r#"[{"type":"hotkey","keys":["Control","m"]},{"type":"media","key":"next"},{"type":"open","target":"https://example.com","arguments":""},{"type":"volume","change":-5},{"type":"delay","ms":10},{"type":"back"},{"type":"toggleMicrophone"},{"type":"obs","request":{"command":"scene","name":"Juego"}},{"type":"obs","request":{"command":"toggleRecord"}},{"type":"http","method":"POST","url":"http://x","headers":{},"body":"{}"}]"#;
        let actions: Vec<Action> = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&actions).unwrap(), json);
    }

    #[test]
    fn se_detiene_en_el_primer_error() {
        let wrong = Action::Media {
            key: "no existe".into(),
        };
        assert!(run(&[Action::Delay { ms: 1 }, wrong], &Nothing).is_err());
    }
}
