//! Servicios externos: junta los ajustes, las contraseñas y los plugins instalados.

use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::{Arc, Mutex},
};

use crate::{
    config::Settings,
    credentials::Credentials,
    http::{self, Request},
    plugins::{self, Installed},
};

pub const HOME_ASSISTANT: &str = "homeAssistant";

#[derive(Clone)]
pub struct Integrations {
    settings: Arc<Mutex<Settings>>,
    credentials: Credentials,
    pub folder: PathBuf,
}

impl Integrations {
    pub fn new(settings: Settings, credentials: Credentials, folder: PathBuf) -> Self {
        Self {
            settings: Arc::new(Mutex::new(settings)),
            credentials,
            folder,
        }
    }

    pub fn configure(&self, settings: Settings) {
        *self.settings.lock().unwrap() = settings;
    }

    pub fn plugins(&self) -> Installed {
        let mut installed = plugins::installed(&self.folder);
        for plugin in &mut installed.plugins {
            let id = &plugin.manifest.id;
            plugin.saved_secrets = plugin
                .manifest
                .settings
                .iter()
                .filter(|field| {
                    field.secret && !self.credentials.get(&secret(id, &field.key)).is_empty()
                })
                .map(|field| field.key.clone())
                .collect();
        }
        installed
    }

    pub fn home_assistant(&self, service: &str, entity: &str) -> Result<(), String> {
        let base = self.settings.lock().unwrap().home_assistant.clone();
        let token = self.credentials.get(HOME_ASSISTANT);
        http::send(&http::home_assistant(&base, &token, service, entity)?)
    }

    pub fn run_plugin(
        &self,
        id: &str,
        action: &str,
        values: &BTreeMap<String, String>,
    ) -> Result<(), String> {
        self.plugin_request(id, action, values)
            .and_then(|request| http::send(&request))
            .map_err(|error| format!("Plugin {id}: {error}"))
    }

    fn plugin_request(
        &self,
        id: &str,
        action: &str,
        values: &BTreeMap<String, String>,
    ) -> Result<Request, String> {
        let plugin = plugins::installed(&self.folder)
            .plugins
            .into_iter()
            .find(|plugin| plugin.manifest.id == id)
            .ok_or(tr!("no está instalado", "it is not installed"))?;
        let settings = self.settings.lock().unwrap().plugins.get(id).cloned();
        let settings = settings
            .filter(|settings| settings.approved == plugin.fingerprint)
            .ok_or(tr!(
                "falta aprobarlo en Ajustes",
                "it has not been approved in Settings"
            ))?;
        let mut all = settings.values;
        for field in plugin.manifest.settings.iter().filter(|field| field.secret) {
            all.insert(
                field.key.clone(),
                self.credentials.get(&secret(id, &field.key)),
            );
        }
        plugins::request(&plugin.manifest, action, &all, values)
    }
}

/// Nombre con el que se guarda un ajuste secreto de un plugin.
fn secret(plugin: &str, key: &str) -> String {
    format!("plugin/{plugin}/{key}")
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::{config::tests::TempDir, plugins::PluginSettings};

    #[test]
    fn un_plugin_solo_funciona_aprobado_y_sin_cambios() {
        let folder = TempDir::new("plugins");
        let path = folder.0.join("ntfy");
        fs::create_dir(&path).unwrap();
        let text = include_str!("../../ejemplos/plugins/ntfy/plugin.json");
        fs::write(path.join("plugin.json"), text).unwrap();

        let integrations =
            Integrations::new(Settings::default(), Credentials::new(), folder.0.clone());
        let prepare = || integrations.plugin_request("ntfy", "enviar", &BTreeMap::new());
        assert!(prepare().unwrap_err().contains("aprobarlo"));

        let mut settings = Settings::default();
        let approved = plugins::installed(&folder.0).plugins[0].fingerprint.clone();
        let values = [("tema".to_string(), "x".to_string())].into();
        settings
            .plugins
            .insert("ntfy".into(), PluginSettings { approved, values });
        integrations.configure(settings);
        assert_eq!(prepare().unwrap().url, "https://ntfy.sh/x");

        // Si el archivo cambia, el permiso deja de valer
        fs::write(path.join("plugin.json"), text.replace("ntfy.sh", "otro.sh")).unwrap();
        assert!(prepare().unwrap_err().contains("aprobarlo"));
    }
}
