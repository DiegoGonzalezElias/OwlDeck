import { useState } from "react";
import { setObsPassword } from "../api";
import type { ObsSettings } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { NumberInput } from "./ActionList";

export function ObsSettingsForm({
  settings,
  hasPassword,
  onChange,
  onError,
}: {
  settings: ObsSettings;
  hasPassword: boolean;
  onChange: (settings: ObsSettings) => void;
  onError: (text: string) => void;
}) {
  const { obs } = useDeck();
  const [password, setPassword] = useState("");
  const [saved, setSaved] = useState(hasPassword);

  return (
    <>
      <h2>{t.obs.title}</h2>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => onChange({ ...settings, enabled: event.target.checked })}
        />
        {t.obs.enable}
      </label>
      {settings.enabled ? (
        <>
          <p role="note">{t.obs.connection[obs.connection]}</p>
          <div className="row">
            <label>
              {t.obs.host}
              <input
                value={settings.host}
                onChange={(event) => onChange({ ...settings, host: event.target.value.trim() })}
              />
            </label>
            <label>
              {t.obs.port}{" "}
              <NumberInput
                label={t.obs.port}
                min={1}
                max={65535}
                value={settings.port}
                onChange={(port) => onChange({ ...settings, port })}
              />
            </label>
          </div>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              setObsPassword(password).then(
                () => {
                  setSaved(password !== "");
                  setPassword("");
                },
                (error: unknown) => onError(String(error)),
              );
            }}
          >
            <input
              className="grow"
              type="password"
              autoComplete="off"
              aria-label={t.obs.password}
              placeholder={saved ? t.obs.passwordSaved : t.obs.password}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button type="submit">{t.obs.save}</button>
          </form>
          <p className="muted">{t.obs.passwordHelp}</p>
        </>
      ) : (
        <p className="muted">{t.obs.help}</p>
      )}
    </>
  );
}
