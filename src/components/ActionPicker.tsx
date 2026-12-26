import { Plus } from "lucide-react";
import { useState } from "react";
import type { Action } from "../config";
import { t } from "../i18n";
import { ActionIcon } from "./ActionIcon";

const GROUPS: Record<keyof typeof t.actions.groups, Action["type"][]> = {
  computer: ["hotkey", "text", "open", "media", "volume", "toggleMicrophone"],
  deck: ["page", "back", "profile", "delay"],
  services: ["obs", "homeAssistant", "http", "plugin"],
};

/** Botón que despliega todas las acciones, agrupadas. */
export function ActionPicker({
  label,
  onPick,
}: {
  label: string;
  onPick: (type: Action["type"]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="picker"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <button
        type="button"
        className="add"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Plus size={18} /> {t.actions.add}
      </button>
      {open &&
        Object.entries(GROUPS).map(([group, types]) => (
          <div key={group} className="picker-group">
            <h3>{t.actions.groups[group as keyof typeof GROUPS]}</h3>
            <div className="picker-grid">
              {types.map((type) => (
                <button
                  type="button"
                  key={type}
                  onClick={() => {
                    onPick(type);
                    setOpen(false);
                  }}
                >
                  <ActionIcon type={type} /> {t.actions.types[type]}
                </button>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}
