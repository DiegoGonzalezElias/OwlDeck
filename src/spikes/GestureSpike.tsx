// Pruebas 1 y 2 del roadmap. Pantalla temporal: se borra al cerrar la Fase 0.
import { DrawingUtils, GestureRecognizer } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import modelAssetPath from "../assets/models/gesture_recognizer.task?url";
import { startBoardVideo, type VideoStats } from "./boardVideo";
import { Meter, type Summary } from "./meter";

type Delegate = "GPU" | "CPU";
type Source = "webcam" | "board-gray" | "board-color";
type Mode = "visible" | "minimize" | "hide";

interface Result extends Summary {
  source: Source;
  delegate: Delegate;
  mode: Mode;
}

const SOURCES: Record<Source, string> = {
  webcam: "Webcam",
  "board-gray": "ESP32, blanco y negro",
  "board-color": "ESP32, color",
};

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

/** Abre la webcam y avisa de cada fotograma nuevo. Devuelve cómo pararla. */
async function startWebcam(video: HTMLVideoElement, onFrame: () => void) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480 },
  });
  const ticker = new Worker(new URL("./ticker.worker.ts", import.meta.url), { type: "module" });
  const stop = () => {
    ticker.terminate();
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };

  try {
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    stop();
    throw error;
  }

  let lastFrame = -1;
  ticker.onmessage = () => {
    // currentTime no sirve: avanza aunque la cámara no haya dado otro fotograma.
    const frame = video.getVideoPlaybackQuality().totalVideoFrames;
    if (frame === lastFrame) return;
    lastFrame = frame;
    onFrame();
  };
  return stop;
}

/** Reconoce el gesto en cada fotograma de la cámara elegida. Devuelve cómo pararlo. */
async function startRecognition(
  source: Source,
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  delegate: Delegate,
  onFrame: (begin: number, end: number, gesture: string) => void,
  onStats: (stats: VideoStats) => void,
  onError: (error: unknown) => void,
) {
  const recognizer = await GestureRecognizer.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numHands: 1 },
  );
  const context = canvas.getContext("2d")!;
  const drawing = new DrawingUtils(context);
  let stopSource = () => {};
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    stopSource();
    context.clearRect(0, 0, canvas.width, canvas.height);
    drawing.close();
    recognizer.close();
  };
  const fail = (error: unknown) => {
    stop();
    onError(error);
  };

  const process = (image: HTMLVideoElement | ImageBitmap) => {
    try {
      const begin = performance.now();
      const result = recognizer.recognizeForVideo(image, begin);
      const end = performance.now();

      const isVideo = image instanceof HTMLVideoElement;
      const width = isVideo ? image.videoWidth : image.width;
      const height = isVideo ? image.videoHeight : image.height;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.clearRect(0, 0, width, height);
      if (!isVideo) context.drawImage(image, 0, 0); // el vídeo de la webcam ya se ve debajo
      const scale = width / 640;
      for (const hand of result.landmarks) {
        drawing.drawConnectors(hand, GestureRecognizer.HAND_CONNECTIONS, {
          color: "#38bdf8",
          lineWidth: 4 * scale,
        });
        drawing.drawLandmarks(hand, { color: "#f8fafc", radius: 3 * scale, lineWidth: 4 * scale });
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
      fail(error);
    }
  };

  try {
    stopSource =
      source === "webcam"
        ? await startWebcam(video, () => process(video))
        : startBoardVideo(source === "board-gray", process, onStats, fail);
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

export default function GestureSpike({ onBack }: { onBack: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stop = useRef<(() => void) | null>(null);
  const mounted = useRef(true);
  const live = useRef<Meter | null>(null);
  const test = useRef<Meter | null>(null);

  const [source, setSource] = useState<Source>("webcam");
  const [stats, setStats] = useState<VideoStats | null>(null);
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
    setStats(null);
    setState("starting");
    try {
      const stopRecognition = await startRecognition(
        source,
        video.current!,
        canvas.current!,
        delegate,
        (begin, end, name) => {
          live.current?.add(begin, end);
          test.current?.add(begin, end);
          setGesture(name);
        },
        setStats,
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
        setResults((previous) => [...previous, { ...summary, source, delegate, mode }]);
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
          Cámara{" "}
          <select
            value={source}
            disabled={state !== "stopped"}
            onChange={(event) => setSource(event.target.value as Source)}
          >
            {Object.entries(SOURCES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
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

      {stats && (
        <p className="muted">
          Imágenes de la placa: {stats.received} recibidas, {stats.damaged} dañadas, {stats.lost}{" "}
          perdidas.
        </p>
      )}

      {results.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Cámara</th>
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
                <td>{SOURCES[result.source]}</td>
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
