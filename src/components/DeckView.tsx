import { Plus } from "lucide-react";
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
  pressed,
  wheel,
  selected,
  onSelect,
}: {
  buttons: number;
  wheels: number;
  page: Page;
  leds: boolean[];
  pressed: ReadonlySet<number>;
  wheel: number | null;
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const { profiles } = useDeck();
  return (
    <div className="board">
      <div className="keys">
        {Array.from({ length: buttons }, (_, index) => {
          const key = `button:${index}`;
          const control = page.controls[key];
          const action = control?.press[0] ?? control?.double[0] ?? control?.long[0];
          const summary =
            control?.press.map((action) => describe(action, profiles)).join(" → ") ||
            (action ? describe(action, profiles) : t.deck.empty);
          const empty = !action && !control?.label && !control?.icon;
          return (
            <button
              type="button"
              key={key}
              className={
                "key" + (pressed.has(index) ? " pressed" : "") + (empty ? " unassigned" : "")
              }
              aria-pressed={selected === key}
              title={summary}
              onClick={() => onSelect(key)}
            >
              <small>{index + 1}</small>
              {index < leds.length && <span className={"led" + (leds[index] ? " on" : "")} />}
              {control?.icon ? (
                <Icon icon={control.icon} />
              ) : (
                <span className="icon">
                  {action ? <ActionIcon type={action.type} size={34} /> : <Plus size={28} />}
                </span>
              )}
              <span className="key-label">{control?.label || summary}</span>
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
