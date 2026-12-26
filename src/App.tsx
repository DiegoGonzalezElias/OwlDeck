import { useEffect, useState } from "react";
import { appInfo, setLed, type AppInfo } from "./api";
import { t } from "./i18n";
import { useDevice } from "./useDevice";

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [leds, setLeds] = useState<Record<number, boolean>>({});
  const { status, pressed, wheel } = useDevice();

  useEffect(() => {
    appInfo()
      .then(setInfo)
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  const toggleLed = (index: number) => {
    const on = !leds[index];
    setLeds({ ...leds, [index]: on });
    void setLed(index, on);
  };

  return (
    <main>
      <h1>OwlDeck</h1>
      {failed && <p role="alert">{t.coreError}</p>}
      <p className="status" role="status">
        {t.status[status.state]}
        {status.state !== "searching" && ` · ${status.port}`}
      </p>
      {status.state === "connected" && (
        <>
          <div className="keys">
            {Array.from({ length: status.hello.buttons }, (_, index) => (
              <button
                key={index}
                className={"key" + (pressed.has(index) ? " pressed" : "")}
                aria-pressed={!!leds[index]}
                onClick={() => toggleLed(index)}
              >
                {index + 1}
                <span className={"led" + (leds[index] ? " on" : "")} />
              </button>
            ))}
          </div>
          <label>
            {t.wheel} <progress max={1000} value={wheel ?? 0} />
          </label>
        </>
      )}
      <footer className="muted">
        {info && `${t.version} ${info.version}`}
        {info?.simulator && ` · ${t.simulated}`}
      </footer>
    </main>
  );
}
