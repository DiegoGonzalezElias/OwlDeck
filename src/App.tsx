import {
  Cpu,
  Hand,
  LayoutGrid,
  MousePointerClick,
  Redo2,
  Settings,
  Undo2,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  appState,
  installedPlugins,
  on,
  type InstalledPlugins,
  type AppState,
  type DeviceStatus,
  type Live,
} from "./api";
import logo from "./assets/logo.svg";
import { ControlEditor } from "./components/ControlEditor";
import { DeckView } from "./components/DeckView";
import { GesturesView } from "./components/GesturesView";
import { IconButton } from "./components/IconButton";
import { ProfileBar, ProfileEditor } from "./components/ProfileBar";
import { SettingsView } from "./components/SettingsView";
import { SetupView } from "./components/SetupView";
import {
  EMPTY_CONTROL,
  findPage,
  findProfile,
  moveControl,
  updateControl,
  updateProfile,
  type Control,
  type GestureSettings,
} from "./config";
import { DeckContext } from "./DeckContext";
import { useGestures } from "./gestures/useGestures";
import { setLanguage, t } from "./i18n";
import { useConfig } from "./useConfig";
import { useShortcuts } from "./useShortcuts";
import { useDevice } from "./useDevice";
import { useTheme } from "./useTheme";

export default function App() {
  const [initial, setInitial] = useState<AppState | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    appState()
      .then((state) => {
        const { language } = state.config.settings;
        setLanguage(language === "system" ? state.systemLanguage : language);
        setInitial(state);
      })
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  if (initial) return <Main initial={initial} />;
  return (
    <main className="center">
      <div className="empty">
        <img src={logo} alt="" width={72} height={72} />
        {failed ? <p role="alert">{t.coreError}</p> : <p>{t.loading}</p>}
      </div>
    </main>
  );
}

type View = keyof typeof t.nav;

const NAV: { id: View; icon: LucideIcon }[] = [
  { id: "deck", icon: LayoutGrid },
  { id: "gestures", icon: Hand },
  { id: "setup", icon: Cpu },
  { id: "settings", icon: Settings },
];
/** Lo que se edita en el panel, si no es un control. */
const PROFILE = "profile";

