//! Simulación de teclado: atajos, teclas multimedia y texto.

use std::sync::Mutex;

use enigo::{
    Direction::{Click, Press, Release},
    Enigo, InputResult, Key, Keyboard, Settings,
};

/// Dos acciones a la vez no deben mezclar sus teclas.
static LOCK: Mutex<()> = Mutex::new(());

/// Convierte el nombre que usa la interfaz (como `KeyboardEvent.key`) en una tecla.
pub fn parse_key(name: &str) -> Option<Key> {
    let mut chars = name.chars();
    if let (Some(char), None) = (chars.next(), chars.next()) {
        // En minúscula: si no, un Ctrl+M se enviaría como Ctrl+Mayús+M
        return char.to_lowercase().next().map(Key::Unicode);
    }
    Some(match name {
        "Control" => Key::Control,
        "Shift" => Key::Shift,
        "Alt" => Key::Alt,
        "Meta" => Key::Meta,
        "Enter" => Key::Return,
        "Tab" => Key::Tab,
        "Space" => Key::Space,
        "Escape" => Key::Escape,
        "Backspace" => Key::Backspace,
        "Delete" => Key::Delete,
        "Insert" => Key::Insert,
        "Home" => Key::Home,
        "End" => Key::End,
        "PageUp" => Key::PageUp,
        "PageDown" => Key::PageDown,
        "ArrowUp" => Key::UpArrow,
        "ArrowDown" => Key::DownArrow,
        "ArrowLeft" => Key::LeftArrow,
        "ArrowRight" => Key::RightArrow,
        "PrintScreen" => Key::PrintScr,
        "F1" => Key::F1,
        "F2" => Key::F2,
        "F3" => Key::F3,
        "F4" => Key::F4,
        "F5" => Key::F5,
        "F6" => Key::F6,
        "F7" => Key::F7,
        "F8" => Key::F8,
        "F9" => Key::F9,
        "F10" => Key::F10,
        "F11" => Key::F11,
        "F12" => Key::F12,
        "F13" => Key::F13,
        "F14" => Key::F14,
        "F15" => Key::F15,
        "F16" => Key::F16,
        "F17" => Key::F17,
        "F18" => Key::F18,
        "F19" => Key::F19,
        "F20" => Key::F20,
        "F21" => Key::F21,
        "F22" => Key::F22,
        "F23" => Key::F23,
        "F24" => Key::F24,
        _ => return None,
    })
}

pub fn parse_media_key(name: &str) -> Option<Key> {
    Some(match name {
        "playPause" => Key::MediaPlayPause,
        "next" => Key::MediaNextTrack,
        "previous" => Key::MediaPrevTrack,
        "stop" => Key::MediaStop,
        "mute" => Key::VolumeMute,
        "volumeUp" => Key::VolumeUp,
        "volumeDown" => Key::VolumeDown,
        _ => return None,
    })
}

pub fn hotkey(names: &[String]) -> Result<(), String> {
    let keys = names
        .iter()
        .map(|name| parse_key(name).ok_or(tr!("Tecla desconocida: {name}", "Unknown key: {name}")))
        .collect::<Result<Vec<_>, _>>()?;
    with_keyboard(|keyboard| send_combo(keyboard, &keys))
}

pub fn media(name: &str) -> Result<(), String> {
    let key = parse_media_key(name).ok_or(tr!(
        "Tecla multimedia desconocida: {name}",
        "Unknown media key: {name}"
    ))?;
    with_keyboard(|keyboard| send_combo(keyboard, &[key]))
}

pub fn text(text: &str) -> Result<(), String> {
    with_keyboard(|keyboard| send_text(keyboard, text))
}

fn with_keyboard(send: impl FnOnce(&mut Enigo) -> InputResult<()>) -> Result<(), String> {
    let _guard = LOCK.lock().unwrap_or_else(|error| error.into_inner());
    let mut enigo = Enigo::new(&Settings::default()).map_err(|error| error.to_string())?;
    send(&mut enigo).map_err(|error| {
        tr!(
            "No se pudieron enviar las teclas: {error}",
            "Could not send the keys: {error}"
        )
    })
}

