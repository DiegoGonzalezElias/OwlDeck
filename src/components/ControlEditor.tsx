import { FlaskConical } from "lucide-react";
import { useState } from "react";
import { runActions } from "../api";
import { EMPTY_CONTROL, newLed, type Control, type Led, type Wheel } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { ActionList } from "./ActionList";
import { ConfirmButton } from "./ConfirmButton";
import { IconPicker } from "./IconPicker";
import { Segmented } from "./Segmented";
import { SuggestInput } from "./SuggestInput";

const TEST_DELAY = 2000;
type Trigger = "press" | "double" | "long";
const TITLES = { press: t.editor.onPress, double: t.editor.onDouble, long: t.editor.onLong };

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
  const [trigger, setTrigger] = useState<Trigger>("press");
  const [testing, setTesting] = useState(false);
  const isWheel = kind === "wheel" || kind === "pinch";
  const isGesture = kind === "gesture" || kind === "pinch";
  const actions = control[trigger];
  const setWheel = (type: Wheel["type"]) =>
    onChange({ ...control, wheel: type === "steps" ? { type, up: [], down: [] } : { type } });

  const test = () => {
    setTesting(true);
    setTimeout(() => {
      setTesting(false);
      void runActions(actions);
    }, TEST_DELAY);
  };

  return (
    <section className="editor" aria-label={title}>
      <div className="row">
        <h2 className="grow">{title}</h2>
        {JSON.stringify(control) !== JSON.stringify(EMPTY_CONTROL) && (
          <ConfirmButton label={t.editor.clear} onConfirm={() => onChange(EMPTY_CONTROL)} />
        )}
      </div>

      {!isGesture && (
        <IconPicker icon={control.icon} onChange={(icon) => onChange({ ...control, icon })}>
          <label className="field grow">
            {t.editor.label}
            <input
              value={control.label}
              maxLength={40}
              onChange={(event) => onChange({ ...control, label: event.target.value })}
            />
          </label>
        </IconPicker>
      )}

      {isWheel ? (
        <>
          <label className="field">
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
              <h3>{t.editor.up}</h3>
              <ActionList
                title={t.editor.up}
                actions={wheel.up}
                onChange={(up) => onChange({ ...control, wheel: { ...wheel, up } })}
              />
              <h3>{t.editor.down}</h3>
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
          {kind === "button" && (
            <Segmented<Trigger>
              label={t.editor.trigger}
              value={trigger}
              onChange={setTrigger}
              options={(["press", "double", "long"] as const).map((id) => ({
                id,
                name: (
                  <>
                    {t.editor.triggers[id]}
                    {control[id].length > 0 && <span className="count">{control[id].length}</span>}
                  </>
                ),
              }))}
            />
          )}
          <ActionList
            key={trigger}
            title={isGesture ? t.editor.onGesture : TITLES[trigger]}
            actions={actions}
            onChange={(actions) => onChange({ ...control, [trigger]: actions })}
          />
          {trigger === "double" && actions.length > 0 && (
            <p className="muted">{t.editor.delayed}</p>
          )}
          {actions.length > 0 && (
            <div className="row">
              <button type="button" disabled={testing} onClick={test}>
                <FlaskConical size={16} /> {testing ? t.editor.testing : t.editor.test}
              </button>
              <p className="muted grow">{t.editor.testHelp}</p>
            </div>
          )}
          {kind === "button" && (
            <div className="group">
              <label className="field">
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
            </div>
          )}
        </>
      )}
    </section>
  );
}
