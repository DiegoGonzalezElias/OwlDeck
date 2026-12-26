//! Prueba 1 (temporal): recibe el vídeo de `firmware/spikes/video.cpp` por el puerto serie.

use std::{
    io::{ErrorKind, Read, Write},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use serialport::{SerialPort, SerialPortType};
use tauri::ipc::{Channel, Response};

/// Por encima de 500 000, el adaptador CH340 de la placa pierde bytes.
const BAUD: u32 = 500_000;
/// Identificador USB del CH340.
const CH340: (u16, u16) = (0x1a86, 0x7523);

const MAGIC: &[u8; 4] = b"OWLF";
/// Tamaño de `FrameHeader` en el firmware.
const HEADER: usize = 24;
/// Una longitud mayor solo puede venir de una cabecera dañada.
const MAX_IMAGE: usize = 100_000;

static STOP: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Default, Clone, PartialEq, Serialize)]
pub struct Stats {
    received: u32,
    damaged: u32,
    lost: u32,
}

/// Reconstruye las imágenes a partir de bytes sueltos y se recupera si alguna llega dañada.
#[derive(Default)]
struct FrameReader {
    buffer: Vec<u8>,
    last_seq: Option<u32>,
    stats: Stats,
}

impl FrameReader {
    fn push(&mut self, bytes: &[u8]) -> Vec<Vec<u8>> {
        self.buffer.extend_from_slice(bytes);
        let mut images = Vec::new();
        let mut at = 0;
        loop {
            let rest = &self.buffer[at..];
            let Some(start) = rest.windows(MAGIC.len()).position(|w| w == MAGIC) else {
                // El final puede ser el principio de una cabecera
                at += rest.len().saturating_sub(MAGIC.len() - 1);
                break;
            };
            at += start;
            let rest = &self.buffer[at..];
            if rest.len() < HEADER {
                break;
            }
            let field = |i: usize| u32::from_le_bytes(rest[i..i + 4].try_into().unwrap());
            let (seq, length, crc) = (field(4), field(8) as usize, field(12));
            if length <= MAX_IMAGE && rest.len() < HEADER + length {
                break;
            }
            if length > MAX_IMAGE || crc32fast::hash(&rest[HEADER..HEADER + length]) != crc {
                self.stats.damaged += 1;
                at += MAGIC.len(); // buscar la siguiente cabecera
                continue;
            }
            images.push(rest[HEADER..HEADER + length].to_vec());
            at += HEADER + length;
            self.stats.received += 1;
            if let Some(last) = self.last_seq {
                self.stats.lost += seq.saturating_sub(last + 1);
            }
            self.last_seq = Some(seq);
        }
        self.buffer.drain(..at);
        images
    }
}

fn open_board() -> Result<Box<dyn SerialPort>, String> {
    let ports = serialport::available_ports().map_err(|error| error.to_string())?;
    let name = ports
        .into_iter()
        .find(|port| matches!(&port.port_type, SerialPortType::UsbPort(usb) if (usb.vid, usb.pid) == CH340))
        .ok_or("No encuentro la placa. ¿Está conectada por USB?")?
        .port_name;
    let mut port = serialport::new(&name, BAUD)
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|error| format!("No puedo abrir {name}: {error}. ¿Lo usa otro programa?"))?;

    // Reiniciar la placa (RTS con DTR suelto) para partir de un estado conocido
    let reset = |port: &mut Box<dyn SerialPort>| {
        port.write_data_terminal_ready(false)?;
        port.write_request_to_send(true)?;
        thread::sleep(Duration::from_millis(100));
        port.write_request_to_send(false)
    };
    reset(&mut port).map_err(|error| error.to_string())?;
    Ok(port)
}

/// Envía cada imagen JPEG por `frames` hasta que se llame a `spike_video_stop`.
#[tauri::command(async)]
pub fn spike_video(gray: bool, frames: Channel<Response>) -> Result<Stats, String> {
    STOP.store(false, Ordering::Relaxed);
    // Con más calidad, las imágenes no caben en el puerto serie y bajan los fps
    let quality = if gray { 30 } else { 45 };
    let mut port = open_board()?;
    let mut reader = FrameReader::default();
    let mut chunk = [0; 4096];
    let mut last_image = Instant::now();
    let mut configured = false;

    while !STOP.load(Ordering::Relaxed) {
        let read = match port.read(&mut chunk) {
            Ok(read) => read,
            Err(error) if error.kind() == ErrorKind::TimedOut => 0,
            Err(error) => return Err(format!("Se ha perdido la conexión con la placa: {error}")),
        };
        for image in reader.push(&chunk[..read]) {
            last_image = Instant::now();
            if !configured {
                // La primera imagen indica que la placa ya ha arrancado y escucha
                configured = true;
                port.write_all(format!("\nC {} 2 {quality} {BAUD}\n", u8::from(gray)).as_bytes())
                    .map_err(|error| error.to_string())?;
                continue;
            }
            frames
                .send(Response::new(image))
                .map_err(|error| error.to_string())?;
        }
        if last_image.elapsed() > Duration::from_secs(6) {
            return Err("La placa no envía vídeo. ¿Tiene cargado el firmware de vídeo?".into());
        }
    }
    Ok(reader.stats)
}

#[tauri::command]
pub fn spike_video_stop() {
    STOP.store(true, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(seq: u32, image: &[u8]) -> Vec<u8> {
        let mut bytes = MAGIC.to_vec();
        for field in [seq, image.len() as u32, crc32fast::hash(image)] {
            bytes.extend(field.to_le_bytes());
        }
        bytes.resize(HEADER, 0);
        bytes.extend(image);
        bytes
    }

    #[test]
    fn reconstruye_imagenes_que_llegan_byte_a_byte() {
        let mut reader = FrameReader::default();
        let mut bytes = b"texto de arranque OWL".to_vec();
        bytes.extend(frame(7, b"uno"));
        bytes.extend(frame(8, b"dos"));
        let images: Vec<_> = bytes.iter().flat_map(|&b| reader.push(&[b])).collect();
        assert_eq!(images, [b"uno", b"dos"]);
        assert_eq!(
            reader.stats,
            Stats {
                received: 2,
                damaged: 0,
                lost: 0
            }
        );
        assert!(reader.buffer.len() < MAGIC.len());
    }

    #[test]
    fn descarta_la_danada_y_sigue_con_la_siguiente() {
        let mut reader = FrameReader::default();
        let mut damaged = frame(2, b"imagen dos");
        damaged.remove(HEADER + 3); // un byte perdido, como a 921 600 baudios
        let bytes = [frame(1, b"uno"), damaged, frame(3, b"tres")].concat();
        assert_eq!(reader.push(&bytes), [b"uno".to_vec(), b"tres".to_vec()]);
        assert_eq!(
            reader.stats,
            Stats {
                received: 2,
                damaged: 1,
                lost: 1
            }
        );
    }

    #[test]
    fn una_longitud_absurda_no_bloquea_la_lectura() {
        let mut reader = FrameReader::default();
        let mut broken = frame(1, b"x");
        broken[8..12].copy_from_slice(&u32::MAX.to_le_bytes());
        broken.extend(frame(2, b"bien"));
        assert_eq!(reader.push(&broken), [b"bien"]);
    }
}