function Main({ initial }: { initial: AppState }) {
  const [view, setView] = useState<View>(initial.config.settings.setupDone ? "deck" : "setup");
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState(initial.warning);
  const showError = useCallback((error: unknown) => setNotice(String(error)), []);
  const { status, pressed, wheel } = useDevice(initial.status);
  const [live, setLive] = useState(initial.live);
  const { position } = live;
  const { config, update, move, undo, redo, canUndo, canRedo } = useConfig(
    initial.config,
    position,
    showError,
  );
  const [clipboard, setClipboard] = useState<{ kind: string; control: Control } | null>(null);
  const gestureSettings = config.settings.gestures;
  const setGestures = useCallback(
    (change: Partial<GestureSettings>) =>
      update((config) => ({
        ...config,
        settings: { ...config.settings, gestures: { ...config.settings.gestures, ...change } },
      })),
    [update],
  );
  const cameraFailed = useCallback(
    (error: unknown) => {
      setGestures({ enabled: false });
      showError(error);
    },
    [setGestures, showError],
  );
  const { customGestures } = config.settings;
  const gestures = useGestures(
    gestureSettings,
    customGestures,
    findProfile(config, position),
    pressed,
    cameraFailed,
  );
  useTheme(config.settings);
  const [plugins, setPlugins] = useState<InstalledPlugins>({ plugins: [], errors: [] });
  const loadPlugins = useCallback(
    () => void installedPlugins().then(setPlugins, showError),
    [showError],
  );
  useEffect(loadPlugins, [loadPlugins]);

  useEffect(() => {
    const offs = [
      on<Live>("live", setLive),
      on("camera-off", () => setGestures({ enabled: false })),
      on<string>("action-error", setNotice),
      on<string>("device-error", setNotice),
    ];
    return () => offs.forEach((off) => off());
  }, [setGestures]);

  const page = findPage(config, position);
  // Sin placa se puede configurar igual, con los controles del montaje de referencia
  const controls = status.state === "connected" ? status.hello : { buttons: 4, wheels: 1 };

  const controlName = (key: string) => {
    const [kind, index] = key.split(":");
    return kind === "wheel" ? t.deck.wheel : `${t.deck.button} ${Number(index) + 1}`;
  };

  const control = selected && selected !== PROFILE ? selected : null;
  const kind = control?.split(":")[0];
  const copy =
    control && kind
      ? () => setClipboard({ kind, control: page.controls[control] ?? EMPTY_CONTROL })
      : undefined;
  const paste =
    control && clipboard?.kind === kind
      ? () => update((config) => updateControl(config, position, control, clipboard!.control))
      : undefined;
  const editing = view === "deck" || view === "gestures";
  useShortcuts({
    undo: editing ? undo : undefined,
    redo: editing ? redo : undefined,
    copy: view === "deck" ? copy : undefined,
    paste: view === "deck" ? paste : undefined,
  });
  const historyButtons = (
    <span>
      <IconButton
        icon={Undo2}
        label={t.undo}
        shortcut="Ctrl+Z"
        disabled={!canUndo}
        onClick={undo}
      />
      <IconButton
        icon={Redo2}
        label={t.redo}
        shortcut="Ctrl+Y"
        disabled={!canRedo}
        onClick={redo}
      />
    </span>
  );

  const context = {
    profiles: config.profiles,
    profile: findProfile(config, position),
    obs: live.external.obs,
    plugins,
    customGestures,
  };

  return (
    <DeckContext value={context}>
      <div className="layout">
        <header>
          <div className="brand">
            <img src={logo} alt="" width={34} height={34} />
            <span>OwlDeck</span>
          </div>
          <nav>
            {NAV.map(({ id, icon: Icon }) => (
              <button
                type="button"
                key={id}
                title={t.nav[id]}
                aria-current={view === id ? "page" : undefined}
                onClick={() => setView(id)}
              >
                <Icon size={20} aria-hidden />
                <span>{t.nav[id]}</span>
              </button>
            ))}
          </nav>
          <span className="spacer" />
          {gestures.status.camera !== "off" && (
            <button
              type="button"
              className="camera-on"
              title={t.gestures.turnOff}
              onClick={() => setGestures({ enabled: false })}
            >
              <Video size={18} aria-hidden />
              <span>{t.gestures.cameraOn}</span>
            </button>
          )}
          <DeviceState status={status} />
        </header>

        {notice && (
          <div className="notice" role="alert">
            {notice}
            <button
              type="button"
              className="quiet icon-button"
              aria-label={t.close}
              onClick={() => setNotice(null)}
            >
              <X size={18} />
            </button>
          </div>
        )}

        {view === "deck" && (
          <div className="workspace">
            <main>
              <ProfileBar
                config={config}
                position={position}
                onUpdate={update}
                onMove={move}
                editing={selected === PROFILE}
                onEdit={() => setSelected(selected === PROFILE ? null : PROFILE)}
              >
                {historyButtons}
              </ProfileBar>
              <DeckView
                buttons={controls.buttons}
                wheels={controls.wheels}
                page={page}
                leds={live.leds}
                alternated={live.alternated}
                pressed={pressed}
                wheel={wheel}
                selected={selected}
                onSelect={setSelected}
                onDrop={(from, to, copy) => {
                  update((config) => moveControl(config, position, from, to, copy));
                  setSelected(to);
                }}
              />
              {status.state !== "connected" && (
                <p className="muted hint">{t.statusHelp[status.state]}</p>
              )}
              <p className="muted hint">{t.deck.dragHelp}</p>
            </main>
            <aside>
              {selected === PROFILE ? (
                <ProfileEditor
                  config={config}
                  position={position}
                  canDetectApps={initial.canDetectApps}
                  onUpdate={update}
                  onMove={move}
                />
              ) : selected ? (
                <ControlEditor
                  key={`${page.id}/${selected}`}
                  title={controlName(selected)}
                  kind={selected.startsWith("wheel") ? "wheel" : "button"}
                  control={page.controls[selected] ?? EMPTY_CONTROL}
                  onChange={(control) =>
                    update((config) => updateControl(config, position, selected, control))
                  }
                  onCopy={copy}
                  onPaste={paste}
                />
              ) : (
                <div className="empty">
                  <MousePointerClick size={32} aria-hidden />
                  <p>{t.deck.choose}</p>
                </div>
              )}
            </aside>
          </div>
        )}

        {view === "gestures" && (
          <GesturesView
            settings={gestureSettings}
            status={gestures.status}
            canvas={gestures.canvas}
            record={gestures.record}
            onCustoms={(customGestures) =>
              update((config) => ({
                ...config,
                settings: { ...config.settings, customGestures },
              }))
            }
            onSettings={setGestures}
            onControl={(id, control) =>
              update((config) => {
                const profile = findProfile(config, position);
                return updateProfile(config, {
                  ...profile,
                  gestures: { ...profile.gestures, [id]: control },
                });
              })
            }
          >
            {historyButtons}
          </GesturesView>
        )}

        {view === "setup" && (
          <main>
            <SetupView
              status={status}
              pressed={pressed}
              wheel={wheel}
              bundled={initial.bundledFirmware}
              onDone={
                config.settings.setupDone
                  ? undefined
                  : () => {
                      update((config) => ({
                        ...config,
                        settings: { ...config.settings, setupDone: true },
                      }));
                      setView("deck");
                    }
              }
            />
          </main>
        )}

        {/* Oculto en vez de quitado: recuerda qué contraseñas se han guardado */}
        <main hidden={view !== "settings"}>
          <SettingsView
            config={config}
            profile={position.profile}
            autostart={initial.autostart}
            systemLanguage={initial.systemLanguage}
            hasObsPassword={initial.hasObsPassword}
            hasHomeAssistantToken={initial.hasHomeAssistantToken}
            onReloadPlugins={loadPlugins}
            onSettings={(settings) => update((config) => ({ ...config, settings }))}
            onImport={(profile) => {
              update((config) => ({ ...config, profiles: [...config.profiles, profile] }));
              void move({ profile: profile.id, page: profile.pages[0].id });
              setView("deck");
            }}
            onNotice={setNotice}
          />
          <footer className="narrow muted">
            {t.version} {initial.version}
            {initial.simulator && ` · ${t.simulated}`}
          </footer>
        </main>
      </div>
    </DeckContext>
  );
}

function DeviceState({ status }: { status: DeviceStatus }) {
  return (
    <div className={`device ${status.state}`} title={t.status[status.state]}>
      <span className="dot" />
      <span role="status">
        {t.status[status.state]}
        {status.state !== "searching" && <small>{status.port}</small>}
      </span>
    </div>
  );
}
