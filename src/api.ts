import { invoke, type Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Action, Config, Position, Profile } from "./config";
import type { Language } from "./i18n";

// Los tipos deben coincidir con los de src-tauri/src.

export interface AppState {
  version: string;
  simulator: boolean;
  status: DeviceStatus;
  config: Config;
  live: Live;
  hasObsPassword: boolean;
  hasHomeAssistantToken: boolean;
  /** En Wayland no se puede saber qué aplicación está activa. */
  canDetectApps: boolean;
  bundledFirmware: [number, number, number];
  systemLanguage: Language;
  warning: string | null;
  autostart: boolean;
}

/** Lo que cambia mientras se usa el deck. Llega con el evento `live`. */
export interface Live {
  position: Position;
  /** Vacío sin placa. */
  leds: boolean[];
  /** Botones de la página en su segundo estado. */
  alternated: string[];
  external: { microphoneMuted: boolean | null; obs: ObsState };
}

export interface ObsState {
  connection: "off" | "connecting" | "connected" | "wrongPassword";
  scene: string;
  scenes: string[];
  inputs: string[];
  muted: string[];
  recording: boolean;
  streaming: boolean;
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

export interface Field {
  key: string;
  label: string;
  default: string;
  secret: boolean;
}

export interface Plugin {
  manifest: {
    id: string;
    name: string;
    description: string;
    hosts: string[];
    settings: Field[];
    actions: { id: string; name: string; fields: Field[] }[];
  };
  fingerprint: string;
  savedSecrets: string[];
}

export interface InstalledPlugins {
  plugins: Plugin[];
  errors: string[];
}

export interface ImportedProfile {
  profile: Profile;
  skipped: string[];
}

export const appState = () => invoke<AppState>("app_state");
export const saveConfig = (config: Config) => invoke<void>("save_config", { config });
export const goTo = (position: Position) => invoke<void>("go_to", { ...position });
export const runActions = (actions: Action[]) => invoke<void>("run_actions", { actions });
export const setObsPassword = (password: string) => invoke<void>("set_obs_password", { password });
export const sendGesture = (id: string) => invoke<void>("gesture", { id });
export const pinch = (steps: number) => invoke<void>("pinch", { steps });
/** Avisa con los LEDs de que se espera un gesto. */
export const gestureArmed = (armed: boolean) => invoke<void>("gesture_armed", { armed });
export const cameraActive = (active: boolean) => invoke<void>("camera_active", { active });
export const startBoardCamera = (images: Channel<ArrayBuffer>) =>
  invoke<void>("start_board_camera", { images });
export const stopBoardCamera = () => invoke<void>("stop_board_camera");
export const setSecret = (name: string, value: string) =>
  invoke<void>("set_secret", { name, value });
export const installedPlugins = () => invoke<InstalledPlugins>("plugins");
export const openPluginsFolder = () => invoke<void>("open_plugins_folder");
export const usbPorts = () => invoke<{ port: string; name: string }[]>("usb_ports");
export const installFirmware = (port: string, progress: Channel<number>) =>
  invoke<void>("install_firmware", { port, progress });
export const recentApps = () => invoke<string[]>("recent_apps");
export const setAutostart = (enabled: boolean) => invoke<void>("set_autostart", { enabled });
export const exportProfile = (id: string) => invoke<boolean>("export_profile", { id });
export const readProfile = () => invoke<ImportedProfile | null>("read_profile");
export const logError = (text: string) => invoke<void>("log_error", { text });
export const exportLog = () => invoke<boolean>("export_log");
export const chooseFile = () => invoke<string | null>("choose_file");
export const simulateInput = (input: DeviceInput) => invoke<void>("simulate_input", { input });

/** Se suscribe a un evento de Rust. Devuelve la función para cancelar, válida al instante. */
export function on<T>(event: string, handler: (payload: T) => void): () => void {
  const pending = listen<T>(event, ({ payload }) => handler(payload));
  return () => void pending.then((unlisten) => unlisten());
}
