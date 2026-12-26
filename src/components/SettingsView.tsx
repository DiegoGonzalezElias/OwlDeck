import { Download, Layers, LifeBuoy, Palette, Power, Upload } from "lucide-react";
import { useState } from "react";
import { exportLog, exportProfile, readProfile, setAutostart, type ImportedProfile } from "../api";
import { allActions, withNewIds, type Config, type Profile, type Settings } from "../config";
import { describe } from "../describe";
import { setLanguage, t, type Language } from "../i18n";
import { Integrations } from "./Integrations";
import { ObsSettingsForm } from "./ObsSettings";
import { Section } from "./Section";
import { Segmented } from "./Segmented";

const DEFAULT_ACCENT = "#ffb938"; // --accent en styles.css
const ACCENTS = [
  { color: "", id: "amber" },
  { color: "#ff7a6b", id: "coral" },
  { color: "#5fd38d", id: "green" },
  { color: "#4cc3e8", id: "blue" },
  { color: "#a08bff", id: "violet" },
] as const;

export function SettingsView({
  config,
  profile,
  autostart,
  systemLanguage,
  hasObsPassword,
  hasHomeAssistantToken,
  onReloadPlugins,
  onSettings,
  onImport,
  onNotice,
}: {
  config: Config;
  profile: string;
  autostart: boolean;
  systemLanguage: Language;
  hasObsPassword: boolean;
  hasHomeAssistantToken: boolean;
  onReloadPlugins: () => void;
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
    <div className="narrow">
      <h1>{t.settings.title}</h1>

      <Section icon={<Power size={18} />} title={t.settings.general}>
        <label className="setting">
          {t.settings.language}
          <select
            value={settings.language}
            onChange={(event) => {
              const language = event.target.value as Settings["language"];
              setLanguage(language === "system" ? systemLanguage : language);
              onSettings({ ...settings, language });
            }}
          >
            <option value="system">{t.settings.systemLanguage}</option>
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="setting">
          {t.settings.autostart}
          <input
            type="checkbox"
            checked={starts}
            onChange={(event) => {
              const enabled = event.target.checked;
              void attempt(setAutostart(enabled).then(() => setStarts(enabled)));
            }}
          />
        </label>
        <label className="setting">
          {t.settings.closeToTray}
          <input
            type="checkbox"
            checked={settings.closeToTray}
            onChange={(event) => onSettings({ ...settings, closeToTray: event.target.checked })}
          />
        </label>
      </Section>

      <Section icon={<Palette size={18} />} title={t.settings.appearance}>
        <div className="setting">
          {t.settings.theme}
          <Segmented
            label={t.settings.theme}
            value={settings.theme}
            onChange={(theme) => onSettings({ ...settings, theme })}
            options={(["system", "light", "dark"] as const).map((id) => ({
              id,
              name: t.settings.themes[id],
            }))}
          />
        </div>
        <div className="setting">
          {t.settings.accent}
          <div className="swatches" role="group" aria-label={t.settings.accent}>
            {ACCENTS.map(({ color, id }) => (
              <button
                type="button"
                key={id}
                title={t.settings.accents[id]}
                aria-label={t.settings.accents[id]}
                aria-pressed={settings.accent === color}
                style={{ background: color || DEFAULT_ACCENT }}
                onClick={() => onSettings({ ...settings, accent: color })}
              />
            ))}
            <input
              type="color"
              aria-label={t.settings.ownAccent}
              title={t.settings.ownAccent}
              aria-pressed={!ACCENTS.some(({ color }) => color === settings.accent)}
              value={settings.accent || DEFAULT_ACCENT}
              onChange={(event) => onSettings({ ...settings, accent: event.target.value })}
            />
          </div>
        </div>
      </Section>

      <ObsSettingsForm
        settings={settings.obs}
        hasPassword={hasObsPassword}
        onChange={(obs) => onSettings({ ...settings, obs })}
        onError={onNotice}
      />

      <Integrations
        settings={settings}
        hasHomeAssistantToken={hasHomeAssistantToken}
        onSettings={onSettings}
        onError={onNotice}
        onReload={onReloadPlugins}
      />

      <Section icon={<Layers size={18} />} title={t.settings.profiles} help={t.settings.importHelp}>
        <div className="row">
          <button
            type="button"
            onClick={() =>
              attempt(exportProfile(profile).then((done) => done && onNotice(t.settings.exported)))
            }
          >
            <Upload size={16} /> {t.settings.export}
          </button>
          <button type="button" onClick={() => attempt(readProfile().then(setImported))}>
            <Download size={16} /> {t.settings.import}
          </button>
        </div>
      </Section>

      <Section
        icon={<LifeBuoy size={18} />}
        title={t.settings.diagnostics}
        help={t.settings.diagnosticsHelp}
      >
        <div className="row">
          <button
            type="button"
            onClick={() =>
              attempt(exportLog().then((done) => done && onNotice(t.settings.logExported)))
            }
          >
            <Download size={16} /> {t.settings.exportLog}
          </button>
        </div>
      </Section>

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
    </div>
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
    <dialog ref={(dialog) => dialog?.showModal()} aria-label={t.import.title} onCancel={onCancel}>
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
    </dialog>
  );
}
