# Prueba 2: gestos con MediaPipe

**Estado:** en curso. Funciona en Windows con una webcam real. Falta Ubuntu (WebKitGTK).

La pantalla de esta prueba era temporal: está en el commit `d4b8784`.

## Resultados en Windows

26-12-2026, versión compilada, Ryzen 9 5900XT y GTX 1050 Ti, `@mediapipe/tasks-vision` 1.5.0.
Cámara **simulada** a 30 fps con una foto fija de una mano, procesada con la CPU. Tramos de 10 s:

| Ventana    | fps  | ms por fotograma | Pausa más larga |
| ---------- | ---- | ---------------- | --------------- |
| Visible    | 30,0 | 21,5             | 53 ms           |
| Minimizada | 30,0 | 22,1             | 53 ms           |
| Oculta     | 30,0 | 22,4             | 53 ms           |

Con otro vídeo simulado, distinto en cada fotograma, se comprobó que minimizada y oculta siguen
llegando imágenes nuevas.

Con una webcam real (Trust USB Camera), la prueba manual del 26-12-2026 funcionó bien. No se anotaron
las cifras ni el resultado de cada gesto.

## Conclusiones provisionales

- **MediaPipe sirve en WebView2**, también con la ventana oculta 10 s. Falta probar periodos largos.
- **CPU por defecto.** Con la gráfica tarda menos (5-9 ms, medido sin mano en la imagen), pero falló
  con una de las dos fotos de prueba: no reconoció una victoria que la CPU da con un 91-94 %. Son solo
  dos fotos y una gráfica; hay que repetirlo con la webcam.
- **Métricas de Google.** MediaPipe no envía imágenes, pero sí métricas de uso a
  `odml.pa.googleapis.com`, y no hemos encontrado una opción para desactivarlo. Se bloquea con
  `connect-src` en la CSP: en `tauri.conf.json` para la app compilada y en `vite.config.ts` para
  desarrollo. No añadir ese dominio.
- **Una medición anómala.** En una ejecución con la gráfica, reprocesando fotogramas repetidos a unos
  100 fps, hubo una pausa de 3,4 s al minimizar. No se repitió tras procesar solo fotogramas nuevos.

## Pendiente

- [x] Webcam real: prueba manual.
- [ ] Webcam real: anotar cifras con CPU y con gráfica, a distintas distancias y con poca luz.
- [ ] Ventana oculta durante varios minutos.
- [ ] Ubuntu LTS con WebKitGTK.
