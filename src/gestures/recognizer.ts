import { GestureRecognizer } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import modelAssetPath from "../assets/models/gesture_recognizer.task?url";
import type { Frame } from "./camera";
import type { Hand } from "./detector";

/** Reconoce la mano con MediaPipe, en este equipo. */
export async function createRecognizer() {
  const recognizer = await GestureRecognizer.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    // Con GPU fallaba en algunas imágenes (ver docs/prueba-2-gestos.md)
    { baseOptions: { modelAssetPath, delegate: "CPU" }, runningMode: "VIDEO", numHands: 1 },
  );
  return {
    recognize(frame: Frame, time: number): Hand | null {
      const { gestures, landmarks } = recognizer.recognizeForVideo(frame, time);
      const best = gestures[0]?.[0];
      if (!best || !landmarks[0]) return null;
      return { gesture: best.categoryName, score: best.score, points: landmarks[0] };
    },
    close: () => recognizer.close(),
  };
}

/** Dibuja la imagen y los puntos de la mano. */
export function drawPreview(canvas: HTMLCanvasElement, frame: Frame, hand: Hand | null) {
  const isVideo = frame instanceof HTMLVideoElement;
  const width = isVideo ? frame.videoWidth : frame.width;
  const height = isVideo ? frame.videoHeight : frame.height;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(frame, 0, 0);
  if (!hand) return;
  context.strokeStyle = "#38bdf8";
  context.lineWidth = width / 160;
  context.beginPath();
  for (const { start, end } of GestureRecognizer.HAND_CONNECTIONS) {
    context.moveTo(hand.points[start].x * width, hand.points[start].y * height);
    context.lineTo(hand.points[end].x * width, hand.points[end].y * height);
  }
  context.stroke();
  context.fillStyle = "#f8fafc";
  for (const { x, y } of hand.points) {
    context.beginPath();
    context.arc(x * width, y * height, width / 130, 0, Math.PI * 2);
    context.fill();
  }
}
