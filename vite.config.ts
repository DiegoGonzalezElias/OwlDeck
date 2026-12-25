import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  clearScreen: false, // no ocultar los errores de Rust
  server: {
    port: 1420, // el mismo que devUrl en tauri.conf.json
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/firmware/**"] },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
