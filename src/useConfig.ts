import { useCallback, useEffect, useRef, useState } from "react";
import { goTo, saveConfig } from "./api";
import type { Config, Position, Profile } from "./config";

const SAVE_DELAY = 300;
/** Lo que se escribe seguido en un mismo campo se deshace junto. */
const MERGE_DELAY = 700;
const MAX_HISTORY = 100;

interface Step {
  profiles: Profile[];
  /** Dónde se hizo el cambio, para volver ahí. */
  position: Position;
}

/** Configuración con guardado automático. Se pueden deshacer los cambios en los perfiles. */
export function useConfig(initial: Config, position: Position, onError: (error: unknown) => void) {
  const [config, setConfig] = useState(initial);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const latest = useRef(initial);
  const current = useRef(position);
  const past = useRef<Step[]>([]);
  const future = useRef<Step[]>([]);
  const lastChange = useRef<{ at: number; field: Element | null }>({ at: 0, field: null });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    current.current = position;
  }, [position]);

  const apply = useCallback(
    (next: Config) => {
      latest.current = next;
      setConfig(next);
      setHistory({ canUndo: past.current.length > 0, canRedo: future.current.length > 0 });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => saveConfig(latest.current).catch(onError), SAVE_DELAY);
    },
    [onError],
  );

  const update = useCallback(
    (change: (config: Config) => Config) => {
      const { profiles } = latest.current;
      const next = change(latest.current);
      if (next.profiles !== profiles) {
        const now = Date.now();
        const focused = document.activeElement;
        const field = focused?.matches("input, textarea") ? focused : null;
        const { at, field: lastField } = lastChange.current;
        if (!field || field !== lastField || now - at > MERGE_DELAY) {
          past.current = [...past.current, { profiles, position: current.current }].slice(
            -MAX_HISTORY,
          );
        }
        lastChange.current = { at: now, field };
        future.current = [];
      }
      apply(next);
    },
    [apply],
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

  const travel = useCallback(
    (from: typeof past, to: typeof past) => {
      const step = from.current.at(-1);
      if (!step) return;
      from.current = from.current.slice(0, -1);
      to.current = [
        ...to.current,
        { profiles: latest.current.profiles, position: current.current },
      ];
      lastChange.current = { at: 0, field: null }; // el próximo cambio no se junta con el anterior
      apply({ ...latest.current, profiles: step.profiles });
      void move(step.position);
    },
    [apply, move],
  );
  const undo = useCallback(() => travel(past, future), [travel]);
  const redo = useCallback(() => travel(future, past), [travel]);

  return { config, update, move, undo, redo, ...history };
}
