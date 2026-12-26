//! Simulación de teclado. De momento solo la usa la Prueba 3 del roadmap.

use enigo::{
    Direction::{Click, Press, Release},
    InputResult, Key, Keyboard,
};

/// Convierte el nombre que usa la interfaz (el de `KeyboardEvent.key`) en una tecla.
pub fn parse_key(name: &str) -> Option<Key> {
    Some(match name {
        "Control" => Key::Control,
        "Shift" => Key::Shift,
        "Alt" => Key::Alt,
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
        "AudioVolumeUp" => Key::VolumeUp,
        "AudioVolumeDown" => Key::VolumeDown,
        "AudioVolumeMute" => Key::VolumeMute,
        "MediaPlayPause" => Key::MediaPlayPause,
        "MediaTrackNext" => Key::MediaNextTrack,
        "MediaTrackPrevious" => Key::MediaPrevTrack,
        _ => return None,
    })
}

/// Pulsa la última tecla con las demás mantenidas. Las suelta siempre, aunque algo falle:
/// un Control atascado dejaría el teclado inutilizable.
pub fn send_combo(keyboard: &mut impl Keyboard, keys: &[Key]) -> InputResult<()> {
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
pub fn send_text(keyboard: &mut impl Keyboard, text: &str) -> InputResult<()> {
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
    }
}
