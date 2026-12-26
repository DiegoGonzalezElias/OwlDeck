import { useState } from "react";
import { t } from "../i18n";

/** Contraseña o ficha: se guarda en el almacén del sistema y no se vuelve a mostrar. */
export function SecretInput({
  label,
  saved: initial,
  onSave,
  onError,
}: {
  label: string;
  saved: boolean;
  onSave: (value: string) => Promise<void>;
  onError: (text: string) => void;
}) {
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState(initial);
  return (
    <form
      className="row"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(value).then(
          () => {
            setSaved(value !== "");
            setValue("");
          },
          (error: unknown) => onError(String(error)),
        );
      }}
    >
      <input
        className="grow"
        type="password"
        autoComplete="off"
        aria-label={label}
        placeholder={saved ? `${label}: ${t.secret.saved}` : label}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <button type="submit" disabled={!value && !saved}>
        {!value && saved ? t.secret.remove : t.secret.save}
      </button>
    </form>
  );
}
