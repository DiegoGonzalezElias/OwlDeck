import { Copy, Pencil, Plus, X } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { recentApps } from "../api";
import {
  findPage,
  findProfile,
  newPage,
  updateProfile,
  withNewIds,
  type Config,
  type Page,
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

/** «Página 2», o el primer número que no esté cogido. */
function freeName(pages: Page[]): string {
  let number = pages.length + 1;
  while (pages.some(({ name }) => name === `${t.profiles.page} ${number}`)) number++;
  return `${t.profiles.page} ${number}`;
}

/** Elegir o añadir el perfil y la página. */
export function ProfileBar({
  config,
  position,
  onUpdate,
  onMove,
  editing,
  onEdit,
  children,
}: Props & { editing: boolean; onEdit: () => void; children: ReactNode }) {
  const profile = findProfile(config, position);
  const page = findPage(config, position);

  const removePage = () => {
    const index = profile.pages.indexOf(page);
    const pages = profile.pages.toSpliced(index, 1);
    onUpdate((config) => updateProfile(config, { ...profile, pages }));
    void onMove({ profile: profile.id, page: pages[Math.max(0, index - 1)].id });
  };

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
        <span className="spacer" />
        {children}
      </div>

      <div className="tabs">
        {profile.pages.map(({ id, name }) => (
          <Fragment key={id}>
            <button
              type="button"
              aria-pressed={id === page.id}
              onClick={() => void onMove({ profile: profile.id, page: id })}
            >
              {name}
            </button>
            {/* Siempre tiene que quedar una */}
            {id === page.id && profile.pages.length > 1 && (
              <ConfirmButton iconOnly label={t.profiles.removePage} onConfirm={removePage} />
            )}
          </Fragment>
        ))}
        <button
          type="button"
          onClick={() => {
            const added = newPage(freeName(profile.pages));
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
