//! Registro de lo que pasa, para poder investigar un fallo después.
//!
//! No guarda lo que se escribe, ni teclas, ni imágenes. Las direcciones se recortan, porque las de
//! los webhooks suelen llevar claves.

use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

use time::{OffsetDateTime, format_description::well_known::Rfc3339};

/// Al arrancar, si pasa de aquí, se guarda como `anterior` y se empieza otro.
const MAX_SIZE: u64 = 512 * 1024;
const CLOSED: &str = "Cierre normal";

static LOG: OnceLock<Log> = OnceLock::new();

struct Log {
    path: PathBuf,
    file: Mutex<File>,
}

impl Log {
    /// Devuelve también si la sesión anterior se cerró bien.
    fn open(folder: &Path) -> std::io::Result<(Self, bool)> {
        fs::create_dir_all(folder)?;
        let path = folder.join("owldeck.log");
        let previous = fs::read(&path).unwrap_or_default();
        let previous = String::from_utf8_lossy(&previous);
        let clean = previous.lines().last().is_none_or(|l| l.ends_with(CLOSED));
        if previous.len() as u64 > MAX_SIZE {
            fs::rename(&path, old_path(&path))?;
        }
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let log = Self {
            path,
            file: Mutex::new(file),
        };
        Ok((log, clean))
    }

    fn write(&self, text: &str) {
        let now = OffsetDateTime::now_local().unwrap_or_else(|_| OffsetDateTime::now_utc());
        let now = now.replace_nanosecond(0).unwrap_or(now);
        let now = now.format(&Rfc3339).unwrap_or_default();
        let text = redact(text).replace(['\r', '\n'], " ");
        if let Ok(mut file) = self.file.lock() {
            let _ = writeln!(file, "{now} {text}");
            let _ = file.sync_data(); // que llegue al disco aunque se caiga el equipo
        }
    }

    fn read(&self) -> String {
        [old_path(&self.path), self.path.clone()]
            .iter()
            .filter_map(|path| fs::read(path).ok())
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
            .collect()
    }
}

fn old_path(path: &Path) -> PathBuf {
    path.with_file_name("owldeck.anterior.log")
}

/// Deja solo el equipo de cada dirección: `https://discord.com/…`.
fn redact(text: &str) -> String {
    let mut result = String::new();
    let mut rest = text;
    while let Some(at) = rest.find("://") {
        let (before, after) = rest.split_at(at + 3);
        result.push_str(before);
        let end = after
            .find(|c: char| c.is_whitespace() || "\"'<>)»".contains(c))
            .unwrap_or(after.len());
        let (url, next) = after.split_at(end);
        let host = url.split(['/', '?', '#']).next().unwrap_or_default();
        // Sin «usuario:clave@»
        result.push_str(host.rsplit('@').next().unwrap_or_default());
        if host.len() < url.len() {
            result.push_str("/…");
        }
        rest = next;
    }
    result + rest
}

/// Si falla, la app sigue sin registro.
pub fn start(folder: &Path) {
    let Ok((log, clean)) = Log::open(folder) else {
        return;
    };
    if LOG.set(log).is_err() {
        return;
    }
    if !clean {
        write("La sesión anterior no se cerró con normalidad (fallo, reinicio o cierre forzado)");
    }
    write(&format!(
        "OwlDeck {} en {} {}",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH
    ));
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        write(&format!("FALLO INTERNO: {info}"));
        default(info);
    }));
}

pub fn write(text: &str) {
    if let Some(log) = LOG.get() {
        log.write(text);
    }
}

pub fn closed() {
    write(CLOSED);
}

pub fn read() -> String {
    LOG.get().map(Log::read).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::tests::TempDir;

    #[test]
    fn recorta_las_direcciones() {
        assert_eq!(
            redact(
                "No va https://ana:clave@discord.com/api/webhooks/1/secreto: error, y http://a?k=1 tampoco"
            ),
            "No va https://discord.com/… error, y http://a/… tampoco"
        );
        assert_eq!(redact("ñandú sin direcciones"), "ñandú sin direcciones");
    }

    #[test]
    fn sabe_si_la_sesion_anterior_se_cerro_bien() {
        let folder = TempDir::new("registro-sesion");
        let (log, clean) = Log::open(&folder.0).unwrap();
        assert!(clean, "la primera vez no hay nada que avisar");
        log.write("uno\ndos");
        let (log, clean) = Log::open(&folder.0).unwrap();
        assert!(!clean);
        log.write(CLOSED);
        let (log, clean) = Log::open(&folder.0).unwrap();
        assert!(clean);
        assert!(log.read().lines().next().unwrap().ends_with(" uno dos"));
    }

    #[test]
    fn al_crecer_empieza_otro_y_conserva_el_anterior() {
        let folder = TempDir::new("registro-rotar");
        let (log, _) = Log::open(&folder.0).unwrap();
        log.write(&"x".repeat(MAX_SIZE as usize));
        let (log, _) = Log::open(&folder.0).unwrap();
        log.write("nuevo");
        assert!(fs::metadata(&log.path).unwrap().len() < 100);
        let text = log.read();
        assert!(text.contains("xxx") && text.trim_end().ends_with("nuevo"));
    }
}
