//! Idioma de los textos que salen de Rust: avisos, bandeja y nombres iniciales.
//! Los de la ventana están en `src/i18n`. El registro va siempre en español.

use std::sync::atomic::{AtomicBool, Ordering};

static ENGLISH: AtomicBool = AtomicBool::new(false);

/// Texto en el idioma activo, con el formato de `format!`: primero en español y luego en inglés.
macro_rules! tr {
    ($es:tt, $en:tt $(, $arg:expr)* $(,)?) => {
        if $crate::language::is_english() {
            format!($en $(, $arg)*)
        } else {
            format!($es $(, $arg)*)
        }
    };
}

pub fn is_english() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}

/// `es`, `en` o `system`.
pub fn set(setting: &str) {
    let language = if setting == "system" {
        system()
    } else {
        setting
    };
    ENGLISH.store(language != "es", Ordering::Relaxed);
}

/// `es` o `en`, según el sistema.
pub fn system() -> &'static str {
    from_locale(&sys_locale::get_locale().unwrap_or_default())
}

fn from_locale(locale: &str) -> &'static str {
    match locale.split(['-', '_', '.']).next().unwrap_or_default() {
        // Sin traducción propia; quien los usa suele entender mejor el español
        "es" | "ca" | "gl" | "eu" => "es",
        _ => "en",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idioma_del_sistema() {
        for (locale, language) in [
            ("es-ES", "es"),
            ("es_MX.UTF-8", "es"),
            ("ca-ES", "es"),
            ("en-GB", "en"),
            ("est", "en"),
            ("", "en"),
        ] {
            assert_eq!(from_locale(locale), language, "{locale}");
        }
    }
}
