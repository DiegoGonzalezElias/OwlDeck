//! Exportar e importar perfiles, también los del diseñador de ESP32 Lab.
//!
//! Importar solo lee: la interfaz enseña qué hace el perfil y pide confirmación antes de añadirlo.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    actions::Action,
    config::{Control, Page, Profile, VERSION},
};

/// Botones de la placa. ESP32 Lab añade dos teclas táctiles, que OwlDeck no usa.
const BUTTONS: usize = 4;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub profile: Profile,
    /// Teclas que no se han podido importar.
    pub skipped: Vec<String>,
}

pub fn export(profile: &Profile) -> String {
    let file = json!({ "owldeckProfile": VERSION, "profile": profile });
    serde_json::to_string_pretty(&file).unwrap_or_default()
}

pub fn parse(text: &str) -> Result<Imported, String> {
    let file: Value = serde_json::from_str(text).map_err(|error| {
        tr!(
            "El archivo no es válido: {error}",
            "The file is not valid: {error}"
        )
    })?;
    if let Some(version) = file.get("owldeckProfile") {
        if version != VERSION {
            return Err(tr!(
                "El perfil es de una versión más nueva de OwlDeck",
                "The profile is from a newer version of OwlDeck"
            ));
        }
        let profile: Profile =
            serde_json::from_value(file["profile"].clone()).map_err(|error| {
                tr!(
                    "El perfil no es válido: {error}",
                    "The profile is not valid: {error}"
                )
            })?;
        if profile.pages.is_empty() {
            return Err(tr!(
                "El perfil no tiene páginas",
                "The profile has no pages"
            ));
        }
        return Ok(Imported {
            profile,
            skipped: vec![],
        });
    }
    // Exportado con su botón, o la lista copiada a mano
    let keys = file.get("esp32labDeck").unwrap_or(&file);
    let keys: Vec<LabKey> = serde_json::from_value(keys.clone()).map_err(|_| {
        tr!(
            "No es un perfil de OwlDeck ni un diseño de ESP32 Lab",
            "This is not an OwlDeck profile or an ESP32 Lab design"
        )
    })?;
    Ok(from_lab(keys))
}

/// Tecla del diseñador «Stream Deck casero» de ESP32 Lab.
#[derive(Deserialize)]
struct LabKey {
    #[serde(default)]
    emoji: String,
    #[serde(default)]
    label: String,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    media: String,
    #[serde(default)]
    text: String,
    #[serde(default)]
    key: String,
    #[serde(default)]
    mods: BTreeMap<String, bool>,
    f: Option<u8>,
}

impl LabKey {
    fn action(&self) -> Option<Action> {
        Some(match self.kind.as_str() {
            "media" => Action::Media {
                key: match self.media.as_str() {
                    "play" => "playPause",
                    "next" => "next",
                    "prev" => "previous",
                    "mute" => "mute",
                    "volup" => "volumeUp",
                    "voldown" => "volumeDown",
                    _ => return None,
                }
                .into(),
            },
            "fkey" => Action::Hotkey {
                keys: vec![format!("F{}", self.f.filter(|f| (1..=24).contains(f))?)],
            },
            "combo" => {
                let names = [
                    ("ctrl", "Control"),
                    ("shift", "Shift"),
                    ("alt", "Alt"),
                    ("gui", "Meta"),
                ];
                let mut keys: Vec<String> = names
                    .iter()
                    .filter(|(lab, _)| self.mods.get(*lab) == Some(&true))
                    .map(|(_, name)| name.to_string())
                    .collect();
                keys.push(self.key.chars().next()?.to_lowercase().collect());
                Action::Hotkey { keys }
            }
            "text" => Action::Text {
                text: self.text.clone(),
            },
            _ => return None,
        })
    }
}

fn from_lab(keys: Vec<LabKey>) -> Imported {
    let mut controls = BTreeMap::new();
    let mut skipped = vec![];
    for (index, key) in keys.into_iter().enumerate() {
        match key.action().filter(|_| index < BUTTONS) {
            Some(action) => {
                controls.insert(
                    format!("button:{index}"),
                    Control {
                        label: key.label,
                        icon: key.emoji,
                        press: vec![action],
                        ..Default::default()
                    },
                );
            }
            None => skipped.push(key.label),
        }
    }
    Imported {
        profile: Profile {
            id: "esp32lab".into(),
            name: "ESP32 Lab".into(),
            pages: vec![Page {
                id: "esp32lab-1".into(),
                name: tr!("Principal", "Main"),
                controls,
            }],
            apps: vec![],
            gestures: BTreeMap::new(),
        },
        skipped,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;

    #[test]
    fn exportar_e_importar_conserva_el_perfil() {
        let profile = Config::default().profiles.remove(0);
        assert_eq!(parse(&export(&profile)).unwrap().profile, profile);
    }

    #[test]
    fn importa_el_diseno_de_esp32_lab() {
        // Las teclas por defecto del diseñador
        let text = r#"[
          {"emoji":"🎙️","label":"Silenciar micro","type":"combo","mods":{"ctrl":true,"shift":true,"alt":false},"key":"M"},
          {"emoji":"⏯️","label":"Play / Pausa","type":"media","media":"play"},
          {"emoji":"🎬","label":"Escena 1 (OBS)","type":"fkey","f":13},
          {"emoji":"👋","label":"Saludo","type":"text","text":"¡Hola!"},
          {"emoji":"⏭️","label":"Siguiente","type":"media","media":"next"}
        ]"#;
        let imported = parse(text).unwrap();
        let actions: Vec<_> = imported.profile.pages[0]
            .controls
            .values()
            .map(|control| control.press[0].clone())
            .collect();
        assert_eq!(
            actions,
            [
                Action::Hotkey {
                    keys: vec!["Control".into(), "Shift".into(), "m".into()]
                },
                Action::Media {
                    key: "playPause".into()
                },
                Action::Hotkey {
                    keys: vec!["F13".into()]
                },
                Action::Text {
                    text: "¡Hola!".into()
                },
            ]
        );
        assert_eq!(imported.skipped, ["Siguiente"]);
    }

    #[test]
    fn rechaza_otros_archivos() {
        for text in ["", "{}", r#"{"owldeckProfile":2}"#, r#"[{"a":1}]"#] {
            assert!(parse(text).is_err(), "{text}");
        }
    }
}
