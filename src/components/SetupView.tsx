import { Channel } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { installFirmware, usbPorts, type DeviceStatus } from "../api";
import { t } from "../i18n";

type Version = [number, number, number];
const REFRESH_MS = 2000;
/** Lo que tiene que moverse la rueda para darla por probada. */
const WHEEL_TRAVEL = 200;

const isOlder = (a: Version, b: Version) => {
  const index = a.findIndex((part, i) => part !== b[i]);
  return index >= 0 && a[index] < b[index];
};

/** Asistente: conectar la placa, instalar el firmware y probar los controles. */
export function SetupView({
  status,
  pressed,
  wheel,
  bundled,
  onDone,
}: {
  status: DeviceStatus;
  pressed: ReadonlySet<number>;
  wheel: number | null;
  bundled: Version;
  onDone: () => void;
}) {
  const connected = status.state === "connected" ? status.hello : null;
  const outdated = connected && isOlder(connected.firmware, bundled);

  return (
    <section className="settings">
      <h1>{t.setup.title}</h1>

      <h2>{t.setup.connect}</h2>
      <p>
        {t.status[status.state]}
        {status.state !== "searching" && ` · ${status.port}`}
      </p>
      {status.state !== "connected" && (
        <>
          <p className="muted">
            {status.state === "searching" ? t.setup.connectHelp : t.statusHelp[status.state]}
          </p>
          {status.state === "blocked" && <p className="muted">{t.setup.linuxHelp}</p>}
        </>
      )}

      <h2>{t.setup.firmware}</h2>
      {connected && (
        <p>
          {t.setup.installed} {connected.firmware.join(".")}.{" "}
          {outdated ? `${t.setup.outdated} ${bundled.join(".")}.` : t.setup.upToDate}
        </p>
      )}
      {!connected && <p className="muted">{t.setup.missing}</p>}
      <Installer />

      <h2>{t.setup.test}</h2>
      {connected ? (
        <ControlTest buttons={connected.buttons} pressed={pressed} wheel={wheel} />
      ) : (
        <p className="muted">{t.statusHelp.searching}</p>
      )}

      <div>
        <button type="button" className="primary" onClick={onDone}>
          {connected ? t.setup.finish : t.setup.skip}
        </button>
      </div>
    </section>
  );
}

function Installer() {
  const [ports, setPorts] = useState<{ port: string; name: string }[]>([]);
  const [chosen, setChosen] = useState("");
  const [percent, setPercent] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const port = ports.some((option) => option.port === chosen) ? chosen : ports[0]?.port;

  useEffect(() => {
    const refresh = () => void usbPorts().then(setPorts);
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const install = async () => {
    if (!port) return;
    setResult(null);
    setPercent(0);
    try {
      await installFirmware(port, new Channel<number>(setPercent));
      setResult({ ok: true, text: t.setup.done });
    } catch (error) {
      setResult({ ok: false, text: String(error) });
    } finally {
      setPercent(null);
    }
  };

  return (
    <>
      <p>{ports.length ? t.setup.warning : t.setup.noPorts}</p>
      <div className="row">
        {ports.length > 1 && (
          <select
            aria-label={t.setup.port}
            value={port}
            onChange={(event) => setChosen(event.target.value)}
          >
            {ports.map(({ port, name }) => (
              <option key={port} value={port}>
                {name.includes(port) || !name ? name || port : `${name} (${port})`}
              </option>
            ))}
          </select>
        )}
        <button type="button" disabled={!port || percent !== null} onClick={() => void install()}>
          {t.setup.install}
        </button>
      </div>
      {percent !== null && (
        <label>
          {t.setup.installing} <progress max={100} value={percent} /> {percent} %
        </label>
      )}
      {result && <p role={result.ok ? "note" : "alert"}>{result.text}</p>}
    </>
  );
}

function ControlTest({
  buttons,
  pressed,
  wheel,
}: {
  buttons: number;
  pressed: ReadonlySet<number>;
  wheel: number | null;
}) {
  const [tested, setTested] = useState<ReadonlySet<number>>(new Set());
  const [travel, setTravel] = useState<{ min: number; max: number } | null>(null);

  // Se apuntan durante el dibujo para no perder pulsaciones cortas
  if ([...pressed].some((index) => !tested.has(index))) {
    setTested(new Set([...tested, ...pressed]));
  }
  if (wheel !== null && (!travel || wheel < travel.min || wheel > travel.max)) {
    setTravel({
      min: Math.min(wheel, travel?.min ?? wheel),
      max: Math.max(wheel, travel?.max ?? wheel),
    });
  }
  const wheelDone = !!travel && travel.max - travel.min >= WHEEL_TRAVEL;

  return (
    <>
      <p className="muted">{t.setup.testHelp}</p>
      <div className="row">
        {Array.from({ length: buttons }, (_, index) => (
          <span key={index} className={"pill" + (tested.has(index) ? " connected" : "")}>
            {tested.has(index) && "✓ "}
            {t.deck.button} {index + 1}
          </span>
        ))}
        <span className={"pill" + (wheelDone ? " connected" : "")}>
          {wheelDone && "✓ "}
          {t.deck.wheel}
        </span>
        <progress max={1000} value={wheel ?? 0} />
      </div>
    </>
  );
}
