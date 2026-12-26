import { ClipboardPaste, Copy, FlaskConical } from "lucide-react";
import { useState } from "react";
import { runActions } from "../api";
import { EMPTY_CONTROL, newLed, type Action, type Control, type Led, type Wheel } from "../config";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { ActionList } from "./ActionList";
import { ConfirmButton } from "./ConfirmButton";
import { IconButton } from "./IconButton";
import { IconPicker } from "./IconPicker";
import { Segmented } from "./Segmented";
import { SuggestInput } from "./SuggestInput";

const TEST_DELAY = 2000;
type Trigger = "press" | "double" | "long";
const TITLES = { press: "onPress", double: "onDouble", long: "onLong" } as const;

export function ControlEditor({
  title,
  kind,
  control,
  onChange,
  onCopy,
  onPaste,
}: {
  title: string;
  kind: "button" | "wheel" | "gesture" | "pinch";
  control: Control;
  onChange: (control: Control) => void;
  onCopy?: () => void;
  /** Si hay algo copiado que sirva aquí. */
  onPaste?: () => void;
}) {
  const { wheel, led } = control;
  const { obs } = useDeck();
  const [trigger, setTrigger] = useState<Trigger>("press");
  const [testing, setTesting] = useState(false);
  const isWheel = kind === "wheel" || kind === "pinch";
  const isGesture = kind === "gesture" || kind === "pinch";
  const { alternate } = control;
  const [editSecond, setEditSecond] = useState(false);
  const second = editSecond ? alternate : null;
  const actions = second ? second.press : control[trigger];
  const setActions = (actions: Action[]) =>
    onChange(
      second
        ? { ...control, alternate: { ...second, press: actions } }
        : { ...control, [trigger]: actions },
    );
  /** Nombre o icono, del estado que se esté editando. */
  const setLook = (look: { label?: string; icon?: string }) =>
    onChange(second ? { ...control, alternate: { ...second, ...look } } : { ...control, ...look });
  const setTwoStates = (on: boolean) => {
    setEditSecond(on);
    // El LED indica el estado, si no se usa para otra cosa
    const [from, to]: Led["type"][] = on ? ["pressed", "alternate"] : ["alternate", "pressed"];
    onChange({
      ...control,
      alternate: on ? { label: "", icon: "", press: [] } : null,
      led: led.type === from ? newLed(to) : led,
    });
  };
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
        {onCopy && (
          <IconButton icon={Copy} label={t.editor.copy} shortcut="Ctrl+C" onClick={onCopy} />
        )}
        {onPaste && (
          <IconButton
            icon={ClipboardPaste}
            label={t.editor.paste}
            shortcut="Ctrl+V"
            onClick={onPaste}
          />
        )}
        {JSON.stringify(control) !== JSON.stringify(EMPTY_CONTROL) && (
          <ConfirmButton label={t.editor.clear} onConfirm={() => onChange(EMPTY_CONTROL)} />
        )}
      </div>

      {kind === "button" && (
        <div className="stack">
          <label className="setting">
            {t.editor.twoStates}
            <input
              type="checkbox"
              checked={!!alternate}
              onChange={(event) => setTwoStates(event.target.checked)}
            />
          </label>
          {alternate && (
            <>
              <Segmented
                label={t.editor.state}
                value={second ? "2" : "1"}
                onChange={(state) => setEditSecond(state === "2")}
                options={(["1", "2"] as const).map((id) => ({
                  id,
                  name: `${t.editor.state} ${id}`,
                }))}
              />
              <p className="muted">{t.editor.twoStatesHelp}</p>
            </>
          )}
        </div>
      )}

      {!isGesture && (
        <IconPicker icon={(second ?? control).icon} onChange={(icon) => setLook({ icon })}>
          <label className="field grow">
            {second ? t.editor.alternateLabel : t.editor.label}
            <input
              value={(second ?? control).label}
              placeholder={second ? control.label || t.editor.sameLabel : undefined}
              maxLength={40}
              onChange={(event) => setLook({ label: event.target.value })}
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
          {kind === "button" && !second && (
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
            key={second ? "alternate" : trigger}
            title={
              second
                ? t.editor.onPressAlternate
                : isGesture
                  ? t.editor.onGesture
                  : t.editor[TITLES[trigger]]
            }
            actions={actions}
            onChange={setActions}
          />
          {!second && trigger === "double" && actions.length > 0 && (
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
                  {Object.entries(t.led)
                    .filter(([type]) => alternate || type !== "alternate")
                    .map(([type, name]) => (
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
