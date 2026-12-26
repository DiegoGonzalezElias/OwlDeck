import { useCallback, useEffect, useRef, useState } from "react";
import { cameraActive, gestureArmed, pinch, sendGesture } from "../api";
import type { CustomGesture, GestureSettings, Profile } from "../config";
import { startBoard, startWebcam, type Frame } from "./camera";
import { applyCustom, shape } from "./custom";
import { Detector, type DetectorOptions, type Hand } from "./detector";

export interface GestureStatus {
  camera: "off" | "starting" | "on";
  fps: number;
  /** Lo que se ve ahora. */
  seen: { gesture: string; score: number } | null;
  armed: boolean;
  /** Último gesto ejecutado; `count` cambia aunque se repita. */
  last: { id: string; count: number } | null;
}

const OFF: GestureStatus = { camera: "off", fps: 0, seen: null, armed: false, last: null };
/** La pantalla no necesita enterarse de cada imagen. */
const REFRESH_MS = 150;
const RECORD_MS = 8000;

const options = (settings: GestureSettings): DetectorOptions => ({
  minScore: settings.minScore,
  holdMs: settings.holdMs,
  cooldownMs: settings.cooldownMs,
  activation: settings.activation,
  activationGesture: settings.activationGesture,
});

/** Cámara y gestos. Funciona aunque la ventana esté oculta. */
export function useGestures(
  settings: GestureSettings,
  customs: CustomGesture[],
  profile: Profile,
  pressed: ReadonlySet<number>,
  onError: (error: unknown) => void,
) {
  const [status, setStatus] = useState(OFF);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latestCustoms = useRef(customs);
  const onHand = useRef<((hand: Hand | null) => void) | null>(null);
  const [detector] = useState(() => new Detector(options(settings)));
  const { enabled, source, webcam } = settings;

  useEffect(() => {
    detector.options = options(settings);
    const combines = (button: number) =>
      Object.entries(profile.gestures).some(
        ([id, { press }]) => press.length > 0 && id.endsWith(`+${button}`),
      );
    detector.buttonHeld = [...pressed].some(
      (button) =>
        (settings.activation === "button" && button === settings.activationButton) ||
        combines(button),
    );
    latestCustoms.current = customs;
  }, [detector, settings, pressed, profile, customs]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let stopCamera = () => {};
    let closeRecognizer = () => {};
    let armed = false;
    let frames = 0;
    let refreshed = performance.now();
    let measured = refreshed;
    let fps = 0;
    let last: GestureStatus["last"] = null;

    const stop = () => {
      if (stopped) return;
      stopped = true;
      stopCamera();
      closeRecognizer();
      void cameraActive(false);
      if (armed) void gestureArmed(false);
      setStatus(OFF);
    };
    const fail = (error: unknown) => {
      if (stopped) return;
      console.error(error);
      stop();
      onError(error);
    };

    const start = async () => {
      setStatus({ ...OFF, camera: "starting" });
      // Aparte: MediaPipe pesa y solo hace falta con la cámara encendida
      const { createRecognizer, drawPreview } = await import("./recognizer");
      const recognizer = await createRecognizer();
      closeRecognizer = recognizer.close;
      if (stopped) return recognizer.close();

      const onFrame = (frame: Frame) => {
        if (stopped) return;
        try {
          const now = performance.now();
          const seenHand = recognizer.recognize(frame, now);
          const hand = applyCustom(seenHand, latestCustoms.current);
          onHand.current?.(seenHand);
          // Mientras se graba un gesto no se ejecuta ninguno
          for (const event of onHand.current ? [] : detector.update(now, hand)) {
            const id = event.type === "gesture" ? event.id : "pinch";
            last = { id, count: (last?.count ?? 0) + 1 };
            void (event.type === "gesture" ? sendGesture(event.id) : pinch(event.steps));
          }
          // Con «sin activación» siempre lo está: no hay nada de lo que avisar
          const nowArmed = detector.options.activation === "gesture" && detector.isArmed(now);
          if (nowArmed !== armed) {
            armed = nowArmed;
            void gestureArmed(armed);
          }
          if (canvas.current) drawPreview(canvas.current, frame, hand);
          frames++;
          if (now - measured >= 1000) {
            fps = (frames * 1000) / (now - measured);
            frames = 0;
            measured = now;
          }
          if (now - refreshed >= REFRESH_MS) {
            refreshed = now;
            const seen = hand && { gesture: hand.gesture, score: hand.score };
            setStatus({ camera: "on", fps, seen, armed, last });
          }
        } catch (error) {
          fail(error);
        }
      };

      const stopThis =
        source === "board" ? await startBoard(onFrame) : await startWebcam(webcam, onFrame, fail);
      if (stopped) return stopThis(); // se apagó mientras se encendía
      stopCamera = stopThis;
      void cameraActive(true);
      setStatus({ ...OFF, camera: "on" });
    };

    start().catch(fail);
    return stop;
  }, [enabled, source, webcam, detector, onError]);

  /** Junta muestras de la mano para un gesto propio. */
  const record = useCallback(
    (count: number) =>
      new Promise<number[][] | null>((done) => {
        const samples: number[][] = [];
        const finish = (result: number[][] | null) => {
          clearTimeout(timer);
          onHand.current = null;
          done(result);
        };
        const timer = setTimeout(() => finish(null), RECORD_MS);
        onHand.current = (hand) => {
          if (hand) samples.push(shape(hand.points));
          if (samples.length === count) finish(samples);
        };
      }),
    [],
  );

  return { status, canvas, record };
}
