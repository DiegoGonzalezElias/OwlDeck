import { Channel } from "@tauri-apps/api/core";
import { Check, Download } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { installFirmware, usbPorts, type DeviceStatus } from "../api";
import { t } from "../i18n";
import { Knob } from "./Knob";

type Version = [number, number, number];
const REFRESH_MS = 2000;
/** Lo que tiene que moverse la rueda para darla por probada. */
const WHEEL_TRAVEL = 200;

const isOlder = (a: Version, b: Version) => {
  const index = a.findIndex((part, i) => part !== b[i]);
  return index >= 0 && a[index] < b[index];
};

/** Conectar la placa, instalar el firmware y probar los controles. */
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
  /** Solo la primera vez. */
  onDone?: () => void;
}) {
  const connected = status.state === "connected" ? status.hello : null;
  const outdated = connected && isOlder(connected.firmware, bundled);

  return (
    <div className="narrow">
      <header>
        <h1>{onDone ? t.setup.welcome : t.setup.title}</h1>
        {onDone && <p className="muted">{t.setup.intro}</p>}
      </header>

      <ol className="steps">
        <Step number={1} title={t.setup.connect} done={!!connected}>
          <p>
            {t.status[status.state]}
            {status.state !== "searching" && ` · ${status.port}`}
          </p>
          {status.state !== "connected" && (
            <p className="muted">
              {status.state === "searching" ? t.setup.connectHelp : t.statusHelp[status.state]}
            </p>
          )}
          {status.state === "blocked" && <p className="muted">{t.setup.linuxHelp}</p>}
        </Step>

        <Step number={2} title={t.setup.firmware} done={!!connected && !outdated}>
          {connected ? (
            <p>
              {t.setup.installed} {connected.firmware.join(".")}.{" "}
              {outdated ? `${t.setup.outdated} ${bundled.join(".")}.` : t.setup.upToDate}
            </p>
          ) : (
            <p className="muted">{t.setup.missing}</p>
          )}
          <Installer needed={!connected || !!outdated} />
        </Step>

        <Step number={3} title={t.setup.test}>
          {connected ? (
            <ControlTest buttons={connected.buttons} pressed={pressed} wheel={wheel} />
          ) : (
            <p className="muted">{t.setup.testLater}</p>
          )}
        </Step>
      </ol>

      {onDone && (
        <div>
          <button type="button" className="primary" onClick={onDone}>
            {connected ? t.setup.finish : t.setup.skip}
          </button>
        </div>
      )}
    </div>
  );
}

function Step({
  number,
  title,
  done = false,
  children,
}: {
  number: number;
  title: string;
  done?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={"card step" + (done ? " done" : "")}>
      <span className="step-mark">{done ? <Check size={18} /> : number}</span>
      <div className="stack grow">
        <h2>{title}</h2>
        {children}
      </div>
    </li>
  );
}

/** Si no hace falta, queda plegado. Sigue montado mientras instala, aunque la placa se desconecte. */
function Installer({ needed }: { needed: boolean }) {
  const [open, setOpen] = useState(false);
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

  const working = percent !== null;
  if (!needed && !open && !working) {
    return (
      <div className="row">
        <button type="button" className="quiet" onClick={() => setOpen(true)}>
          {t.setup.reinstall}
        </button>
        {result && <p role="note">{result.text}</p>}
      </div>
    );
  }
  return (
    <>
      <p className="muted">{ports.length ? t.setup.warning : t.setup.noPorts}</p>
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
        <button
          type="button"
          className="primary"
          disabled={!port || working}
          onClick={() => void install()}
        >
          <Download size={16} /> {t.setup.install}
        </button>
      </div>
      {working && (
        <label className="field">
          {t.setup.installing} {percent} %
          <progress max={100} value={percent} />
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
          <span key={index} className={"chip" + (tested.has(index) ? " good" : "")}>
            {tested.has(index) && "✓ "}
            {t.deck.button} {index + 1}
          </span>
        ))}
        <span className={"chip" + (wheelDone ? " good" : "")}>
          {wheelDone && "✓ "}
          {t.deck.wheel}
        </span>
        <Knob value={(wheel ?? 0) / 1000} />
      </div>
    </>
  );
}
