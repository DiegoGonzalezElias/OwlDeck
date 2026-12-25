// Prueba 2 del roadmap. Pantalla temporal: se borra al cerrar la Fase 0.
import { DrawingUtils, GestureRecognizer } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import modelAssetPath from "../assets/models/gesture_recognizer.task?url";
import { Meter, type Summary } from "./meter";

type Delegate = "GPU" | "CPU";
type Mode = "visible" | "minimize" | "hide";

interface Result extends Summary {
  delegate: Delegate;
  mode: Mode;
}

const MODES: Record<Mode, string> = {
  visible: "Visible",
  minimize: "Minimizada",
  hide: "Oculta",
};

const GESTURES: Record<string, string> = {
  None: "Mano sin gesto",
  Open_Palm: "Palma abierta",
  Closed_Fist: "Puño",
  Thumb_Up: "Pulgar arriba",
  Thumb_Down: "Pulgar abajo",
  Victory: "Victoria",
  Pointing_Up: "Índice arriba",
  ILoveYou: "Te quiero",
};

const SECONDS = 10;

/** Abre la cámara y procesa cada fotograma nuevo. Devuelve cómo pararlo. */
async function startRecognition(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  delegate: Delegate,
  onFrame: (begin: number, end: number, gesture: string) => void,
  onError: (error: unknown) => void,
) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480 },
  });
  const stopStream = () => {
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };

  let recognizer: GestureRecognizer;
  try {
    video.srcObject = stream;
    await video.play();
    recognizer = await GestureRecognizer.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numHands: 1 },
    );
  } catch (error) {
    stopStream();
    throw error;
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d")!;
  const drawing = new DrawingUtils(context);
  const ticker = new Worker(new URL("./ticker.worker.ts", import.meta.url), { type: "module" });

  const stop = () => {
    ticker.terminate();
    drawing.close();
    recognizer.close();
    stopStream();
  };

  let lastFrame = -1;
  ticker.onmessage = () => {
    // currentTime no sirve: avanza aunque la cámara no haya dado otro fotograma.
    const frame = video.getVideoPlaybackQuality().totalVideoFrames;
    if (frame === lastFrame) return;
    lastFrame = frame;
    try {
      const begin = performance.now();
      const result = recognizer.recognizeForVideo(video, begin);
      const end = performance.now();

      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const hand of result.landmarks) {
        drawing.drawConnectors(hand, GestureRecognizer.HAND_CONNECTIONS, { color: "#38bdf8" });
        drawing.drawLandmarks(hand, { color: "#f8fafc", radius: 3 });
      }
      const best = result.gestures[0]?.[0];
      onFrame(
        begin,
        end,
        best
          ? `${GESTURES[best.categoryName] ?? best.categoryName} (${Math.round(best.score * 100)} %)`
          : "No veo ninguna mano",
      );
    } catch (error) {
      stop();
      onError(error);
    }
  };

  return stop;
}

export default function GestureSpike({ onBack }: { onBack: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stop = useRef<(() => void) | null>(null);
  const mounted = useRef(true);
  const live = useRef<Meter | null>(null);
  const test = useRef<Meter | null>(null);

  const [delegate, setDelegate] = useState<Delegate>("CPU");
  const [state, setState] = useState<"stopped" | "starting" | "running" | "testing">("stopped");
  const [error, setError] = useState("");
  const [gesture, setGesture] = useState("");
  const [liveSummary, setLiveSummary] = useState<Summary | null>(null);
  const [results, setResults] = useState<Result[]>([]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop.current?.();
      stop.current = null;
    };
  }, []);

  useEffect(() => {
    if (state !== "running" && state !== "testing") return;
    live.current = new Meter(performance.now());
    const timer = setInterval(() => {
      const now = performance.now();
      setLiveSummary(live.current!.summary(now));
      live.current = new Meter(now);
    }, 1000);
    return () => clearInterval(timer);
  }, [state]);

  const fail = (cause: unknown) => {
    console.error(cause);
    stop.current = null;
    setState("stopped");
    setError(cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause));
  };

  const start = async () => {
    setError("");
    setState("starting");
    try {
      const stopRecognition = await startRecognition(
        video.current!,
        canvas.current!,
        delegate,
        (begin, end, name) => {
          live.current?.add(begin, end);
          test.current?.add(begin, end);
          setGesture(name);
        },
        fail,
      );
      if (!mounted.current) return stopRecognition();
      stop.current = stopRecognition;
      setState("running");
    } catch (cause) {
      fail(cause);
    }
  };

  const halt = () => {
    stop.current?.();
    stop.current = null;
    setState("stopped");
    setGesture("");
    setLiveSummary(null);
  };

  const measure = async () => {
    setState("testing");
    try {
      for (const mode of Object.keys(MODES) as Mode[]) {
        test.current = new Meter(performance.now());
        if (mode === "visible") await new Promise((done) => setTimeout(done, SECONDS * 1000));
        else await invoke("spike_hide_window", { minimize: mode === "minimize", seconds: SECONDS });
        const summary = test.current.summary(performance.now());
        if (!stop.current) return; // se detuvo a mitad: la medición no vale
        setResults((previous) => [...previous, { ...summary, delegate, mode }]);
      }
      setState("running");
    } catch (cause) {
      stop.current?.();
      fail(cause);
    } finally {
      test.current = null;
    }
  };

  const active = state === "running" || state === "testing";

  return (
    <main className="spike">
      <h1>Prueba de gestos</h1>
      <p className="muted">El vídeo se procesa en este PC. No se guarda ni se envía.</p>

      <div className="spike-video">
        <video ref={video} muted playsInline />
        <canvas ref={canvas} />
      </div>

      {error && <p role="alert">{error}</p>}
      <p className="status">{active ? gesture : state === "starting" ? "Iniciando…" : "Parada"}</p>
      {active && liveSummary && (
        <p className="muted">
          {liveSummary.fps.toFixed(0)} fps · {liveSummary.averageMs.toFixed(1)} ms por fotograma
        </p>
      )}

      <div className="spike-controls">
        <label>
          Procesar con{" "}
          <select
            value={delegate}
            disabled={state !== "stopped"}
            onChange={(event) => setDelegate(event.target.value as Delegate)}
          >
            <option value="GPU">Gráfica (GPU)</option>
            <option value="CPU">Procesador (CPU)</option>
          </select>
        </label>
        {active ? (
          <button onClick={halt}>Parar cámara</button>
        ) : (
          <button onClick={start} disabled={state === "starting"}>
            Encender cámara
          </button>
        )}
        <button onClick={measure} disabled={state !== "running"}>
          Medir {SECONDS * 3} s
        </button>
        <button onClick={onBack} disabled={state === "testing"}>
          Volver
        </button>
      </div>
      <p className="muted">
        Al medir, la ventana se minimiza y después desaparece, {SECONDS} s cada vez. Vuelve sola.
      </p>

      {results.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Ventana</th>
              <th>Proceso</th>
              <th>fps</th>
              <th>ms por fotograma</th>
              <th>Pausa más larga</th>
            </tr>
          </thead>
          <tbody>
            {results.map((result, index) => (
              <tr key={index}>
                <td>{MODES[result.mode]}</td>
                <td>{result.delegate}</td>
                <td>{result.fps.toFixed(1)}</td>
                <td>{result.averageMs.toFixed(1)}</td>
                <td>{result.longestGapMs.toFixed(0)} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
