import { useEffect } from "react";
import type { Settings } from "./config";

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
    if (accent) style.setProperty("--accent", accent);
    else style.removeProperty("--accent");
  }, [accent]);
}
