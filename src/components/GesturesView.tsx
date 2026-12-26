import { useEffect, useState, type RefObject } from "react";
import { EMPTY_CONTROL, type Control, type GestureSettings } from "../config";
import { describe } from "../describe";
import { useDeck } from "../DeckContext";
import { listWebcams } from "../gestures/camera";
import type { GestureStatus } from "../gestures/useGestures";
import { t } from "../i18n";
import { ControlEditor } from "./ControlEditor";

const GESTURES = Object.keys(t.gestures.names);
const HAND_SHAPES = GESTURES.filter((id) => /^[A-Z]/.test(id));

export function GesturesView({
  settings,
  status,
  canvas,
  onSettings,
  onControl,
}: {
  settings: GestureSettings;
  status: GestureStatus;
  canvas: RefObject<HTMLCanvasElement | null>;
  onSettings: (settings: GestureSettings) => void;
  onControl: (id: string, control: Control) => void;
}) {
  const { profile, profiles } = useDeck();
  const [selected, setSelected] = useState<string | null>(null);
  const [webcams, setWebcams] = useState<{ id: string; name: string }[]>([]);
  const set = (change: Partial<GestureSettings>) => onSettings({ ...settings, ...change });
  const on = status.camera === "on";

  useEffect(() => {
    if (on) void listWebcams().then(setWebcams);
  }, [on]);

  const summary = (control?: Control) => {
    if (!control) return t.deck.empty;
    if (control.wheel.type !== "none") return t.wheel[control.wheel.type];
    return control.press.map((action) => describe(action, profiles)).join(" → ") || t.deck.empty;
  };

  return (
    <div className="split">
      <div className="stack">
        <div className="row">
          <button
            type="button"
            className={settings.enabled ? "" : "primary"}
            onClick={() => set({ enabled: !settings.enabled })}
          >
            {settings.enabled ? t.gestures.turnOff : t.gestures.turnOn}
          </button>
          <select
            aria-label={t.gestures.camera}
            value={settings.source}
            onChange={(event) => set({ source: event.target.value as GestureSettings["source"] })}
          >
            {Object.entries(t.gestures.sources).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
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
        </div>
        <p className="muted">{t.gestures.privacy}</p>

        {settings.enabled && (
          <>
            <canvas className="preview" ref={canvas} aria-label={t.gestures.preview} />
            <p role="note">
              {status.camera !== "on"
                ? t.gestures.starting
                : status.seen
                  ? `${gestureName(status.seen.gesture)} (${Math.round(status.seen.score * 100)} %)`
                  : t.gestures.noHand}
              {on && <span className="muted"> · {status.fps.toFixed(0)} fps</span>}
            </p>
            {status.armed && <p className="armed">{t.gestures.armed}</p>}
            {status.last && (
              <p className="muted">
                {t.gestures.last}: {gestureName(status.last.id)}
              </p>
            )}
          </>
        )}

        <fieldset className="actions">
          <legend>{t.gestures.sensitivity}</legend>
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
          <label>
            {t.gestures.activation}{" "}
            <select
              value={settings.activation}
              onChange={(event) =>
                set({ activation: event.target.value as GestureSettings["activation"] })
              }
            >
              {Object.entries(t.gestures.activations).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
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
              {[0, 1, 2, 3].map((index) => (
                <option key={index} value={index}>
                  {t.deck.button} {index + 1}
                </option>
              ))}
            </select>
          )}
          <p className="muted">{t.gestures.activationHelp[settings.activation]}</p>
        </fieldset>
      </div>

      <div className="stack">
        <h2>
          {t.gestures.title}: {profile.name}
        </h2>
        <div className="gestures">
          {GESTURES.map((id) => {
            const isActivation =
              settings.activation === "gesture" && settings.activationGesture === id;
            return (
              <button
                type="button"
                key={id}
                disabled={isActivation}
                aria-pressed={selected === id}
                onClick={() => setSelected(selected === id ? null : id)}
              >
                <b>{gestureName(id)}</b>
                <span className="muted">
                  {isActivation ? t.gestures.isActivation : summary(profile.gestures[id])}
                </span>
              </button>
            );
          })}
        </div>
        {selected && (
          <ControlEditor
            key={`${profile.id}/${selected}`}
            kind={selected === "pinch" ? "pinch" : "gesture"}
            title={gestureName(selected)}
            control={profile.gestures[selected] ?? EMPTY_CONTROL}
            onChange={(control) => onControl(selected, control)}
          />
        )}
      </div>
    </div>
  );
}

export function gestureName(id: string): string {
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
