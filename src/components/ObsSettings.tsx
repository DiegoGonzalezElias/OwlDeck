import { setObsPassword } from "../api";
import type { ObsSettings } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { NumberInput } from "./ActionList";
import { SecretInput } from "./SecretInput";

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
          <SecretInput
            label={t.obs.password}
            saved={hasPassword}
            onSave={setObsPassword}
            onError={onError}
          />
          <p className="muted">{t.obs.passwordHelp}</p>
        </>
      ) : (
        <p className="muted">{t.obs.help}</p>
      )}
    </>
  );
}
