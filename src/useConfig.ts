import { useCallback, useRef, useState } from "react";
import { goTo, saveConfig } from "./api";
import type { Config, Position } from "./config";

const SAVE_DELAY = 300;

/** Configuración con guardado automático. */
export function useConfig(initial: Config, onError: (error: unknown) => void) {
  const [config, setConfig] = useState(initial);
  const latest = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const update = useCallback(
    (change: (config: Config) => Config) => {
      latest.current = change(latest.current);
      setConfig(latest.current);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => saveConfig(latest.current).catch(onError), SAVE_DELAY);
    },
    [onError],
  );

  /** Guarda ya, para que Rust conozca el sitio al que se va. */
  const move = useCallback(
    async (next: Position) => {
      clearTimeout(timer.current);
      try {
        await saveConfig(latest.current);
        await goTo(next);
      } catch (error) {
        onError(error);
      }
    },
    [onError],
  );

  return { config, update, move };
}
