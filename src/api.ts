import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Action, Config, Position, Profile } from "./config";

// Los tipos deben coincidir con los de src-tauri/src.

export interface AppState {
  version: string;
  simulator: boolean;
  status: DeviceStatus;
  config: Config;
  position: Position;
  warning: string | null;
  autostart: boolean;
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

export interface ImportedProfile {
  profile: Profile;
  skipped: string[];
}

export const appState = () => invoke<AppState>("app_state");
export const saveConfig = (config: Config) => invoke<void>("save_config", { config });
export const goTo = (position: Position) => invoke<void>("go_to", { ...position });
export const runActions = (actions: Action[]) => invoke<void>("run_actions", { actions });
export const setAutostart = (enabled: boolean) => invoke<void>("set_autostart", { enabled });
export const exportProfile = (id: string) => invoke<boolean>("export_profile", { id });
export const readProfile = () => invoke<ImportedProfile | null>("read_profile");
export const chooseFile = () => invoke<string | null>("choose_file");
export const simulateInput = (input: DeviceInput) => invoke<void>("simulate_input", { input });

/** Se suscribe a un evento de Rust. Devuelve la función para cancelar, válida al instante. */
export function on<T>(event: string, handler: (payload: T) => void): () => void {
  const pending = listen<T>(event, ({ payload }) => handler(payload));
  return () => void pending.then((unlisten) => unlisten());
}
