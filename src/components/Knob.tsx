const START = -135;
const SWEEP = 270;
const RADIUS = 52;
const LENGTH = 2 * Math.PI * RADIUS;

/** La rueda, girada como la de verdad. `value`, de 0 a 1. */
export function Knob({ value }: { value: number }) {
  const arc = (part: number) => `${(LENGTH * SWEEP * part) / 360} ${LENGTH}`;
  const rotate = (degrees: number) => `rotate(${degrees} 60 60)`;
  return (
    <svg className="knob" viewBox="0 0 120 120" aria-hidden>
      <g fill="none" strokeWidth="6" strokeLinecap="round">
        <circle
          className="knob-track"
          cx="60"
          cy="60"
          r={RADIUS}
          strokeDasharray={arc(1)}
          transform={rotate(START - 90)}
        />
        {value > 0 && (
          <circle
            className="knob-value"
            cx="60"
            cy="60"
            r={RADIUS}
            strokeDasharray={arc(value)}
            transform={rotate(START - 90)}
          />
        )}
      </g>
      <circle className="knob-cap" cx="60" cy="60" r="38" />
      <line
        className="knob-mark"
        x1="60"
        y1="28"
        x2="60"
        y2="42"
        transform={rotate(START + SWEEP * value)}
      />
    </svg>
  );
}
