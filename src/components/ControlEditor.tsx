import { runActions } from "../api";
import { EMPTY_CONTROL, type Control, type Led, type Wheel } from "../config";
import { t } from "../i18n";
import { ActionList } from "./ActionList";

const ICONS = "🎙️ 🔇 🔊 ⏯️ ⏭️ ⏮️ 🎬 🎥 🔴 📡 💡 🌐 📁 📝 📷 🎮 💬 📧 🔒 🏠 ⭐ 🦉".split(" ");
const TEST_DELAY = 2000;

export function ControlEditor({
  title,
  isWheel,
  control,
  onChange,
}: {
  title: string;
  isWheel: boolean;
  control: Control;
  onChange: (control: Control) => void;
}) {
  const { wheel } = control;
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

      {isWheel ? (
        <>
          <label>
            {t.editor.wheel}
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
            title={t.editor.onPress}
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
          <label>
            {t.editor.led}
            <select
              value={control.led.type}
              onChange={(event) =>
                onChange({ ...control, led: { type: event.target.value as Led["type"] } })
              }
            >
              {Object.entries(t.led).map(([type, name]) => (
                <option key={type} value={type}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </section>
  );
}
