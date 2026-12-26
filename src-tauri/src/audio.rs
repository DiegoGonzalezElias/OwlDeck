//! Volumen del sistema y silencio del micrófono.

#[cfg(windows)]
mod system {
    use windows::Win32::{
        Media::Audio::{
            EDataFlow, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator,
            eCapture, eConsole, eRender,
        },
        System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
    };

    fn with_device<T>(
        flow: EDataFlow,
        action: impl FnOnce(&IAudioEndpointVolume) -> windows::core::Result<T>,
    ) -> Result<T, String> {
        // SAFETY: COM se inicia en este hilo antes de usarlo. Repetirlo no hace nada, y se queda
        // iniciado mientras viva el hilo.
        let device = unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .and_then(|devices: IMMDeviceEnumerator| {
                    devices.GetDefaultAudioEndpoint(flow, eConsole)
                })
                .and_then(|device| device.Activate(CLSCTX_ALL, None))
        };
        device
            .and_then(|device| action(&device))
            .map_err(|error| error.message())
    }

    // SAFETY, en todas: interfaz COM válida, recién obtenida; el contexto nulo está permitido.

    pub fn volume() -> Result<f32, String> {
        with_device(eRender, |device| unsafe {
            device.GetMasterVolumeLevelScalar()
        })
    }

    pub fn set_volume(volume: f32) -> Result<(), String> {
        with_device(eRender, |device| unsafe {
            device.SetMasterVolumeLevelScalar(volume, std::ptr::null())
        })
    }

    pub fn microphone_muted() -> Result<bool, String> {
        with_device(eCapture, |device| unsafe { device.GetMute() }).map(|muted| muted.as_bool())
    }

    pub fn mute_microphone(muted: bool) -> Result<(), String> {
        with_device(eCapture, |device| unsafe {
            device.SetMute(muted, std::ptr::null())
        })
    }
}

#[cfg(not(windows))]
mod system {
    use std::process::Command;

    const OUTPUT: &str = "@DEFAULT_AUDIO_SINK@";
    const MICROPHONE: &str = "@DEFAULT_AUDIO_SOURCE@";

    /// `wpctl` viene con WirePlumber, el gestor de sonido de Ubuntu desde la 22.10.
    fn wpctl(arguments: &[&str]) -> Result<String, String> {
        let output = Command::new("wpctl")
            .args(arguments)
            .output()
            .map_err(|error| {
                tr!(
                    "No se pudo ejecutar wpctl: {error}",
                    "Could not run wpctl: {error}"
                )
            })?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().into());
        }
        Ok(String::from_utf8_lossy(&output.stdout).into())
    }

    pub fn volume() -> Result<f32, String> {
        let text = wpctl(&["get-volume", OUTPUT])?; // "Volume: 0.45 [MUTED]"
        text.split_whitespace()
            .nth(1)
            .and_then(|value| value.parse().ok())
            .ok_or(tr!(
                "Respuesta inesperada de wpctl: {text}",
                "Unexpected response from wpctl: {text}"
            ))
    }

    pub fn set_volume(volume: f32) -> Result<(), String> {
        wpctl(&["set-volume", OUTPUT, &format!("{volume:.3}")]).map(drop)
    }

    pub fn microphone_muted() -> Result<bool, String> {
        wpctl(&["get-volume", MICROPHONE]).map(|text| text.contains("MUTED"))
    }

    pub fn mute_microphone(muted: bool) -> Result<(), String> {
        wpctl(&["set-mute", MICROPHONE, if muted { "1" } else { "0" }]).map(drop)
    }
}

pub fn set_volume(volume: f32) -> Result<(), String> {
    if crate::actions::dry_run() {
        println!("VOLUMEN {volume:.2}");
        return Ok(());
    }
    system::set_volume(volume.clamp(0.0, 1.0)).map_err(|error| {
        tr!(
            "No se pudo cambiar el volumen: {error}",
            "Could not change the volume: {error}"
        )
    })
}

pub fn change_volume(percent: i32) -> Result<(), String> {
    let volume = system::volume().map_err(|error| {
        tr!(
            "No se pudo leer el volumen: {error}",
            "Could not read the volume: {error}"
        )
    })?;
    set_volume(volume + percent as f32 / 100.0)
}

/// `None` si no hay micrófono.
pub fn microphone_muted() -> Option<bool> {
    system::microphone_muted().ok()
}

/// Devuelve cómo ha quedado.
pub fn toggle_microphone() -> Result<bool, String> {
    let toggle = || {
        let muted = !system::microphone_muted()?;
        system::mute_microphone(muted)?;
        Ok(muted)
    };
    toggle().map_err(|error: String| {
        tr!(
            "No se pudo silenciar el micrófono: {error}",
            "Could not mute the microphone: {error}"
        )
    })
}
