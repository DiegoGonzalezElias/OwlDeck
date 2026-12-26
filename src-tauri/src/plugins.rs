//! Plugins: solo describen peticiones HTTP, no ejecutan código. Formato en `docs/plugins.md`.
//!
//! Cada uno declara a qué equipos se conecta y no puede salir de ahí. No funciona hasta que el
//! usuario lo aprueba, y si su archivo cambia hay que volver a aprobarlo.

use std::{collections::BTreeMap, fs, path::Path};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use url::Url;

use crate::http::Request;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    /// Equipos a los que se conecta. Puede ser un ajuste: `{{servidor}}`.
    pub hosts: Vec<String>,
    #[serde(default)]
    pub settings: Vec<Field>,
    pub actions: Vec<PluginAction>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Field {
    pub key: String,
    pub label: String,
    #[serde(default)]
    pub default: String,
    /// Solo en los ajustes: se guarda en el almacén de credenciales.
    #[serde(default)]
    pub secret: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PluginAction {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub fields: Vec<Field>,
    pub request: Template,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Template {
    #[serde(default = "get")]
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    /// Texto, o cualquier JSON.
    #[serde(default)]
    pub body: Option<Value>,
}

fn get() -> String {
    "GET".into()
}

/// Lo que el usuario ha decidido sobre un plugin.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PluginSettings {
    /// Huella del archivo aprobado; vacía si no lo está.
    pub approved: String,
    pub values: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plugin {
    pub manifest: Manifest,
    pub fingerprint: String,
    /// Ajustes secretos que ya tienen valor.
    pub saved_secrets: Vec<String>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    pub plugins: Vec<Plugin>,
    pub errors: Vec<String>,
}

pub fn installed(folder: &Path) -> Installed {
    let mut result = Installed::default();
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let path = entry.path().join("plugin.json");
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        match fs::read_to_string(&path)
            .map_err(|error| error.to_string())
            .and_then(|text| parse(&name, &text))
        {
            Ok(plugin) => result.plugins.push(plugin),
            Err(error) => result.errors.push(format!("{name}: {error}")),
        }
    }
    result
        .plugins
        .sort_by(|a, b| a.manifest.name.cmp(&b.manifest.name));
    result
}

fn parse(folder: &str, text: &str) -> Result<Plugin, String> {
    let manifest: Manifest = serde_json::from_str(text).map_err(|error| error.to_string())?;
    // Así dos plugins no pueden compartir permisos ni secretos
    if manifest.id != folder {
        return Err(tr!(
            "su carpeta tiene que llamarse «{}»",
            "its folder must be named “{}”",
            manifest.id
        ));
    }
    if manifest.hosts.is_empty() {
        return Err(tr!(
            "no declara a qué equipos se conecta (hosts)",
            "it does not declare which hosts it connects to (hosts)"
        ));
    }
    Ok(Plugin {
        manifest,
        fingerprint: Sha256::digest(text)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect(),
        saved_secrets: vec![],
    })
}

/// Prepara la petición de una acción. `settings` incluye los secretos.
pub fn request(
    manifest: &Manifest,
    action: &str,
    settings: &BTreeMap<String, String>,
    values: &BTreeMap<String, String>,
) -> Result<Request, String> {
    let action = manifest
        .actions
        .iter()
        .find(|candidate| candidate.id == action)
        .ok_or(tr!(
            "el plugin ya no tiene esa acción",
            "the plugin no longer has that action"
        ))?;
    let settings = with_defaults(&manifest.settings, settings);
    let mut all = with_defaults(&action.fields, values);
    all.extend(settings.clone()); // un campo no puede suplantar a un ajuste

    let template = &action.request;
    let url = fill(&template.url, &all, encode)?;
    let url = Url::parse(&url)
        .map_err(|error| tr!("dirección no válida: {error}", "invalid address: {error}"))?;
    let host = url.host_str().unwrap_or_default();
    let mut allowed = false;
    for candidate in &manifest.hosts {
        // Solo con los ajustes: los valores de una acción pueden venir de un perfil importado
        let candidate = fill(candidate, &settings, str::to_string)?;
        let name = candidate
            .rsplit_once(':')
            .map_or(candidate.as_str(), |(name, _)| name);
        allowed |= name.eq_ignore_ascii_case(host);
    }
    if !matches!(url.scheme(), "http" | "https") || !allowed {
        return Err(tr!(
            "no tiene permiso para conectarse a {url}",
            "it is not allowed to connect to {url}"
        ));
    }
    let headers = template
        .headers
        .iter()
        .map(|(name, value)| Ok((name.clone(), fill(value, &all, str::to_string)?)))
        .collect::<Result<_, String>>()?;
    let body = match &template.body {
        None => String::new(),
        Some(Value::String(text)) => fill(text, &all, str::to_string)?,
        Some(json) => fill_json(json, &all)?.to_string(),
    };
    Ok(Request {
        method: template.method.clone(),
        url: url.into(),
        headers,
        body,
    })
}

fn with_defaults(fields: &[Field], values: &BTreeMap<String, String>) -> BTreeMap<String, String> {
    fields
        .iter()
        .map(|field| {
            let value = values.get(&field.key).filter(|value| !value.is_empty());
            (field.key.clone(), value.unwrap_or(&field.default).clone())
        })
        .collect()
}

/// Sustituye `{{clave}}`. Lo sustituido no se vuelve a interpretar.
fn fill(
    template: &str,
    values: &BTreeMap<String, String>,
    convert: impl Fn(&str) -> String,
) -> Result<String, String> {
    let mut result = String::new();
    let mut rest = template;
    while let Some((before, after)) = rest.split_once("{{") {
        let (key, after) = after
            .split_once("}}")
            .ok_or(tr!("falta cerrar «}}}}»", "a “}}}}” is missing"))?;
        let value = values.get(key.trim()).ok_or_else(|| {
            tr!(
                "usa «{key}», que no está declarado",
                "it uses “{key}”, which is not declared"
            )
        })?;
        result.push_str(before);
        result.push_str(&convert(value));
        rest = after;
    }
    Ok(result + rest)
}

fn fill_json(value: &Value, values: &BTreeMap<String, String>) -> Result<Value, String> {
    Ok(match value {
        Value::String(text) => fill(text, values, str::to_string)?.into(),
        Value::Array(items) => items
            .iter()
            .map(|item| fill_json(item, values))
            .collect::<Result<_, _>>()?,
        Value::Object(fields) => fields
            .iter()
            .map(|(key, item)| Ok((key.clone(), fill_json(item, values)?)))
            .collect::<Result<serde_json::Map<_, _>, String>>()?
            .into(),
        other => other.clone(),
    })
}

/// Para que un valor no pueda añadir partes a la dirección. Deja `:` por «equipo:puerto».
fn encode(value: &str) -> String {
    value
        .bytes()
        .map(|byte| match byte {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b':' => {
                char::from(byte).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAMP: &str = r#"{
      "id": "lampara", "name": "Lámpara", "hosts": ["{{servidor}}"],
      "settings": [
        { "key": "servidor", "label": "Servidor" },
        { "key": "clave", "label": "Clave", "secret": true }
      ],
      "actions": [{
        "id": "color", "name": "Color",
        "fields": [{ "key": "color", "label": "Color", "default": "rojo" }],
        "request": {
          "method": "POST", "url": "http://{{servidor}}/luz/{{color}}?a=1",
          "headers": { "Authorization": "Bearer {{clave}}" },
          "body": { "color": "{{color}}", "nivel": 3 }
        }
      }]
    }"#;

    fn map(values: &[(&str, &str)]) -> BTreeMap<String, String> {
        values
            .iter()
            .map(|(key, value)| (key.to_string(), value.to_string()))
            .collect()
    }

    fn lamp(settings: &[(&str, &str)], values: &[(&str, &str)]) -> Result<Request, String> {
        let plugin = parse("lampara", LAMP).unwrap();
        request(&plugin.manifest, "color", &map(settings), &map(values))
    }

    const SETTINGS: [(&str, &str); 2] = [("servidor", "10.0.0.5:8080"), ("clave", "s3")];

    #[test]
    fn rellena_la_peticion() {
        let request = lamp(&SETTINGS, &[]).unwrap();
        assert_eq!(request.url, "http://10.0.0.5:8080/luz/rojo?a=1");
        assert_eq!(request.headers["Authorization"], "Bearer s3");
        assert_eq!(request.body, r#"{"color":"rojo","nivel":3}"#);
    }

    #[test]
    fn un_valor_no_puede_cambiar_la_direccion_ni_el_json() {
        let request = lamp(
            &SETTINGS,
            &[("color", r#"/../x?b=2#", "nivel": 9, "{{clave}}"#)],
        )
        .unwrap();
        assert!(
            request
                .url
                .starts_with("http://10.0.0.5:8080/luz/%2F..%2Fx%3Fb%3D2%23")
        );
        assert!(!request.body.contains("s3"));
        let body: Value = serde_json::from_str(&request.body).unwrap();
        assert_eq!(body["nivel"], 3);
    }

    #[test]
    fn no_sale_de_los_equipos_permitidos() {
        let mut manifest = parse("lampara", LAMP).unwrap().manifest;
        manifest.hosts = vec!["api.example.com".into()];
        manifest.settings.clear();
        manifest.actions[0].request.headers.clear();
        let mut go = |url: &str, value: &str| {
            manifest.actions[0].request.url = url.into();
            request(&manifest, "color", &map(&[]), &map(&[("color", value)]))
        };
        assert!(go("https://api.example.com/{{color}}", "x").is_ok());
        for url in [
            "https://otro.com/",
            "https://api.example.com.otro.com/",
            "https://api.example.com@otro.com/",
            "https://api.example.com{{color}}/",
            "https://{{color}}/",
            "file:///api.example.com/x",
        ] {
            for value in [".otro.com", "@otro.com", "otro.com", "/x"] {
                assert!(go(url, value).is_err(), "{url} con {value}");
            }
        }
    }

    #[test]
    fn la_carpeta_tiene_que_coincidir() {
        assert!(parse("otra", LAMP).is_err());
        assert!(
            parse(
                "lampara",
                &LAMP.replace("\"name\": \"Lámpara\"", "\"nombre\": \"x\"")
            )
            .is_err()
        );
    }

    #[test]
    fn el_ejemplo_incluido_es_valido() {
        let text = include_str!("../../ejemplos/plugins/ntfy/plugin.json");
        let manifest = parse("ntfy", text).unwrap().manifest;
        let settings = map(&[("tema", "mi tema")]);
        let request = request(
            &manifest,
            "enviar",
            &settings,
            &map(&[("mensaje", "¡Hola!")]),
        )
        .unwrap();
        assert_eq!(request.url, "https://ntfy.sh/mi%20tema");
        assert_eq!(request.body, "¡Hola!");
    }
}
