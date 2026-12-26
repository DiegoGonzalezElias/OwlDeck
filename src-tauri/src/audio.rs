//! Volumen del sistema.

#[cfg(windows)]
mod system {
    use windows::Win32::{
        Media::Audio::{
            Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator, eConsole,
            eRender,
        },
        System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
    };

    fn output() -> windows::core::Result<IAudioEndpointVolume> {
        // SAFETY: COM se inicia en este hilo antes de usarlo. Repetirlo no hace nada, y se queda
        // iniciado mientras viva el hilo.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            devices
                .GetDefaultAudioEndpoint(eRender, eConsole)?
                .Activate(CLSCTX_ALL, None)
        }
    }

    pub fn volume() -> Result<f32, String> {
        // SAFETY: interfaz COM válida, recién obtenida.
        output()
            .and_then(|device| unsafe { device.GetMasterVolumeLevelScalar() })
            .map_err(|error| error.message())
    }

    pub fn set_volume(volume: f32) -> Result<(), String> {
        // SAFETY: interfaz COM válida; el contexto nulo está permitido.
        output()
            .and_then(|device| unsafe {
                device.SetMasterVolumeLevelScalar(volume, std::ptr::null())
            })
            .map_err(|error| error.message())
    }
}

#[cfg(not(windows))]
mod system {
    use std::process::Command;

    const OUTPUT: &str = "@DEFAULT_AUDIO_SINK@";

    /// `wpctl` viene con WirePlumber, el gestor de sonido de Ubuntu desde la 22.10.
    fn wpctl(arguments: &[&str]) -> Result<String, String> {
        let output = Command::new("wpctl")
            .args(arguments)
            .output()
            .map_err(|error| format!("No se pudo ejecutar wpctl: {error}"))?;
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
            .ok_or(format!("Respuesta inesperada de wpctl: {text}"))
    }

    pub fn set_volume(volume: f32) -> Result<(), String> {
        wpctl(&["set-volume", OUTPUT, &format!("{volume:.3}")]).map(drop)
    }
}

pub fn set_volume(volume: f32) -> Result<(), String> {
    if crate::actions::dry_run() {
        println!("VOLUMEN {volume:.2}");
        return Ok(());
    }
    system::set_volume(volume.clamp(0.0, 1.0))
        .map_err(|error| format!("No se pudo cambiar el volumen: {error}"))
}

pub fn change_volume(percent: i32) -> Result<(), String> {
    let volume =
        system::volume().map_err(|error| format!("No se pudo leer el volumen: {error}"))?;
    set_volume(volume + percent as f32 / 100.0)
}
