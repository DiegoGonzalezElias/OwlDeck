// Compila el firmware y copia lo que instala la app en src-tauri/firmware.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const pio = process.env.PIO ?? "pio";
execFileSync(pio, ["run", "-d", "firmware"], { stdio: "inherit" });

const build = "firmware/.pio/build/deck";
const core = process.env.PLATFORMIO_CORE_DIR ?? join(homedir(), ".platformio");
const target = "src-tauri/firmware";
mkdirSync(target, { recursive: true });
for (const name of ["bootloader.bin", "partitions.bin", "firmware.bin"]) {
  copyFileSync(join(build, name), join(target, name));
}
copyFileSync(
  join(core, "packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin"),
  join(target, "boot_app0.bin"),
);
console.log(`Copiado en ${target}`);
