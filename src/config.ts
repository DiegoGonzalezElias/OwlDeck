// Debe coincidir con src-tauri/src/config.rs y actions.rs.
import type { Language } from "./i18n";

export type Action =
  | { type: "hotkey"; keys: string[] }
  | { type: "media"; key: MediaKey }
  | { type: "text"; text: string }
  | { type: "open"; target: string; arguments: string }
  | { type: "volume"; change: number }
  | { type: "delay"; ms: number }
  | { type: "page"; id: string }
  | { type: "back" }
  | { type: "profile"; id: string }
  | { type: "toggleMicrophone" }
  | { type: "obs"; request: ObsCommand }
  | {
      type: "http";
      method: string;
      url: string;
      headers: Record<string, string>;
      body: string;
    }
  | { type: "homeAssistant"; service: string; entity: string }
  | { type: "plugin"; plugin: string; action: string; values: Record<string, string> };

export type ObsCommand =
  | { command: "scene"; name: string }
  | { command: "toggleRecord" }
  | { command: "toggleStream" }
  | { command: "toggleMute"; input: string };

export type MediaKey =
  "playPause" | "next" | "previous" | "stop" | "mute" | "volumeUp" | "volumeDown";

export type Led =
  | { type: "pressed" }
  | { type: "on" }
  | { type: "off" }
  | { type: "alternate" }
  | { type: "microphoneMuted" }
  | { type: "obsScene"; name: string }
  | { type: "obsRecording" }
  | { type: "obsStreaming" }
  | { type: "obsMuted"; input: string };

export type Wheel =
  { type: "none" } | { type: "volume" } | { type: "steps"; up: Action[]; down: Action[] };

export interface Control {
  label: string;
  icon: string;
  press: Action[];
  double: Action[];
  long: Action[];
  led: Led;
  wheel: Wheel;
  /** Segundo estado de un botón: cada pulsación simple pasa de uno a otro. */
  alternate: Alternate | null;
}

/** Si el nombre o el icono están vacíos, son los del primer estado. */
export interface Alternate {
  label: string;
  icon: string;
  press: Action[];
}

export interface Page {
  id: string;
  name: string;
  controls: Record<string, Control>;
}

export interface Profile {
  id: string;
  name: string;
  pages: Page[];
  /** Aplicaciones que activan este perfil. */
  apps: string[];
  /** Lo que hace cada gesto, en cualquier página. `Victory+0`: con el botón 0 pulsado. */
  gestures: Record<string, Control>;
}

export interface GestureSettings {
  /** Cámara encendida. */
  enabled: boolean;
  source: "webcam" | "board";
  /** Vacío, la predeterminada. */
  webcam: string;
  minScore: number;
  holdMs: number;
  cooldownMs: number;
  activation: "none" | "gesture" | "button";
  activationGesture: string;
  activationButton: number;
}

export interface ObsSettings {
  enabled: boolean;
  host: string;
  port: number;
}

export interface Settings {
  closeToTray: boolean;
  setupDone: boolean;
  obs: ObsSettings;
  gestures: GestureSettings;
  /** Dirección; vacía si no se usa. */
  homeAssistant: string;
  plugins: Record<string, { approved: string; values: Record<string, string> }>;
  customGestures: CustomGesture[];
  language: "system" | Language;
  theme: "system" | "dark" | "light";
  /** Vacío, el del tema. */
  accent: string;
}

export interface CustomGesture {
  id: string;
  name: string;
  /** Formas de la mano, como las da `shape`. */
  samples: number[][];
}

export interface Config {
  version: number;
  profiles: Profile[];
  settings: Settings;
}

/** Perfil y página activos. */
export interface Position {
  profile: string;
  page: string;
}

export const EMPTY_CONTROL: Control = {
  label: "",
  icon: "",
  press: [],
  double: [],
  long: [],
  led: { type: "pressed" },
  wheel: { type: "none" },
  alternate: null,
};

