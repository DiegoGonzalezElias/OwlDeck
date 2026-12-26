import { FolderOpen, House, Puzzle, RefreshCw } from "lucide-react";
import { openPluginsFolder, setSecret, type Plugin } from "../api";
import type { Config, Settings } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { Section } from "./Section";
import { SecretInput } from "./SecretInput";

/** Home Assistant y plugins. */
export function Integrations({
  settings,
  hasHomeAssistantToken,
  onSettings,
  onError,
  onReload,
}: {
  settings: Settings;
  hasHomeAssistantToken: boolean;
  onSettings: (settings: Settings) => void;
  onError: (text: string) => void;
  onReload: () => void;
}) {
  const { plugins } = useDeck();
  const setPlugin = (id: string, change: Partial<Config["settings"]["plugins"][string]>) => {
    const current = settings.plugins[id] ?? { approved: "", values: {} };
    onSettings({
      ...settings,
      plugins: { ...settings.plugins, [id]: { ...current, ...change } },
    });
  };

  return (
    <>
      <Section icon={<House size={18} />} title="Home Assistant">
        <label className="field">
          {t.integrations.address}
          <input
            placeholder="http://homeassistant.local:8123"
            value={settings.homeAssistant}
            onChange={(event) =>
              onSettings({ ...settings, homeAssistant: event.target.value.trim() })
            }
          />
        </label>
        <SecretInput
          label={t.integrations.token}
          saved={hasHomeAssistantToken}
          onSave={(value) => setSecret("homeAssistant", value)}
          onError={onError}
        />
        <p className="muted">{t.integrations.tokenHelp}</p>
      </Section>

      <Section icon={<Puzzle size={18} />} title={t.integrations.plugins}>
        <div className="row">
          <button
            type="button"
            onClick={() => openPluginsFolder().catch((error: unknown) => onError(String(error)))}
          >
            <FolderOpen size={16} /> {t.integrations.openFolder}
          </button>
          <button type="button" onClick={onReload}>
            <RefreshCw size={16} /> {t.integrations.reload}
          </button>
        </div>
        {plugins.plugins.length === 0 && <p className="muted">{t.integrations.noPlugins}</p>}
        {plugins.errors.map((error) => (
          <p role="alert" key={error}>
            {error}
          </p>
        ))}
        {plugins.plugins.map((plugin) => (
          <PluginCard
            key={plugin.manifest.id}
            plugin={plugin}
            approved={settings.plugins[plugin.manifest.id]?.approved === plugin.fingerprint}
            values={settings.plugins[plugin.manifest.id]?.values ?? {}}
            onApprove={(approved) =>
              setPlugin(plugin.manifest.id, { approved: approved ? plugin.fingerprint : "" })
            }
            onValues={(values) => setPlugin(plugin.manifest.id, { values })}
            onError={onError}
          />
        ))}
      </Section>
    </>
  );
}

function PluginCard({
  plugin: { manifest, savedSecrets },
  approved,
  values,
  onApprove,
  onValues,
  onError,
}: {
  plugin: Plugin;
  approved: boolean;
  values: Record<string, string>;
  onApprove: (approved: boolean) => void;
  onValues: (values: Record<string, string>) => void;
  onError: (text: string) => void;
}) {
  // «{{servidor}}» es un ajuste: se enseña su nombre
  const hosts = manifest.hosts.map((host) =>
    host.replace(/\{\{\s*(.+?)\s*\}\}/g, (_, key: string) => {
      const field = manifest.settings.find((setting) => setting.key === key);
      return `${values[key] || field?.default || "?"} (${field?.label ?? key})`;
    }),
  );
  return (
    <div className="action" role="group" aria-label={manifest.name}>
      <b>{manifest.name}</b>
      {manifest.description && <span>{manifest.description}</span>}
      <span>
        {t.integrations.connects}: <b>{hosts.join(", ")}</b>
      </span>
      {manifest.settings.map(({ key, label, secret, default: initial }) =>
        secret ? (
          <SecretInput
            key={key}
            label={label}
            saved={savedSecrets.includes(key)}
            onSave={(value) => setSecret(`plugin/${manifest.id}/${key}`, value)}
            onError={onError}
          />
        ) : (
          <label className="field" key={key}>
            {label}
            <input
              value={values[key] ?? ""}
              placeholder={initial}
              onChange={(event) => onValues({ ...values, [key]: event.target.value })}
            />
          </label>
        ),
      )}
      <label className="setting">
        {t.integrations.approve}
        <input
          type="checkbox"
          checked={approved}
          onChange={(event) => onApprove(event.target.checked)}
        />
      </label>
    </div>
  );
}
