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

/** Elegir y editar el perfil y la página. */
export function ProfileBar({
  config,
  position,
  canDetectApps,
  onUpdate,
  onMove,
}: {
  config: Config;
  position: Position;
  canDetectApps: boolean;
  onUpdate: (change: (config: Config) => Config) => void;
  onMove: (position: Position) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [apps, setApps] = useState<string[]>([]);
  const profile = findProfile(config, position);
  const page = findPage(config, position);
  const change = (next: Profile) => onUpdate((config) => updateProfile(config, next));
  const open = (profile: Profile) => onMove({ profile: profile.id, page: profile.pages[0].id });

  const add = (profile: Profile) => {
    onUpdate((config) => ({ ...config, profiles: [...config.profiles, profile] }));
    void open(profile);
  };

  const remove = () => {
    const profiles = config.profiles.filter(({ id }) => id !== profile.id);
    onUpdate((config) => ({ ...config, profiles }));
    void open(profiles[0]);
  };

  const removePage = () => {
    const pages = profile.pages.filter(({ id }) => id !== page.id);
    change({ ...profile, pages });
    void onMove({ profile: profile.id, page: pages[0].id });
  };

  return (
    <div className="profiles">
      <div className="row">
        <select
          aria-label={t.profiles.profile}
          value={profile.id}
          onChange={(event) =>
            void open(config.profiles.find(({ id }) => id === event.target.value)!)
          }
        >
          {config.profiles.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-expanded={editing}
          onClick={() => {
            setEditing(!editing);
            void recentApps().then(setApps);
          }}
        >
          {t.profiles.edit}
        </button>
        <button
          type="button"
          onClick={() =>
            add({
              id: crypto.randomUUID(),
              name: t.profiles.newName,
              pages: [newPage(`${t.profiles.page} 1`)],
              apps: [],
              gestures: {},
            })
          }
        >
          {t.profiles.add}
        </button>
      </div>

      {editing && (
        <div className="card">
          <label>
            {t.profiles.name}
            <input
              value={profile.name}
              onChange={(event) => change({ ...profile, name: event.target.value })}
            />
          </label>
          <div>
            <b>{t.profiles.apps}</b>
            {profile.apps.length === 0 && <p className="muted">{t.profiles.noApps}</p>}
            {profile.apps.map((app) => (
              <div className="row" key={app}>
                {app}
                <button
                  type="button"
                  className="small"
                  aria-label={`${t.actions.remove} ${app}`}
                  onClick={() =>
                    change({ ...profile, apps: profile.apps.filter((name) => name !== app) })
                  }
                >
                  {t.actions.remove}
                </button>
              </div>
            ))}
            <select
              aria-label={t.profiles.addApp}
              value=""
              onFocus={() => void recentApps().then(setApps)}
              onChange={(event) =>
                change({ ...profile, apps: [...profile.apps, event.target.value] })
              }
            >
              <option value="">{t.profiles.addApp}</option>
              {apps
                .filter((app) => !profile.apps.includes(app))
                .map((app) => (
                  <option key={app}>{app}</option>
                ))}
            </select>
            <p className="muted">
              {canDetectApps ? t.profiles.appsHelp : t.profiles.appsUnavailable}
            </p>
          </div>
          <label>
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
          <div className="row">
            <button
              type="button"
              onClick={() =>
                add({
                  ...withNewIds(profile),
                  name: `${profile.name} (${t.profiles.copy})`,
                  apps: [],
                })
              }
            >
              {t.profiles.duplicate}
            </button>
            {profile.pages.length > 1 && (
              <ConfirmButton label={t.profiles.removePage} onConfirm={removePage} />
            )}
            {config.profiles.length > 1 && (
              <ConfirmButton label={t.profiles.remove} onConfirm={remove} />
            )}
          </div>
        </div>
      )}

      <div className="row">
        {profile.pages.map(({ id, name }) => (
          <button
            type="button"
            className="tab"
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
            change({ ...profile, pages: [...profile.pages, added] });
            void onMove({ profile: profile.id, page: added.id });
          }}
        >
          {t.profiles.addPage}
        </button>
      </div>
    </div>
  );
}