/// Pulsa la última tecla con las demás mantenidas. Las suelta siempre, aunque algo falle:
/// un Control atascado dejaría el teclado inutilizable.
fn send_combo(keyboard: &mut impl Keyboard, keys: &[Key]) -> InputResult<()> {
    let Some((last, modifiers)) = keys.split_last() else {
        return Ok(());
    };
    let mut result = Ok(());
    let mut held = Vec::new();
    for &key in modifiers {
        held.push(key);
        result = keyboard.key(key, Press);
        if result.is_err() {
            break;
        }
    }
    if result.is_ok() {
        result = keyboard.key(*last, Click);
    }
    for key in held.into_iter().rev() {
        result = result.and(keyboard.key(key, Release));
    }
    result
}

/// Escribe texto. Los saltos de línea y tabuladores se envían como teclas, aparte, porque
/// `Enigo::text` en Windows (0.6.1) envía la tecla y además el carácter.
fn send_text(keyboard: &mut impl Keyboard, text: &str) -> InputResult<()> {
    let text = text.replace("\r\n", "\n");
    for part in text.split_inclusive(['\n', '\t']) {
        let plain = part.trim_end_matches(['\n', '\t']);
        if !plain.is_empty() {
            keyboard.text(plain)?;
        }
        match part.chars().last() {
            Some('\n') => keyboard.key(Key::Return, Click)?,
            Some('\t') => keyboard.key(Key::Tab, Click)?,
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use enigo::{Direction, InputError};

    /// Anota lo que se enviaría, sin tocar el teclado real.
    #[derive(Default)]
    struct Recorder {
        sent: Vec<String>,
        fail_on_click: bool,
    }

    impl Keyboard for Recorder {
        fn fast_text(&mut self, _: &str) -> InputResult<Option<()>> {
            Ok(None)
        }
        fn text(&mut self, text: &str) -> InputResult<()> {
            self.sent.push(format!("text {text}"));
            Ok(())
        }
        fn key(&mut self, key: Key, direction: Direction) -> InputResult<()> {
            self.sent.push(format!("{direction:?} {key:?}"));
            if self.fail_on_click && direction == Click {
                return Err(InputError::Simulate("fallo"));
            }
            Ok(())
        }
        fn raw(&mut self, _: u16, _: Direction) -> InputResult<()> {
            unreachable!()
        }
    }

    #[test]
    fn la_combinacion_suelta_en_orden_inverso() {
        let mut keyboard = Recorder::default();
        send_combo(&mut keyboard, &[Key::Control, Key::Shift, Key::F13]).unwrap();
        assert_eq!(
            keyboard.sent,
            [
                "Press Control",
                "Press Shift",
                "Click F13",
                "Release Shift",
                "Release Control"
            ]
        );
    }

    #[test]
    fn si_falla_no_deja_teclas_pulsadas() {
        let mut keyboard = Recorder {
            fail_on_click: true,
            ..Default::default()
        };
        assert!(send_combo(&mut keyboard, &[Key::Control, Key::F13]).is_err());
        assert_eq!(keyboard.sent.last().unwrap(), "Release Control");
    }

    #[test]
    fn saltos_y_tabuladores_van_como_teclas_una_sola_vez() {
        let mut keyboard = Recorder::default();
        send_text(&mut keyboard, "año\r\n\n\tfin").unwrap();
        assert_eq!(
            keyboard.sent,
            [
                "text año",
                "Click Return",
                "Click Return",
                "Click Tab",
                "text fin"
            ]
        );
    }

    #[test]
    fn rechaza_teclas_desconocidas() {
        assert_eq!(parse_key("F24"), Some(Key::F24));
        assert_eq!(parse_key("F25"), None);
        assert_eq!(parse_key(""), None);
        assert_eq!(parse_key("Ñ"), Some(Key::Unicode('ñ')));
        assert_eq!(parse_media_key("otra"), None);
    }
}
