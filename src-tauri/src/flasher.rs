//! Instala en la placa el firmware incluido en la app.

use std::{
    borrow::Cow,
    thread,
    time::{Duration, Instant},
};

use espflash::{
    connection::{Connection, ResetAfterOperation, ResetBeforeOperation},
    flasher::Flasher,
    image_format::Segment,
    target::{Chip, ProgressCallbacks},
};
use serialport::{FlowControl, SerialPortType};

/// Versión de `firmware/`. Se actualiza con `npm run firmware`.
pub const VERSION: [u8; 3] = [0, 1, 0];

/// Dirección en la memoria de la placa y contenido.
const PARTS: [(u32, &[u8]); 4] = [
    (0x1000, include_bytes!("../firmware/bootloader.bin")),
    (0x8000, include_bytes!("../firmware/partitions.bin")),
    (0xe000, include_bytes!("../firmware/boot_app0.bin")),
    (0x10000, include_bytes!("../firmware/firmware.bin")),
];

const START_BAUD: u32 = 115_200;
const BAUD: u32 = 460_800;
/// Lo que puede tardar la conexión en soltar el puerto.
const PORT_TIMEOUT: Duration = Duration::from_secs(5);

struct Progress<F> {
    done: usize,
    part: usize,
    total: usize,
    report: F,
}

impl<F: FnMut(u8)> ProgressCallbacks for Progress<F> {
    fn init(&mut self, _addr: u32, total: usize) {
        self.part = total.max(1);
    }

    fn update(&mut self, current: usize) {
        // Cada parte se mide en bloques comprimidos: se cuenta como fracción de la parte
        let index = self.done.min(PARTS.len() - 1);
        let before: usize = PARTS[..index].iter().map(|(_, data)| data.len()).sum();
        let now = PARTS[index].1.len() * current.min(self.part) / self.part;
        (self.report)(((before + now) * 100 / self.total) as u8);
    }

    fn verifying(&mut self) {}

    fn finish(&mut self, _skipped: bool) {
        self.done += 1;
    }
}

/// La conexión normal con la placa tiene que estar en pausa.
pub fn install(port: &str, report: impl FnMut(u8)) -> Result<(), String> {
    let usb = serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .find(|candidate| candidate.port_name == port)
        .and_then(|candidate| match candidate.port_type {
            SerialPortType::UsbPort(usb) => Some(usb),
            _ => None,
        })
        .ok_or(tr!(
            "La placa ya no está conectada",
            "The board is no longer connected"
        ))?;

    let limit = Instant::now() + PORT_TIMEOUT;
    let serial = loop {
        let result = serialport::new(port, START_BAUD)
            .flow_control(FlowControl::None)
            .open_native();
        match result {
            Ok(serial) => break serial,
            Err(error) if Instant::now() > limit => {
                return Err(tr!(
                    "No se puede abrir {port}: {error}",
                    "Could not open {port}: {error}"
                ));
            }
            Err(_) => thread::sleep(Duration::from_millis(200)),
        }
    };

    let connection = Connection::new(
        serial,
        usb,
        ResetAfterOperation::HardReset,
        ResetBeforeOperation::DefaultReset,
        START_BAUD,
    );
    let explain = |error: espflash::Error| {
        tr!(
            "No se pudo instalar: {error}. Prueba a mantener pulsado BOOT al empezar.",
            "Could not install: {error}. Try holding BOOT when it starts."
        )
    };
    let mut flasher =
        Flasher::connect(connection, true, true, false, None, Some(BAUD)).map_err(explain)?;
    // Antes de escribir nada
    if flasher.chip() != Chip::Esp32 {
        return Err(tr!(
            "El firmware es para ESP32, y esta placa es {}",
            "The firmware is for ESP32, and this board is {}",
            flasher.chip()
        ));
    }
    let segments = PARTS.map(|(addr, data)| Segment {
        addr,
        data: Cow::Borrowed(data),
    });
    let mut progress = Progress {
        done: 0,
        part: 1,
        total: PARTS.iter().map(|(_, data)| data.len()).sum(),
        report,
    };
    flasher
        .write_bins_to_flash(&segments, &mut progress)
        .map_err(explain)?;
    flasher.connection().reset().map_err(explain)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_firmware_incluido_es_el_del_codigo() {
        let [major, minor, patch] = VERSION;
        let source = include_str!("../../firmware/include/protocol.h");
        let version = format!("FIRMWARE_VERSION[3] = {{{major}, {minor}, {patch}}}");
        assert!(source.contains(&version), "falta actualizar VERSION");
        // main.cpp guarda esta marca dentro del programa
        let mark = format!("owldeck-firmware {major}.{minor}.{patch}\0");
        let image = PARTS[3].1;
        assert!(
            image
                .windows(mark.len())
                .any(|bytes| bytes == mark.as_bytes()),
            "falta ejecutar «npm run firmware»"
        );
        assert_eq!((image[0], PARTS[0].1[0]), (0xe9, 0xe9)); // imágenes de ESP32
    }
}
