import { Trash2 } from "lucide-react";
import { useState } from "react";
import { t } from "../i18n";

/** Botón para borrar: pide una segunda pulsación. */
export function ConfirmButton({
  label,
  iconOnly = false,
  onConfirm,
}: {
  label: string;
  /** Sin texto hasta que pregunta. */
  iconOnly?: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      className={asking ? "danger" : "quiet"}
      aria-label={iconOnly && !asking ? label : undefined}
      title={label}
      onClick={() => {
        if (asking) onConfirm();
        setAsking(!asking);
      }}
      onBlur={() => setAsking(false)}
    >
      <Trash2 size={16} /> {asking ? `${label}. ${t.profiles.confirm}` : !iconOnly && label}
    </button>
  );
}
