//! Contraseñas, en el almacén del sistema: Credenciales de Windows o Secret Service en Linux.

use keyring::{Entry, Error};

#[derive(Clone)]
pub struct Credentials {
    service: &'static str,
}

impl Credentials {
    pub fn new() -> Self {
        // Las pruebas no deben tocar las contraseñas de verdad
        let testing = std::env::var_os("OWLDECK_DATA_DIR").is_some();
        Self {
            service: if testing {
                "OwlDeck (pruebas)"
            } else {
                "OwlDeck"
            },
        }
    }

    fn entry(&self, name: &str) -> Result<Entry, Error> {
        Entry::new(self.service, name)
    }

    pub fn get(&self, name: &str) -> String {
        match self.entry(name).and_then(|entry| entry.get_password()) {
            Ok(password) => password,
            Err(Error::NoEntry) => String::new(),
            Err(error) => {
                crate::log::write(&format!("No se pudo leer la contraseña de {name}: {error}"));
                String::new()
            }
        }
    }

    /// Vacía, la borra.
    pub fn set(&self, name: &str, password: &str) -> Result<(), String> {
        let result = self.entry(name).and_then(|entry| match password {
            "" => match entry.delete_credential() {
                Err(Error::NoEntry) => Ok(()),
                result => result,
            },
            _ => entry.set_password(password),
        });
        result.map_err(|error| {
            tr!(
                "No se pudo guardar la contraseña: {error}",
                "Could not save the password: {error}"
            )
        })
    }

    pub fn obs_password(&self) -> String {
        self.get("obs")
    }

    pub fn set_obs_password(&self, password: &str) -> Result<(), String> {
        self.set("obs", password)
    }
}
