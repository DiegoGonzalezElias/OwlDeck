import { useEffect, useRef } from "react";

export type Shortcuts = Partial<Record<"undo" | "redo" | "copy" | "paste", () => void>>;

const nameOf = ({ key, shiftKey }: KeyboardEvent): keyof Shortcuts | undefined => {
  switch (key.toLowerCase()) {
    case "z":
      return shiftKey ? "redo" : "undo";
    case "y":
      return "redo";
    case "c":
      return "copy";
    case "v":
      return "paste";
  }
};

/** Atajos con Ctrl. Donde se escribe, siguen siendo los del campo. */
export function useShortcuts(shortcuts: Shortcuts) {
  const latest = useRef(shortcuts);
  useEffect(() => {
    latest.current = shortcuts;
  });

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
      const target = event.target as Element | null;
      if (target?.closest?.("input, textarea, select, dialog")) return;
      const name = nameOf(event);
      const run = name && latest.current[name];
      // Con texto seleccionado, copiar es copiar el texto
      if (!run || (name === "copy" && window.getSelection()?.toString())) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
}
