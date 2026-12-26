//! Qué aplicación está en primer plano.

/// Nombre del ejecutable, como `code.exe`. `None` si no se puede saber.
#[cfg(windows)]
pub fn active_app() -> Option<String> {
    use windows::{
        Win32::{
            Foundation::CloseHandle,
            System::Threading::{
                OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
                QueryFullProcessImageNameW,
            },
            UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
        },
        core::PWSTR,
    };
    let mut buffer = [0u16; 1024];
    let mut length = buffer.len() as u32;
    // SAFETY: el búfer vive toda la llamada y `length` es su tamaño; el proceso se cierra siempre.
    unsafe {
        let mut id = 0;
        GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut id));
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).ok()?;
        let result = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(process);
        result.ok()?;
    }
    let path = String::from_utf16_lossy(&buffer[..length as usize]);
    Some(path.rsplit('\\').next()?.to_lowercase())
}

/// Clase de la ventana, como `code`. Solo en X11: Wayland no deja consultarlo.
#[cfg(not(windows))]
pub fn active_app() -> Option<String> {
    let xprop = |arguments: &[&str]| {
        let output = std::process::Command::new("xprop")
            .args(arguments)
            .output()
            .ok()?;
        String::from_utf8(output.stdout).ok()
    };
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        return None;
    }
    // _NET_ACTIVE_WINDOW(WINDOW): window id # 0x3a00007
    let root = xprop(&["-root", "_NET_ACTIVE_WINDOW"])?;
    let window = root.split_whitespace().last()?;
    // WM_CLASS(STRING) = "code", "Code"
    let class = xprop(&["-id", window, "WM_CLASS"])?;
    class.split('"').nth(1).map(str::to_lowercase)
}
