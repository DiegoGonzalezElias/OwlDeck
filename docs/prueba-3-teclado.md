# Prueba 3: simulación de teclado

**Estado:** en curso. Funciona en Windows. Falta Ubuntu LTS con GNOME sobre Wayland.

Código: `src-tauri/src/keyboard.rs`. Pantalla temporal: `src/spikes/KeyboardSpike.tsx`.

## Resultados en Windows

26-12-2026, Windows 11, distribución de teclado española, `enigo` 0.6.1.

| Qué                                              | Dónde se comprobó                   | Resultado |
| ------------------------------------------------ | ----------------------------------- | --------- |
| F13 a F24                                        | App compilada y otra aplicación     | Bien      |
| Ctrl+Mayús+F13                                   | App compilada y otra aplicación     | Bien      |
| Ctrl+Alt+F24                                     | App compilada                       | Bien      |
| `ñ`, tildes, `¿¡€ç@#\` y emoji                   | App compilada y otra aplicación     | Bien      |
| Texto de 1147 caracteres                         | Otra aplicación                     | Intacto   |
| Subir y bajar volumen, silencio                  | Volumen real de Windows             | Bien      |
| Reproducir/pausa, siguiente, anterior            | Sin comprobar                       | Pendiente |

"Otra aplicación" es una ventana de WinForms hecha para la prueba.

## Conclusiones

- **`enigo` sirve en Windows**, con el rodeo del punto siguiente.
- **`Enigo::text` duplica los saltos de línea y tabuladores**: envía la tecla y también el carácter.
  `send_text` los separa y los envía solo como teclas.
- **`is_focused` de Tauri no sirve para saber si OwlDeck está delante**: da falso cuando el foco lo
  tiene WebView2. En Windows se compara con `GetForegroundWindow`.
- **Las teclas van a la ventana activa**, sea cual sea. Las acciones de OwlDeck deben tenerlo en cuenta.
- **Limitación de Windows:** una app sin permisos de administrador no puede enviar teclas a otra que sí
  los tiene. Está documentado por Microsoft (UIPI); aquí no se ha probado.

## Pendiente

- [ ] Reproducir/pausa, siguiente y anterior con un reproductor abierto.
- [ ] Aplicaciones de uso real: OBS, juegos, editor.
- [ ] Ubuntu LTS con GNOME sobre Wayland. `enigo` usa X11 por defecto, así que ahí se evaluará `uinput`.
