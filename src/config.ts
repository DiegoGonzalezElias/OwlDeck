// Debe coincidir con src-tauri/src/config.rs y actions.rs.

export type Action =
  | { type: "hotkey"; keys: string[] }
  | { type: "media"; key: MediaKey }
  | { type: "text"; text: string }
  | { type: "open"; target: string; arguments: string }
  | { type: "volume"; change: number }
  | { type: "delay"; ms: number };

export type MediaKey =
  "playPause" | "next" | "previous" | "stop" | "mute" | "volumeUp" | "volumeDown";

export type Led = { type: "pressed" } | { type: "on" } | { type: "off" };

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
}

export interface Settings {
  closeToTray: boolean;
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
  }
}

export function findPage(config: Config, position: Position): Page {
  const profile = config.profiles.find(({ id }) => id === position.profile) ?? config.profiles[0];
  return profile.pages.find(({ id }) => id === position.page) ?? profile.pages[0];
}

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

/** Todas las acciones de un perfil, para revisarlo antes de importarlo. */
export function allActions(profile: Profile): Action[] {
  return profile.pages.flatMap((page) =>
    Object.values(page.controls).flatMap((control) => [
      ...control.press,
      ...control.double,
      ...control.long,
      ...(control.wheel.type === "steps" ? [...control.wheel.up, ...control.wheel.down] : []),
    ]),
  );
}

/** Copia con identificadores nuevos, para que no choque con los perfiles que ya hay. */
export function withNewIds(profile: Profile): Profile {
  return {
    ...profile,
    id: crypto.randomUUID(),
    pages: profile.pages.map((page) => ({ ...page, id: crypto.randomUUID() })),
  };
}
