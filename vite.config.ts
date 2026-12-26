import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // La CSP no admite fuentes incrustadas
  build: { assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
  clearScreen: false, // no ocultar los errores de Rust
  server: {
    port: 1420, // el mismo que devUrl en tauri.conf.json
    strictPort: true,
    // MediaPipe envía métricas de uso a Google y no permite desactivarlo. Al limitar las conexiones,
    // el navegador las bloquea. En la app compilada lo hace la CSP de tauri.conf.json.
    headers: {
      "Content-Security-Policy": "connect-src 'self' ws://localhost:1420 ipc: http://ipc.localhost",
    },
    watch: { ignored: ["**/src-tauri/**", "**/firmware/**"] },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
