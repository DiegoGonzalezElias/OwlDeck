//! Peticiones HTTP de las acciones, Home Assistant y los plugins.

use std::{collections::BTreeMap, time::Duration};

use serde::{Deserialize, Serialize};
use ureq::{Agent, http};

const TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    #[serde(default)]
    pub body: String,
}

/// Los errores no incluyen la dirección completa: puede llevar claves.
pub fn send(request: &Request) -> Result<(), String> {
    let agent: Agent = Agent::config_builder()
        .timeout_global(Some(TIMEOUT))
        // Una redirección podría llevar las claves a otro equipo
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .user_agent("OwlDeck")
        .build()
        .into();
    let mut builder = http::Request::builder()
        .method(request.method.to_uppercase().as_str())
        .uri(request.url.trim());
    for (name, value) in &request.headers {
        builder = builder.header(name, value);
    }
    let has_type = request
        .headers
        .keys()
        .any(|name| name.eq_ignore_ascii_case("content-type"));
    if !has_type && serde_json::from_str::<serde_json::Value>(&request.body).is_ok() {
        builder = builder.header("Content-Type", "application/json");
    }
    let prepared = builder.body(request.body.clone()).map_err(|error| {
        tr!(
            "La petición no es válida: {error}",
            "The request is not valid: {error}"
        )
    })?;
    let host = prepared.uri().host().unwrap_or("?").to_string();
    let response = agent.run(prepared).map_err(|error| {
        tr!(
            "No se pudo conectar con {host}: {error}",
            "Could not connect to {host}: {error}"
        )
    })?;
    let status = response.status();
    if status.is_success() {
        Ok(())
    } else {
        Err(tr!("{host} respondió {status}", "{host} replied {status}"))
    }
}

/// Llama a un servicio de Home Assistant, como `light.toggle`.
pub fn home_assistant(
    base: &str,
    token: &str,
    service: &str,
    entity: &str,
) -> Result<Request, String> {
    let is_name = |name: &str| {
        !name.is_empty()
            && name
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
    };
    if base.is_empty() || token.is_empty() {
        return Err(tr!(
            "Falta configurar Home Assistant en Ajustes",
            "Home Assistant is not set up in Settings"
        ));
    }
    let (domain, name) = service
        .trim()
        .split_once('.')
        .filter(|(domain, name)| is_name(domain) && is_name(name))
        .ok_or(tr!(
            "El servicio tiene que ser como «light.toggle»",
            "The service must look like “light.toggle”"
        ))?;
    let body = match entity.trim() {
        "" => serde_json::json!({}),
        entity => serde_json::json!({ "entity_id": entity }),
    };
    Ok(Request {
        method: "POST".into(),
        url: format!(
            "{}/api/services/{domain}/{name}",
            base.trim_end_matches('/')
        ),
        headers: [("Authorization".into(), format!("Bearer {token}"))].into(),
        body: body.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread::{self, JoinHandle},
    };

    use super::*;

    /// Servidor de una sola petición. Devuelve lo que recibió.
    fn server(answer: &'static str) -> (String, JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let received = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_millis(300)))
                .unwrap();
            let mut text = String::new();
            let mut buffer = [0; 4096];
            while let Ok(read @ 1..) = stream.read(&mut buffer) {
                text.push_str(&String::from_utf8_lossy(&buffer[..read]));
            }
            let _ = write!(
                stream,
                "HTTP/1.1 {answer}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            text
        });
        (url, received)
    }

    #[test]
    fn llama_a_home_assistant() {
        let (url, received) = server("200 OK");
        send(&home_assistant(&format!("{url}/"), "ficha", "light.toggle", "light.salon").unwrap())
            .unwrap();
        let text = received.join().unwrap().to_lowercase();
        assert!(
            text.starts_with("post /api/services/light/toggle http/1.1"),
            "{text}"
        );
        assert!(text.contains("authorization: bearer ficha"));
        assert!(text.contains("content-type: application/json"));
        assert!(text.ends_with(r#"{"entity_id":"light.salon"}"#));
    }

    #[test]
    fn rechaza_servicios_raros() {
        for service in ["light", "../x.y", "light.on/off", ""] {
            assert!(home_assistant("http://x", "t", service, "").is_err());
        }
    }

    #[test]
    fn avisa_de_los_errores_y_no_sigue_redirecciones() {
        for answer in ["500 Error", "302 Found\r\nLocation: http://127.0.0.1:1/"] {
            let (url, received) = server(answer);
            let request = Request {
                method: "GET".into(),
                url: format!("{url}/secreto"),
                ..Default::default()
            };
            let error = send(&request).unwrap_err();
            assert!(
                error.contains("respondió") && !error.contains("secreto"),
                "{error}"
            );
            received.join().unwrap();
        }
    }
}
