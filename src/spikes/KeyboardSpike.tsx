// Prueba 3 del roadmap. Pantalla temporal: se borra al cerrar la Fase 0.
import { invoke } from "@tauri-apps/api/core";
import { useRef, useState } from "react";

const DELAY = 3;
const TEXT = "ñ Ñ á é í ó ú ü ¿Qué? ¡Sí! € ç @ # \\ | { } [ ] « » 🦉\nsegunda línea";

const FUNCTION_KEYS = Array.from({ length: 12 }, (_, index) => [`F${index + 13}`]);
const COMBOS = [...FUNCTION_KEYS, ["Control", "Shift", "F13"], ["Control", "Alt", "F24"]];

const MEDIA: Record<string, string> = {
  AudioVolumeDown: "Volumen −",
  AudioVolumeUp: "Volumen +",
  AudioVolumeMute: "Silencio",
  MediaPlayPause: "Reproducir / pausa",
  MediaTrackPrevious: "Anterior",
  MediaTrackNext: "Siguiente",
};

interface Check {
  sent: string;
  received: string;
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Envía una combinación a esta ventana y devuelve la que llega. */
async function checkCombo(keys: string[]): Promise<Check> {
  let received = "";
  const listen = (event: KeyboardEvent) => {
    event.preventDefault();
    if (["Control", "Shift", "Alt"].includes(event.key)) return;
    const modifiers = [
      event.ctrlKey && "Control",
      event.shiftKey && "Shift",
      event.altKey && "Alt",
    ].filter(Boolean);
    received += [...modifiers, event.key].join("+");
  };
  window.addEventListener("keydown", listen, true);
  try {
    await invoke("spike_keys", { keys, delay: null });
    await wait(80);
  } finally {
    window.removeEventListener("keydown", listen, true);
  }
  return { sent: keys.join("+"), received };
}

export default function KeyboardSpike({ onBack }: { onBack: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(TEXT);
  const [checks, setChecks] = useState<Check[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, done = "") => {
    setBusy(true);
    setMessage("");
    try {
      await action();
      setMessage(done);
    } catch (error) {
      console.error(error);
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };

  const checkHere = async () => {
    setChecks([]);
    const results: Check[] = [];
    for (const keys of COMBOS) results.push(await checkCombo(keys));

    area.current!.value = "";
    area.current!.focus();
    await invoke("spike_text", { text: TEXT, delay: null });
    await wait(300);
    results.push({ sent: TEXT, received: area.current!.value });
    setChecks(results);
  };

  const failed = checks.filter((check) => check.sent !== check.received).length;

  return (
    <main className="spike">
      <h1>Prueba de teclado</h1>

      <h2>1. En esta ventana</h2>
      <div className="spike-controls">
        <button disabled={busy} onClick={() => run(checkHere)}>
          Comprobar F13-F24 y texto
        </button>
      </div>
      <textarea ref={area} rows={3} cols={60} aria-label="Texto recibido" readOnly={!busy} />
      {checks.length > 0 && (
        <>
          <p className="status">
            {failed === 0 ? `Todo bien: ${checks.length} de ${checks.length}` : `Fallan ${failed}`}
          </p>
          {checks
            .filter((check) => check.sent !== check.received)
            .map((check) => (
              <p key={check.sent}>
                Enviado «{check.sent}», recibido «{check.received || "nada"}»
              </p>
            ))}
        </>
      )}

      <h2>2. En otra aplicación</h2>
      <p className="muted">
        Pulsa un botón y haz clic en la otra aplicación, por ejemplo el Bloc de notas. Tienes{" "}
        {DELAY} s.
      </p>
      <textarea
        rows={3}
        cols={60}
        aria-label="Texto que se enviará"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="spike-controls">
        <button
          disabled={busy}
          onClick={() => run(() => invoke("spike_text", { text, delay: DELAY }), "Texto enviado")}
        >
          Escribir texto
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run(() => invoke("spike_keys", { keys: ["F13"], delay: DELAY }), "F13 enviada")
          }
        >
          Enviar F13
        </button>
      </div>

      <h2>3. Multimedia</h2>
      <div className="spike-controls">
        {Object.entries(MEDIA).map(([key, label]) => (
          <button
            key={key}
            disabled={busy}
            onClick={() => run(() => invoke("spike_keys", { keys: [key], delay: null }))}
          >
            {label}
          </button>
        ))}
      </div>

      {message && <p role="status">{message}</p>}
      <button onClick={onBack} disabled={busy}>
        Volver
      </button>
    </main>
  );
}
