import type { Page } from "../config";
import { describe } from "../describe";
import { useDeck } from "../DeckContext";
import { t } from "../i18n";

/** Los controles de la placa, como están en la protoboard. */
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
    <div className="deck">
      {Array.from({ length: buttons }, (_, index) => {
        const key = `button:${index}`;
        const control = page.controls[key];
        const summary =
          control?.press.map((action) => describe(action, profiles)).join(" → ") || t.deck.empty;
        return (
          <button
            type="button"
            key={key}
            className={"key" + (pressed.has(index) ? " pressed" : "")}
            aria-pressed={selected === key}
            title={summary}
            onClick={() => onSelect(key)}
          >
            <small>{index + 1}</small>
            {index < leds.length && <span className={"led" + (leds[index] ? " on" : "")} />}
            <span className="icon">{control?.icon}</span>
            <span>{control?.label || summary}</span>
          </button>
        );
      })}
      {Array.from({ length: wheels }, (_, index) => {
        const key = `wheel:${index}`;
        const control = page.controls[key];
        const summary = t.wheel[control?.wheel.type ?? "none"];
        return (
          <button
            type="button"
            key={key}
            className="key wheel"
            aria-pressed={selected === key}
            title={summary}
            onClick={() => onSelect(key)}
          >
            <small>{t.deck.wheel}</small>
            <span className="icon">{control?.icon}</span>
            <span>{control?.label || summary}</span>
            <progress max={1000} value={wheel ?? 0} />
          </button>
        );
      })}
    </div>
  );
}
