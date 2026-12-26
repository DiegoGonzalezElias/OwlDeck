import { Clapperboard } from "lucide-react";
import { setObsPassword } from "../api";
import type { ObsSettings } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { NumberInput } from "./ActionList";
import { Section } from "./Section";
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
    <Section
      icon={<Clapperboard size={18} />}
      title={t.obs.title}
      aside={
        settings.enabled && (
          <span role="note" className={"chip" + (obs.connection === "connected" ? " good" : "")}>
            {t.obs.connection[obs.connection]}
          </span>
        )
      }
    >
      <label className="setting">
        {t.obs.enable}
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => onChange({ ...settings, enabled: event.target.checked })}
        />
      </label>
      {settings.enabled ? (
        <>
          <div className="row">
            <label className="field grow">
              {t.obs.host}
              <input
                value={settings.host}
                onChange={(event) => onChange({ ...settings, host: event.target.value.trim() })}
              />
            </label>
            <label className="field">
              {t.obs.port}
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
    </Section>
  );
}
