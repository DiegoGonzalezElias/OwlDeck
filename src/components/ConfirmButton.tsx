import { useState } from "react";
import { t } from "../i18n";

/** Botón para borrar: pide una segunda pulsación. */
export function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        if (asking) onConfirm();
        setAsking(!asking);
      }}
      onBlur={() => setAsking(false)}
    >
      {asking ? `${label}. ${t.profiles.confirm}` : label}
    </button>
  );
}
