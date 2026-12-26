import type { Action, Profile } from "./config";
import { t } from "./i18n";

const keyNames = (): Record<string, string> => ({
  Control: "Ctrl",
  Shift: t.keys.shift,
  Meta: "Win",
  Space: t.keys.space,
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
});

export const keysText = (keys: string[]) =>
  keys.map((key) => keyNames()[key] ?? (key.length === 1 ? key.toUpperCase() : key)).join(" + ");

/** Resumen de una acción en una línea. */
export function describe(action: Action, profiles: Profile[] = []): string {
  const name = t.actions.types[action.type];
  switch (action.type) {
    case "hotkey":
      return keysText(action.keys) || name;
    case "media":
      return t.actions.mediaKeys[action.key];
    case "text":
      return `${name}: «${action.text}»`;
    case "open":
      return `${name}: ${[action.target, action.arguments].filter(Boolean).join(" ")}`;
    case "volume":
      return `${name}: ${action.change > 0 ? "+" : ""}${action.change}`;
    case "delay":
      return `${name}: ${action.ms} ms`;
    case "page": {
      const page = profiles.flatMap(({ pages }) => pages).find(({ id }) => id === action.id);
      return `${name}: ${page?.name ?? "?"}`;
    }
    case "profile":
      return `${name}: ${profiles.find(({ id }) => id === action.id)?.name ?? "?"}`;
    case "back":
    case "toggleMicrophone":
      return name;
    case "http":
      return `${action.method} ${action.url}`;
    case "homeAssistant":
      return `${name}: ${action.service} ${action.entity}`;
    case "plugin":
      return `${name}: ${action.plugin} · ${action.action}`;
    case "obs": {
      const { request } = action;
      const detail =
        request.command === "scene"
          ? request.name
          : request.command === "toggleMute"
            ? request.input
            : "";
      return `OBS · ${t.obs.commands[request.command]}${detail && `: ${detail}`}`;
    }
  }
}