export function newAction(type: Action["type"]): Action {
  switch (type) {
    case "hotkey":
      return { type, keys: [] };
    case "media":
      return { type, key: "playPause" };
    case "text":
      return { type, text: "" };
    case "open":
      return { type, target: "", arguments: "" };
    case "volume":
      return { type, change: 5 };
    case "delay":
      return { type, ms: 500 };
    case "page":
    case "profile":
      return { type, id: "" };
    case "back":
    case "toggleMicrophone":
      return { type };
    case "obs":
      return { type, request: newObsCommand("scene") };
    case "http":
      return { type, method: "POST", url: "", headers: {}, body: "" };
    case "homeAssistant":
      return { type, service: "light.toggle", entity: "" };
    case "plugin":
      return { type, plugin: "", action: "", values: {} };
  }
}

export function newObsCommand(command: ObsCommand["command"]): ObsCommand {
  if (command === "scene") return { command, name: "" };
  if (command === "toggleMute") return { command, input: "" };
  return { command };
}

export function newLed(type: Led["type"]): Led {
  if (type === "obsScene") return { type, name: "" };
  if (type === "obsMuted") return { type, input: "" };
  return { type };
}

export const newPage = (name: string): Page => ({ id: crypto.randomUUID(), name, controls: {} });

export const findProfile = (config: Config, position: Position): Profile =>
  config.profiles.find(({ id }) => id === position.profile) ?? config.profiles[0];

export function findPage(config: Config, position: Position): Page {
  const profile = findProfile(config, position);
  return profile.pages.find(({ id }) => id === position.page) ?? profile.pages[0];
}

/** Sustituye un perfil por otro con el mismo identificador. */
export const updateProfile = (config: Config, profile: Profile): Config => ({
  ...config,
  profiles: config.profiles.map((old) => (old.id === profile.id ? profile : old)),
});

export function updateControl(
  config: Config,
  position: Position,
  key: string,
  control: Control,
): Config {
  return {
    ...config,
    profiles: config.profiles.map((profile) =>
      profile.id !== position.profile
        ? profile
        : {
            ...profile,
            pages: profile.pages.map((page) =>
              page.id !== position.page
                ? page
                : { ...page, controls: { ...page.controls, [key]: control } },
            ),
          },
    ),
  };
}

/** Cambia de sitio dos controles de la página o, con `copy`, copia el primero en el segundo. */
export function moveControl(
  config: Config,
  position: Position,
  from: string,
  to: string,
  copy: boolean,
): Config {
  const { controls } = findPage(config, position);
  const source = controls[from] ?? EMPTY_CONTROL;
  const target = controls[to] ?? EMPTY_CONTROL;
  const next = updateControl(config, position, to, source);
  return copy ? next : updateControl(next, position, from, target);
}

/** Todas las acciones de un perfil, para revisarlo antes de importarlo. */
export function allActions(profile: Profile): Action[] {
  return [...profile.pages.map((page) => page.controls), profile.gestures]
    .flatMap((controls) => Object.values(controls))
    .flatMap((control) => [
      ...control.press,
      ...control.double,
      ...control.long,
      ...(control.alternate?.press ?? []),
      ...(control.wheel.type === "steps" ? [...control.wheel.up, ...control.wheel.down] : []),
    ]);
}

/** Copia con identificadores nuevos, para que no choque con los perfiles que ya hay. */
export function withNewIds(profile: Profile): Profile {
  const ids = new Map(profile.pages.map((page) => [page.id, crypto.randomUUID() as string]));
  const remap = (actions: Action[]) =>
    actions.map((action) =>
      action.type === "page" ? { ...action, id: ids.get(action.id) ?? "" } : action,
    );
  const remapAll = (controls: Record<string, Control>) =>
    Object.fromEntries(
      Object.entries(controls).map(([key, control]) => [
        key,
        {
          ...control,
          press: remap(control.press),
          double: remap(control.double),
          long: remap(control.long),
          alternate: control.alternate && {
            ...control.alternate,
            press: remap(control.alternate.press),
          },
          wheel:
            control.wheel.type === "steps"
              ? {
                  ...control.wheel,
                  up: remap(control.wheel.up),
                  down: remap(control.wheel.down),
                }
              : control.wheel,
        },
      ]),
    );
  return {
    ...profile,
    id: crypto.randomUUID(),
    pages: profile.pages.map((page) => ({
      ...page,
      id: ids.get(page.id)!,
      controls: remapAll(page.controls),
    })),
    gestures: remapAll(profile.gestures),
  };
}
