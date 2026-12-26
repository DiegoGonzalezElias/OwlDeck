import { useState, type KeyboardEvent } from "react";
import { keysText } from "../describe";
import { t } from "../i18n";

const MODIFIERS = ["Control", "Shift", "Alt", "Meta"];

// Teclas que casi ningún teclado tiene, o que el sistema se queda antes de que lleguen aquí
const SPECIAL = [
  ...Array.from({ length: 12 }, (_, index) => `F${index + 13}`),
  "Tab",
  "Escape",
  "Enter",
  "Delete",
  "PrintScreen",
];

/** Nombre de la tecla para Rust, o null si es un modificador o no sirve. */
function keyName(event: KeyboardEvent): string | null {
  const { key, code } = event;
  if (MODIFIERS.includes(key) || ["AltGraph", "Dead", "Process", "Unidentified"].includes(key))
    return null;
  if (key === " ") return "Space";
  // Con Mayús, el 1 llega como «!»: interesa la tecla, no el símbolo
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return key.length === 1 ? key.toLowerCase() : key;
}

export function HotkeyInput({
  keys,
  onChange,
}: {
  keys: string[];
  onChange: (keys: string[]) => void;
}) {
  const [recording, setRecording] = useState(false);
  const modifiers = keys.filter((key) => MODIFIERS.includes(key));

  const record = (event: KeyboardEvent) => {
    if (!recording) return;
    event.preventDefault();
    const key = keyName(event);
    if (!key) return;
    const pressed = [
      event.ctrlKey && "Control",
      event.shiftKey && "Shift",
      event.altKey && "Alt",
      event.metaKey && "Meta",
    ].filter((name) => name !== false);
    onChange([...pressed, key]);
    setRecording(false);
  };

  return (
    <div className="row">
      <button
        type="button"
        className={"hotkey" + (recording ? " recording" : "")}
        onClick={() => setRecording(true)}
        onKeyDown={record}
        onBlur={() => setRecording(false)}
      >
        {recording ? t.actions.recording : keysText(keys) || t.actions.recordKeys}
      </button>
      <select
        aria-label={t.actions.specialKey}
        value=""
        onChange={(event) => onChange([...modifiers, event.target.value])}
      >
        <option value="">{t.actions.specialKey}</option>
        {SPECIAL.map((key) => (
          <option key={key}>{key}</option>
        ))}
      </select>
    </div>
  );
}
