import { Copy, Pencil, Plus, X } from "lucide-react";
import { useState } from "react";
import { recentApps } from "../api";
import {
  findPage,
  findProfile,
  newPage,
  updateProfile,
  withNewIds,
  type Config,
  type Position,
  type Profile,
} from "../config";
import { t } from "../i18n";
import { ConfirmButton } from "./ConfirmButton";

interface Props {
  config: Config;
  position: Position;
  onUpdate: (change: (config: Config) => Config) => void;
  onMove: (position: Position) => Promise<void>;
}

const firstPage = (profile: Profile) => ({ profile: profile.id, page: profile.pages[0].id });

/** Elegir o añadir el perfil y la página. */
export function ProfileBar({
  config,
  position,
  onUpdate,
  onMove,
  editing,
  onEdit,
}: Props & { editing: boolean; onEdit: () => void }) {
  const profile = findProfile(config, position);
  const page = findPage(config, position);

  return (
    <div className="profiles">
      <div className="row">
        <select
          className="profile-select"
          aria-label={t.profiles.profile}
          value={profile.id}
          onChange={(event) =>
            void onMove(firstPage(config.profiles.find(({ id }) => id === event.target.value)!))
          }
        >
          {config.profiles.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={editing} onClick={onEdit}>
          <Pencil size={16} /> {t.profiles.edit}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            const added: Profile = {
              id: crypto.randomUUID(),
              name: t.profiles.newName,
              pages: [newPage(`${t.profiles.page} 1`)],
              apps: [],
              gestures: {},
            };
            onUpdate((config) => ({ ...config, profiles: [...config.profiles, added] }));
            void onMove(firstPage(added));
          }}
        >
          <Plus size={16} /> {t.profiles.add}
        </button>
      </div>

      <div className="tabs">
        {profile.pages.map(({ id, name }) => (
          <button
            type="button"
            key={id}
            aria-pressed={id === page.id}
            onClick={() => void onMove({ profile: profile.id, page: id })}
          >
            {name}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            const added = newPage(`${t.profiles.page} ${profile.pages.length + 1}`);
            onUpdate((config) =>
              updateProfile(config, { ...profile, pages: [...profile.pages, added] }),
            );
            void onMove({ profile: profile.id, page: added.id });
          }}
        >
          <Plus size={16} /> {t.profiles.addPage}
        </button>
      </div>
    </div>
  );
}

/** Nombre, aplicaciones y páginas del perfil abierto. */
export function ProfileEditor({
  config,
  position,
  onUpdate,
  onMove,
  canDetectApps,
}: Props & { canDetectApps: boolean }) {
  const [apps, setApps] = useState<string[]>([]);
  const profile = findProfile(config, position);
  const page = findPage(config, position);
  const change = (next: Profile) => onUpdate((config) => updateProfile(config, next));

  const duplicate = () => {
    const copy = {
      ...withNewIds(profile),
      name: `${profile.name} (${t.profiles.copy})`,
      apps: [],
    };
    onUpdate((config) => ({ ...config, profiles: [...config.profiles, copy] }));
    void onMove(firstPage(copy));
  };

  const remove = () => {
    const profiles = config.profiles.filter(({ id }) => id !== profile.id);
    onUpdate((config) => ({ ...config, profiles }));
    void onMove(firstPage(profiles[0]));
  };

  const removePage = () => {
    const pages = profile.pages.filter(({ id }) => id !== page.id);
    change({ ...profile, pages });
    void onMove({ profile: profile.id, page: pages[0].id });
  };

  return (
    <section className="editor" aria-label={t.profiles.edit}>
      <h2>{t.profiles.edit}</h2>
      <label className="field">
        {t.profiles.name}
        <input
          value={profile.name}
          onChange={(event) => change({ ...profile, name: event.target.value })}
        />
      </label>

      <div className="group">
        <h3>{t.profiles.apps}</h3>
        {profile.apps.length === 0 && <p className="muted">{t.profiles.noApps}</p>}
        {profile.apps.length > 0 && (
          <div className="row">
            {profile.apps.map((app) => (
              <span className="chip" key={app}>
                {app}
                <button
                  type="button"
                  className="quiet icon-button"
                  aria-label={`${t.actions.remove} ${app}`}
                  onClick={() =>
                    change({ ...profile, apps: profile.apps.filter((name) => name !== app) })
                  }
                >
                  <X size={14} />
                </button>
              </span>
            ))}
          </div>
        )}
        <select
          aria-label={t.profiles.addApp}
          value=""
          onFocus={() => void recentApps().then(setApps)}
          onChange={(event) => change({ ...profile, apps: [...profile.apps, event.target.value] })}
        >
          <option value="">{t.profiles.addApp}</option>
          {apps
            .filter((app) => !profile.apps.includes(app))
            .map((app) => (
              <option key={app}>{app}</option>
            ))}
        </select>
        <p className="muted">{canDetectApps ? t.profiles.appsHelp : t.profiles.appsUnavailable}</p>
      </div>

      <div className="group">
        <h3>{t.profiles.currentPage}</h3>
        <label className="field">
          {t.profiles.pageName}
          <input
            value={page.name}
            onChange={(event) =>
              change({
                ...profile,
                pages: profile.pages.map((old) =>
                  old.id === page.id ? { ...old, name: event.target.value } : old,
                ),
              })
            }
          />
        </label>
        {profile.pages.length > 1 && (
          <div>
            <ConfirmButton label={t.profiles.removePage} onConfirm={removePage} />
          </div>
        )}
      </div>

      <div className="row group">
        <button type="button" onClick={duplicate}>
          <Copy size={16} /> {t.profiles.duplicate}
        </button>
        {config.profiles.length > 1 && (
          <ConfirmButton label={t.profiles.remove} onConfirm={remove} />
        )}
      </div>
    </section>
  );
}
