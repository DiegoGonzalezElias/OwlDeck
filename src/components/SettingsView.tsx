import { useState } from "react";
import { exportProfile, readProfile, setAutostart, type ImportedProfile } from "../api";
import { allActions, withNewIds, type Config, type Profile, type Settings } from "../config";
import { describe } from "../describe";
import { t } from "../i18n";
import { ObsSettingsForm } from "./ObsSettings";

export function SettingsView({
  config,
  profile,
  autostart,
  hasObsPassword,
  onSettings,
  onImport,
  onNotice,
}: {
  config: Config;
  profile: string;
  autostart: boolean;
  hasObsPassword: boolean;
  onSettings: (settings: Settings) => void;
  onImport: (profile: Profile) => void;
  onNotice: (text: string) => void;
}) {
  const { settings } = config;
  const [starts, setStarts] = useState(autostart);
  const [imported, setImported] = useState<ImportedProfile | null>(null);
  const attempt = (action: Promise<unknown>) =>
    action.catch((error: unknown) => onNotice(String(error)));

  return (
    <section className="settings">
      <h2>{t.settings.title}</h2>
      <label className="check">
        <input
          type="checkbox"
          checked={starts}
          onChange={(event) => {
            const enabled = event.target.checked;
            void attempt(setAutostart(enabled).then(() => setStarts(enabled)));
          }}
        />
        {t.settings.autostart}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.closeToTray}
          onChange={(event) => onSettings({ ...settings, closeToTray: event.target.checked })}
        />
        {t.settings.closeToTray}
      </label>

      <ObsSettingsForm
        settings={settings.obs}
        hasPassword={hasObsPassword}
        onChange={(obs) => onSettings({ ...settings, obs })}
        onError={onNotice}
      />

      <h2>{t.settings.profiles}</h2>
      <div className="row">
        <button
          type="button"
          onClick={() =>
            attempt(exportProfile(profile).then((done) => done && onNotice(t.settings.exported)))
          }
        >
          {t.settings.export}
        </button>
        <button type="button" onClick={() => attempt(readProfile().then(setImported))}>
          {t.settings.import}
        </button>
      </div>
      <p className="muted">{t.settings.importHelp}</p>

      {imported && (
        <ImportReview
          imported={imported}
          onCancel={() => setImported(null)}
          onConfirm={() => {
            onImport(withNewIds(imported.profile));
            setImported(null);
          }}
        />
      )}
    </section>
  );
}

/** Un perfil puede abrir programas o escribir texto: se enseña todo antes de aceptarlo. */
export function ImportReview({
  imported: { profile, skipped },
  onCancel,
  onConfirm,
}: {
  imported: ImportedProfile;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const actions = allActions(profile);
  return (
    <div className="card" role="dialog" aria-label={t.import.title}>
      <h2>
        {t.import.title}: {profile.name}
      </h2>
      <p>{actions.length ? t.import.review : t.import.nothing}</p>
      <ul>
        {actions.map((action, index) => (
          <li key={index}>{describe(action, [profile])}</li>
        ))}
      </ul>
      {skipped.length > 0 && (
        <p className="muted">
          {t.import.skipped} {skipped.join(", ")}.
        </p>
      )}
      <div className="row">
        <button type="button" className="primary" onClick={onConfirm}>
          {t.import.confirm}
        </button>
        <button type="button" onClick={onCancel}>
          {t.cancel}
        </button>
      </div>
    </div>
  );
}
