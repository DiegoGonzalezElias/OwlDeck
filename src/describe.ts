import type { Action } from "./config";
import { t } from "./i18n";

const KEY_NAMES: Record<string, string> = {
  Control: "Ctrl",
  Shift: "Mayús",
  Meta: "Win",
  Space: "Espacio",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

export const keysText = (keys: string[]) =>
  keys.map((key) => KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key)).join(" + ");

/** Resumen de una acción en una línea. */
export function describe(action: Action): string {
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
  }
}
