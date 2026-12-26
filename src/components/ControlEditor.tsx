import { runActions } from "../api";
import { EMPTY_CONTROL, newLed, type Control, type Led, type Wheel } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { ActionList } from "./ActionList";
import { SuggestInput } from "./SuggestInput";

const ICONS = "🎙️ 🔇 🔊 ⏯️ ⏭️ ⏮️ 🎬 🎥 🔴 📡 💡 🌐 📁 📝 📷 🎮 💬 📧 🔒 🏠 ⭐ 🦉".split(" ");
const TEST_DELAY = 2000;

export function ControlEditor({
  title,
  kind,
  control,
  onChange,
}: {
  title: string;
  kind: "button" | "wheel" | "gesture" | "pinch";
  control: Control;
  onChange: (control: Control) => void;
}) {
  const { wheel, led } = control;
  const { obs } = useDeck();
  const isWheel = kind === "wheel" || kind === "pinch";
  const isGesture = kind === "gesture" || kind === "pinch";
  const setWheel = (type: Wheel["type"]) =>
    onChange({ ...control, wheel: type === "steps" ? { type, up: [], down: [] } : { type } });

  return (
    <section className="editor" aria-label={title}>
      <div className="row">
        <h2>{title}</h2>
        <span className="spacer" />
        <button type="button" className="small" onClick={() => onChange(EMPTY_CONTROL)}>
          {t.editor.clear}
        </button>
      </div>

      {!isGesture && (
        <>
          <div className="row">
            <label className="grow">
              {t.editor.label}
              <input
                value={control.label}
                maxLength={40}
                onChange={(event) => onChange({ ...control, label: event.target.value })}
              />
            </label>
            <label>
              {t.editor.icon}
              <input
                className="icon-input"
                value={control.icon}
                maxLength={8}
                onChange={(event) => onChange({ ...control, icon: event.target.value })}
              />
            </label>
          </div>
          <div className="icons">
            {ICONS.map((icon) => (
              <button
                type="button"
                key={icon}
                aria-label={`${t.editor.icon} ${icon}`}
                onClick={() => onChange({ ...control, icon })}
              >
                {icon}
              </button>
            ))}
          </div>
        </>
      )}

      {isWheel ? (
        <>
          <label>
            {kind === "pinch" ? t.editor.pinch : t.editor.wheel}
            <select
              value={wheel.type}
              onChange={(event) => setWheel(event.target.value as Wheel["type"])}
            >
              {Object.entries(t.wheel).map(([type, name]) => (
                <option key={type} value={type}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {wheel.type === "steps" && (
            <>
              <ActionList
                title={t.editor.up}
                actions={wheel.up}
                onChange={(up) => onChange({ ...control, wheel: { ...wheel, up } })}
              />
              <ActionList
                title={t.editor.down}
                actions={wheel.down}
                onChange={(down) => onChange({ ...control, wheel: { ...wheel, down } })}
              />
            </>
          )}
        </>
      ) : (
        <>
          <ActionList
            title={isGesture ? t.editor.onGesture : t.editor.onPress}
            actions={control.press}
            onChange={(press) => onChange({ ...control, press })}
          />
          {control.press.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setTimeout(() => void runActions(control.press), TEST_DELAY)}
              >
                {t.editor.test}
              </button>
              <p className="muted">{t.editor.testHelp}</p>
            </div>
          )}
          {kind === "button" && (
            <>
              <ActionList
                title={t.editor.onDouble}
                actions={control.double}
                onChange={(double) => onChange({ ...control, double })}
              />
              {control.double.length > 0 && <p className="muted">{t.editor.delayed}</p>}
              <ActionList
                title={t.editor.onLong}
                actions={control.long}
                onChange={(long) => onChange({ ...control, long })}
              />
              <label>
                {t.editor.led}
                <select
                  value={led.type}
                  onChange={(event) =>
                    onChange({ ...control, led: newLed(event.target.value as Led["type"]) })
                  }
                >
                  {Object.entries(t.led).map(([type, name]) => (
                    <option key={type} value={type}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {led.type === "obsScene" && (
                <SuggestInput
                  label={t.obs.scene}
                  options={obs.scenes}
                  value={led.name}
                  onChange={(name) => onChange({ ...control, led: { ...led, name } })}
                />
              )}
              {led.type === "obsMuted" && (
                <SuggestInput
                  label={t.obs.input}
                  options={obs.inputs}
                  value={led.input}
                  onChange={(input) => onChange({ ...control, led: { ...led, input } })}
                />
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
