import { Camera, CameraOff, Hand, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { EMPTY_CONTROL, type Control, type CustomGesture, type GestureSettings } from "../config";
import { describe } from "../describe";
import { useDeck } from "../DeckContext";
import { listWebcams } from "../gestures/camera";
import type { GestureStatus } from "../gestures/useGestures";
import { t } from "../i18n";
import { ControlEditor } from "./ControlEditor";
import { CustomGestures, SAMPLES } from "./CustomGestures";
import { Section } from "./Section";
import { Segmented } from "./Segmented";

const BUILT_IN = Object.keys(t.gestures.names);
const HAND_SHAPES = BUILT_IN.filter((id) => /^[A-Z]/.test(id));
const BUTTONS = [0, 1, 2, 3];

export function GesturesView({
  settings,
  status,
  canvas,
  record,
  onSettings,
  onControl,
  onCustoms,
  children,
}: {
  settings: GestureSettings;
  status: GestureStatus;
  canvas: RefObject<HTMLCanvasElement | null>;
  record: (count: number) => Promise<number[][] | null>;
  onSettings: (settings: GestureSettings) => void;
  onControl: (id: string, control: Control) => void;
  onCustoms: (customs: CustomGesture[]) => void;
  children: ReactNode;
}) {
  const { profile, profiles, customGestures } = useDeck();
  const gestureName = (id: string) =>
    customGestures.find((custom) => custom.id === id)?.name ?? builtInName(id);
  const gestures = [...BUILT_IN, ...customGestures.map(({ id }) => id)];
  /** Botón con el que se combina; vacío, ninguno. */
  const [button, setButton] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [webcams, setWebcams] = useState<{ id: string; name: string }[]>([]);
  const set = (change: Partial<GestureSettings>) => onSettings({ ...settings, ...change });
  const on = status.camera === "on";

  useEffect(() => {
    if (on) void listWebcams().then(setWebcams);
  }, [on]);

  const isActivation = (id: string) =>
    !button && settings.activation === "gesture" && settings.activationGesture === id;
  const isAvailable = (id: string) => !isActivation(id) && !(id === "pinch" && button !== "");

  const summary = (control?: Control) => {
    if (!control) return t.deck.empty;
    if (control.wheel.type !== "none") return t.wheel[control.wheel.type];
    return control.press.map((action) => describe(action, profiles)).join(" → ") || t.deck.empty;
  };

  const chosen = selected && isAvailable(selected) ? selected : null;

  return (
    <div className="workspace">
      <main>
        <div className="row">
          <h1 className="grow">{t.gestures.heading}</h1>
          {children}
        </div>

        <section className="card camera-card">
          <div className="viewfinder">
            {settings.enabled ? (
              <>
                <canvas ref={canvas} aria-label={t.gestures.preview} />
                <p role="note">
                  {status.camera !== "on"
                    ? t.gestures.starting
                    : status.seen
                      ? `${gestureName(status.seen.gesture)} (${Math.round(status.seen.score * 100)} %)`
                      : t.gestures.noHand}
                </p>
                {status.armed && <p className="armed">{t.gestures.armed}</p>}
              </>
            ) : (
              <CameraOff size={40} aria-hidden />
            )}
          </div>
          <div className="stack">
            <button
              type="button"
              className={settings.enabled ? "" : "primary"}
              onClick={() => set({ enabled: !settings.enabled })}
            >
              {settings.enabled ? <CameraOff size={18} /> : <Camera size={18} />}{" "}
              {settings.enabled ? t.gestures.turnOff : t.gestures.turnOn}
            </button>
            <label className="field">
              {t.gestures.camera}
              <select
                value={settings.source}
                onChange={(event) =>
                  set({ source: event.target.value as GestureSettings["source"] })
                }
              >
                {Object.entries(t.gestures.sources).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {settings.source === "webcam" && webcams.length > 1 && (
              <select
                aria-label={t.gestures.sources.webcam}
                value={settings.webcam}
                onChange={(event) => set({ webcam: event.target.value })}
              >
                <option value="">{t.gestures.defaultWebcam}</option>
                {webcams.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            {on && (
              <p className="muted">
                {status.fps.toFixed(0)} fps
                {status.last && ` · ${t.gestures.last}: ${gestureName(status.last.id)}`}
              </p>
            )}
            <p className="muted privacy">
              <ShieldCheck size={16} aria-hidden /> {t.gestures.privacy}
            </p>
          </div>
        </section>

        <div className="stack">
          <h2>
            {t.gestures.title} {profile.name}
          </h2>
          <Segmented
            label={t.gestures.combine}
            value={button}
            onChange={setButton}
            options={[
              { id: "", name: t.gestures.alone },
              ...BUTTONS.map((index) => ({
                id: `+${index}`,
                name: `+ ${t.deck.button} ${index + 1}`,
              })),
            ]}
          />
          {button && <p className="muted">{t.gestures.combineHelp}</p>}
          <div className="gestures">
            {gestures.map((id) => {
              const [emoji, name] = splitName(gestureName(id));
              const control = profile.gestures[id + button];
              return (
                <button
                  type="button"
                  key={id}
                  className={control ? "" : "unassigned"}
                  disabled={!isAvailable(id)}
                  aria-pressed={chosen === id}
                  onClick={() => setSelected(chosen === id ? null : id)}
                >
                  <span className="emoji">{emoji || <Hand size={26} aria-hidden />}</span>
                  <span>
                    <b>{name}</b>
                    <span className="muted">
                      {isActivation(id) ? t.gestures.isActivation : summary(control)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <Section
          icon={<SlidersHorizontal size={18} />}
          title={t.gestures.activation}
          help={t.gestures.activationHelp[settings.activation]}
        >
          <div className="row">
            <Segmented
              label={t.gestures.activation}
              value={settings.activation}
              onChange={(activation) => set({ activation })}
              options={(["gesture", "button", "none"] as const).map((id) => ({
                id,
                name: t.gestures.activations[id],
              }))}
            />
            {settings.activation === "gesture" && (
              <select
                aria-label={t.gestures.activationGesture}
                value={settings.activationGesture}
                onChange={(event) => set({ activationGesture: event.target.value })}
              >
                {HAND_SHAPES.map((id) => (
                  <option key={id} value={id}>
                    {gestureName(id)}
                  </option>
                ))}
              </select>
            )}
            {settings.activation === "button" && (
              <select
                aria-label={t.gestures.activationButton}
                value={settings.activationButton}
                onChange={(event) => set({ activationButton: Number(event.target.value) })}
              >
                {BUTTONS.map((index) => (
                  <option key={index} value={index}>
                    {t.deck.button} {index + 1}
                  </option>
                ))}
              </select>
            )}
          </div>
          <Slider
            label={t.gestures.minScore}
            min={0.3}
            max={0.95}
            step={0.05}
            value={settings.minScore}
            text={`${Math.round(settings.minScore * 100)} %`}
            onChange={(minScore) => set({ minScore })}
          />
          <Slider
            label={t.gestures.hold}
            min={100}
            max={2000}
            step={100}
            value={settings.holdMs}
            text={`${settings.holdMs / 1000} s`}
            onChange={(holdMs) => set({ holdMs })}
          />
          <Slider
            label={t.gestures.cooldown}
            min={300}
            max={5000}
            step={100}
            value={settings.cooldownMs}
            text={`${settings.cooldownMs / 1000} s`}
            onChange={(cooldownMs) => set({ cooldownMs })}
          />
        </Section>

        <CustomGestures
          customs={customGestures}
          cameraOn={on}
          record={() => record(SAMPLES)}
          onChange={onCustoms}
        />
      </main>

      <aside>
        {chosen ? (
          <ControlEditor
            key={`${profile.id}/${chosen}${button}`}
            kind={chosen === "pinch" ? "pinch" : "gesture"}
            title={
              gestureName(chosen) + (button && ` + ${t.deck.button} ${Number(button.slice(1)) + 1}`)
            }
            control={profile.gestures[chosen + button] ?? EMPTY_CONTROL}
            onChange={(control) => onControl(chosen + button, control)}
          />
        ) : (
          <div className="empty">
            <Hand size={32} aria-hidden />
            <p>{t.gestures.choose}</p>
          </div>
        )}
      </aside>
    </div>
  );
}

/** Separa el emoji del nombre; los gestos propios no llevan. */
function splitName(name: string): [string, string] {
  const [, emoji, rest] = /^(\p{Extended_Pictographic}\S*) (.+)$/u.exec(name) ?? [];
  return emoji ? [emoji, rest] : ["", name];
}

function builtInName(id: string): string {
  return (t.gestures.names as Record<string, string>)[id] ?? t.gestures.unknown;
}

function Slider({
  label,
  text,
  onChange,
  ...input
}: {
  label: string;
  text: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="slider">
      {label}
      <input type="range" {...input} onChange={(event) => onChange(Number(event.target.value))} />
      <span>{text}</span>
    </label>
  );
}
