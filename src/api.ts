import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// Los tipos deben coincidir con los de src-tauri/src.

export interface AppInfo {
  name: string;
  version: string;
  simulator: boolean;
}

export interface Hello {
  protocol: number;
  firmware: [number, number, number];
  buttons: number;
  wheels: number;
  leds: number;
  camera: boolean;
}

export type DeviceStatus =
  | { state: "searching" }
  | { state: "connected"; port: string; hello: Hello }
  | { state: "incompatible"; port: string; protocol: number }
  | { state: "blocked"; port: string; reason: string };

export type DeviceInput =
  | { kind: "button"; index: number; pressed: boolean }
  | { kind: "wheel"; index: number; position: number };

export const appInfo = () => invoke<AppInfo>("app_info");
export const deviceStatus = () => invoke<DeviceStatus>("device_status");
export const setLed = (index: number, on: boolean) => invoke<void>("set_led", { index, on });
export const simulateInput = (input: DeviceInput) => invoke<void>("simulate_input", { input });

/** Se suscribe a un evento de Rust. Devuelve la función para cancelar, válida al instante. */
export function on<T>(event: string, handler: (payload: T) => void): () => void {
  const pending = listen<T>(event, ({ payload }) => handler(payload));
  return () => void pending.then((unlisten) => unlisten());
}
