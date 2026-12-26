import { Trash2 } from "lucide-react";
import { useState } from "react";
import { t } from "../i18n";

/** Botón para borrar: pide una segunda pulsación. */
export function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      className={asking ? "danger" : "quiet"}
      onClick={() => {
        if (asking) onConfirm();
        setAsking(!asking);
      }}
      onBlur={() => setAsking(false)}
    >
      <Trash2 size={16} /> {asking ? `${label}. ${t.profiles.confirm}` : label}
    </button>
  );
}
