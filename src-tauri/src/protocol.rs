//! Protocolo v1 con la placa. Descripción en `docs/protocolo.md`.
//! Debe coincidir con `firmware/include/protocol.h`.

use serde::{Deserialize, Serialize};

pub const VERSION: u8 = 1;
pub const BAUD: u32 = 500_000;
pub const WHEEL_MAX: u16 = 1000;
/// Más largo que cualquier mensaje válido: si se supera sin separador, es ruido.
const MAX_BLOCK: usize = 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hello {
    pub protocol: u8,
    pub firmware: [u8; 3],
    pub buttons: u8,
    pub wheels: u8,
    pub leds: u8,
    pub camera: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Input {
    Button { index: u8, pressed: bool },
    Wheel { index: u8, position: u16 },
}

#[derive(Debug, Clone, PartialEq)]
pub enum BoardMessage {
    Hello(Hello),
    Input(Input),
    Pong,
    Error {
        code: u8,
        text: String,
    },
    Video {
        image: u16,
        part: u8,
        parts: u8,
        data: Vec<u8>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CameraMode {
    Off,
    Gray,
    Color,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum HostMessage {
    GetHello,
    SetLed { index: u8, on: bool },
    Ping,
    SetCamera { mode: CameraMode, quality: u8 },
}

impl HostMessage {
    pub fn encode(self) -> Vec<u8> {
        match self {
            Self::GetHello => encode(0x81, &[]),
            Self::SetLed { index, on } => encode(0x82, &[index, on.into()]),
            Self::Ping => encode(0x83, &[]),
            Self::SetCamera { mode, quality } => encode(0x84, &[mode as u8, quality]),
        }
    }

    /// Lo usa la placa simulada.
    pub fn decode(kind: u8, payload: &[u8]) -> Option<Self> {
        Some(match (kind, payload) {
            (0x81, []) => Self::GetHello,
            (0x82, &[index, on]) => Self::SetLed { index, on: on != 0 },
            (0x83, []) => Self::Ping,
            (0x84, &[mode, quality]) => Self::SetCamera {
                mode: match mode {
                    0 => CameraMode::Off,
                    1 => CameraMode::Gray,
                    2 => CameraMode::Color,
                    _ => return None,
                },
                quality,
            },
            _ => return None,
        })
    }
}

impl BoardMessage {
    pub fn decode(kind: u8, payload: &[u8]) -> Option<Self> {
        Some(match (kind, payload) {
            // Puede haber campos nuevos detrás
            (
                0x01,
                &[
                    protocol,
                    major,
                    minor,
                    patch,
                    buttons,
                    wheels,
                    leds,
                    camera,
                    ..,
                ],
            ) => Self::Hello(Hello {
                protocol,
                firmware: [major, minor, patch],
                buttons,
                wheels,
                leds,
                camera: camera != 0,
            }),
            (0x02, &[0, index, low, high]) => Self::Input(Input::Button {
                index,
                pressed: u16::from_le_bytes([low, high]) != 0,
            }),
            (0x02, &[1, index, low, high]) => Self::Input(Input::Wheel {
                index,
                position: u16::from_le_bytes([low, high]).min(WHEEL_MAX),
            }),
            (0x03, []) => Self::Pong,
            (0x04, [code, text @ ..]) => Self::Error {
                code: *code,
                text: String::from_utf8_lossy(text).into_owned(),
            },
            (0x05, [low, high, part, parts, data @ ..]) if part < parts => Self::Video {
                image: u16::from_le_bytes([*low, *high]),
                part: *part,
                parts: *parts,
                data: data.to_vec(),
            },
            _ => return None,
        })
    }

    /// Lo usa la placa simulada.
    pub fn encode(&self) -> Vec<u8> {
        match self {
            Self::Hello(h) => encode(
                0x01,
                &[
                    h.protocol,
                    h.firmware[0],
                    h.firmware[1],
                    h.firmware[2],
                    h.buttons,
                    h.wheels,
                    h.leds,
                    h.camera.into(),
                ],
            ),
            Self::Input(Input::Button { index, pressed }) => {
                encode(0x02, &[0, *index, (*pressed).into(), 0])
            }
            Self::Input(Input::Wheel { index, position }) => {
                let [low, high] = position.to_le_bytes();
                encode(0x02, &[1, *index, low, high])
            }
            Self::Pong => encode(0x03, &[]),
            Self::Error { code, text } => encode(0x04, &[&[*code], text.as_bytes()].concat()),
            Self::Video {
                image,
                part,
                parts,
                data,
            } => {
                let [low, high] = image.to_le_bytes();
                encode(
                    0x05,
                    &[&[low, high, *part, *parts], data.as_slice()].concat(),
                )
            }
        }
    }
}

/// `COBS(tipo + contenido + CRC-32) + 0`.
fn encode(kind: u8, payload: &[u8]) -> Vec<u8> {
    let mut raw = vec![kind];
    raw.extend_from_slice(payload);
    raw.extend(crc32fast::hash(&raw).to_le_bytes());

    let mut out = vec![0];
    let mut code = 0;
    let mut run = 1;
    for byte in raw {
        if byte != 0 {
            out.push(byte);
            run += 1;
        }
        if byte == 0 || run == 0xff {
            out[code] = run;
            code = out.len();
            out.push(0);
            run = 1;
        }
    }
    out[code] = run;
    out.push(0);
    out
}

/// Decodifica un bloque sin el separador. `None` si está dañado.
fn decode(block: &[u8]) -> Option<(u8, Vec<u8>)> {
    let mut raw = Vec::with_capacity(block.len());
    let mut rest = block;
    while let Some((&run, tail)) = rest.split_first() {
        let length = usize::from(run).checked_sub(1)?;
        raw.extend_from_slice(tail.get(..length)?);
        rest = &tail[length..];
        if run != 0xff && !rest.is_empty() {
            raw.push(0);
        }
    }
    let (body, crc) = raw.split_last_chunk::<4>()?;
    let (&kind, payload) = body.split_first()?;
    (crc32fast::hash(body) == u32::from_le_bytes(*crc)).then(|| (kind, payload.to_vec()))
}

/// Separa los mensajes de un flujo de bytes. Los dañados se descartan.
#[derive(Default)]
pub struct Decoder {
    block: Vec<u8>,
    overflow: bool,
}

impl Decoder {
    pub fn push(&mut self, bytes: &[u8]) -> Vec<(u8, Vec<u8>)> {
        let mut messages = Vec::new();
        for &byte in bytes {
            if byte != 0 {
                self.overflow |= self.block.len() >= MAX_BLOCK;
                if !self.overflow {
                    self.block.push(byte);
                }
                continue;
            }
            if !self.overflow {
                messages.extend(decode(&self.block));
            }
            self.block.clear();
            self.overflow = false;
        }
        messages
    }
}

/// Une los fragmentos de vídeo. Si falta alguno, descarta esa imagen.
#[derive(Default)]
pub struct ImageAssembler {
    image: u16,
    next: u8,
    data: Vec<u8>,
}

impl ImageAssembler {
    pub fn push(&mut self, image: u16, part: u8, parts: u8, data: &[u8]) -> Option<Vec<u8>> {
        if part == 0 {
            self.image = image;
            self.next = 0;
            self.data.clear();
        }
        if image != self.image || part != self.next {
            self.next = u8::MAX; // no aceptar más hasta la siguiente imagen
            return None;
        }
        self.data.extend_from_slice(data);
        self.next += 1;
        (self.next == parts).then(|| std::mem::take(&mut self.data))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode_board(bytes: &[u8]) -> Vec<BoardMessage> {
        Decoder::default()
            .push(bytes)
            .iter()
            .filter_map(|(kind, payload)| BoardMessage::decode(*kind, payload))
            .collect()
    }

    fn video(length: usize, value: u8) -> BoardMessage {
        BoardMessage::Video {
            image: 256,
            part: 0,
            parts: 1,
            data: vec![value; length],
        }
    }

    #[test]
    fn ida_y_vuelta_de_todos_los_mensajes() {
        let mut messages = vec![
            BoardMessage::Hello(Hello {
                protocol: 1,
                firmware: [0, 1, 0],
                buttons: 4,
                wheels: 1,
                leds: 4,
                camera: true,
            }),
            BoardMessage::Input(Input::Button {
                index: 3,
                pressed: true,
            }),
            BoardMessage::Input(Input::Wheel {
                index: 0,
                position: 1000,
            }),
            BoardMessage::Pong,
            BoardMessage::Error {
                code: 2,
                text: "cámara".into(),
            },
        ];
        // Longitudes alrededor del bloque máximo de COBS (254), con y sin ceros
        for length in [0, 1, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 480] {
            messages.push(video(length, 0));
            messages.push(video(length, 7));
        }
        let bytes: Vec<u8> = messages.iter().flat_map(BoardMessage::encode).collect();
        assert_eq!(decode_board(&bytes), messages);
    }

    #[test]
    fn mensaje_fijado_para_el_firmware() {
        // Bytes calculados a mano: si cambian, el firmware deja de entenderse con la app
        let bytes = HostMessage::SetLed { index: 0, on: true }.encode();
        assert_eq!(&bytes[..4], [2, 0x82, 6, 1]);
        assert_eq!(bytes.last(), Some(&0));
        assert_eq!(bytes.iter().filter(|b| **b == 0).count(), 1);
    }

    #[test]
    fn se_recupera_tras_ruido_y_bytes_perdidos() {
        let pong = BoardMessage::Pong.encode();
        let mut damaged = video(100, 7).encode();
        damaged.remove(50);
        let bytes = [
            b"arranque\r\n\0".to_vec(),
            damaged,
            vec![9; 5000],
            vec![0],
            pong,
        ]
        .concat();
        assert_eq!(decode_board(&bytes), [BoardMessage::Pong]);
    }

    #[test]
    fn hello_acepta_campos_futuros() {
        let bytes = encode(0x01, &[1, 0, 2, 0, 4, 1, 4, 0, 99, 98]);
        assert!(matches!(decode_board(&bytes)[..], [BoardMessage::Hello(_)]));
    }

    #[test]
    fn une_la_imagen_y_descarta_las_incompletas() {
        let mut assembler = ImageAssembler::default();
        assert_eq!(assembler.push(1, 0, 2, b"ho"), None);
        assert_eq!(assembler.push(1, 1, 2, b"la"), Some(b"hola".to_vec()));
        // Falta el fragmento 1
        assert_eq!(assembler.push(2, 0, 3, b"a"), None);
        assert_eq!(assembler.push(2, 2, 3, b"c"), None);
        // Falta el principio
        assert_eq!(assembler.push(3, 1, 2, b"b"), None);
        assert_eq!(assembler.push(4, 0, 1, b"ok"), Some(b"ok".to_vec()));
    }
}
