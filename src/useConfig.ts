import { useCallback, useEffect, useRef, useState } from "react";
import { goTo, on, saveConfig } from "./api";
import type { Config, Position } from "./config";

const SAVE_DELAY = 300;

/** Configuración con guardado automático, y la posición (perfil y página) activa. */
export function useConfig(initial: Config, at: Position, onError: (error: unknown) => void) {
  const [config, setConfig] = useState(initial);
  const [position, setPosition] = useState(at);
  const latest = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => on<Position>("position", setPosition), []);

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
        setPosition(next);
      } catch (error) {
        onError(error);
      }
    },
    [onError],
  );

  return { config, update, position, move };
}
