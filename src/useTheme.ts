import { useEffect } from "react";
import type { Settings } from "./config";

/** Si encima se lee mejor el texto blanco. `color`, como #rrggbb. */
function isDark(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((at) => (parseInt(color.slice(at, at + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.2;
}

/** Aplica el tema y el color elegidos. */
export function useTheme({ theme, accent }: Settings) {
  useEffect(() => {
    const root = document.documentElement;
    const system = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = () => {
      const light = theme === "light" || (theme === "system" && !!system?.matches);
      root.dataset.theme = light ? "light" : "dark";
    };
    apply();
    system?.addEventListener("change", apply);
    return () => system?.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    const { style } = document.documentElement;
    if (accent) {
      style.setProperty("--accent", accent);
      style.setProperty("--on-accent", isDark(accent) ? "#fff" : "#1b1733");
    } else {
      style.removeProperty("--accent");
      style.removeProperty("--on-accent");
    }
  }, [accent]);
}
