import { Plus } from "lucide-react";
import { useState, type DragEvent } from "react";
import type { Page } from "../config";
import { describe } from "../describe";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";
import { ActionIcon } from "./ActionIcon";
import { Icon } from "./Icon";
import { Knob } from "./Knob";

/** La placa: teclas con su LED, y ruedas. */
export function DeckView({
  buttons,
  wheels,
  page,
  leds,
  alternated,
  pressed,
  wheel,
  selected,
  onSelect,
  onDrop,
}: {
  buttons: number;
  wheels: number;
  page: Page;
  leds: boolean[];
  /** Botones en su segundo estado. */
  alternated: string[];
  pressed: ReadonlySet<number>;
  wheel: number | null;
  selected: string | null;
  onSelect: (key: string) => void;
  onDrop: (from: string, to: string, copy: boolean) => void;
}) {
  const { profiles } = useDeck();
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const endDrag = () => {
    setDragged(null);
    setOver(null);
  };
  const dragOver = (event: DragEvent, key: string) => {
    if (!dragged || dragged === key) return;
    event.preventDefault(); // permite soltar aquí
    event.dataTransfer.dropEffect = event.ctrlKey ? "copy" : "move";
    setOver(key);
  };
  return (
    <div className="board">
      <div className="keys">
        {Array.from({ length: buttons }, (_, index) => {
          const key = `button:${index}`;
          const control = page.controls[key];
          const second = alternated.includes(key) ? control?.alternate : null;
          const press = second ? second.press : (control?.press ?? []);
          const label = second?.label || control?.label;
          const icon = second?.icon || control?.icon;
          const action = press[0] ?? control?.double[0] ?? control?.long[0];
          const summary =
            press.map((action) => describe(action, profiles)).join(" → ") ||
            (action ? describe(action, profiles) : t.deck.empty);
          const empty = !action && !label && !icon;
          return (
            <button
              type="button"
              key={key}
              className={
                "key" +
                (pressed.has(index) ? " pressed" : "") +
                (empty ? " unassigned" : "") +
                (dragged === key ? " dragged" : "") +
                (over === key ? " drop" : "")
              }
              draggable={!empty}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "copyMove";
                event.dataTransfer.setData("text/plain", label || summary);
                setDragged(key);
              }}
              onDragOver={(event) => dragOver(event, key)}
              onDragLeave={() => setOver(null)}
              onDragEnd={endDrag}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged && dragged !== key) onDrop(dragged, key, event.ctrlKey);
                endDrag();
              }}
              aria-pressed={selected === key}
              title={summary}
              onClick={() => onSelect(key)}
            >
              <small>{index + 1}</small>
              {index < leds.length && <span className={"led" + (leds[index] ? " on" : "")} />}
              {icon ? (
                <Icon icon={icon} />
              ) : (
                <span className="icon">
                  {action ? <ActionIcon type={action.type} size={34} /> : <Plus size={28} />}
                </span>
              )}
              <span className="key-label">{label || summary}</span>
              {control?.alternate && (
                <span className="states" aria-hidden>
                  <i className={second ? "" : "on"} />
                  <i className={second ? "on" : ""} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {Array.from({ length: wheels }, (_, index) => {
        const key = `wheel:${index}`;
        const control = page.controls[key];
        const summary = t.wheel[control?.wheel.type ?? "none"];
        return (
          <button
            type="button"
            key={key}
            className="wheel"
            aria-pressed={selected === key}
            title={summary}
            onClick={() => onSelect(key)}
          >
            <small>{t.deck.wheel}</small>
            <Knob value={(wheel ?? 0) / 1000} />
            <span className="key-label">
              {control?.icon && <Icon icon={control.icon} />} {control?.label || summary}
            </span>
          </button>
        );
      })}
    </div>
  );
}
