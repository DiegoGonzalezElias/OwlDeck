import { Channel } from "@tauri-apps/api/core";
import { startBoardCamera, stopBoardCamera } from "../api";
import { t } from "../i18n";

export type Frame = HTMLVideoElement | ImageBitmap;
type OnFrame = (frame: Frame) => void;
type OnError = (error: unknown) => void;
type Stop = () => void;

/** Abre la webcam y avisa de cada imagen nueva. */
export async function startWebcam(
  deviceId: string,
  onFrame: OnFrame,
  onError: OnError,
): Promise<Stop> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480, ...(deviceId && { deviceId: { exact: deviceId } }) },
  });
  const ticker = new Worker(new URL("./ticker.worker.ts", import.meta.url), { type: "module" });
  const video = document.createElement("video");
  const stop = () => {
    ticker.terminate();
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };

  try {
    video.muted = true;
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    stop();
    throw error;
  }

  stream.getVideoTracks()[0].onended = () => onError(new Error(t.gestures.disconnected));
  let last = -1;
  ticker.onmessage = () => {
    // currentTime no sirve: avanza aunque la cámara no haya dado otra imagen
    const frame = video.getVideoPlaybackQuality().totalVideoFrames;
    if (frame === last) return;
    last = frame;
    onFrame(video);
  };
  return stop;
}

/** Vídeo de la placa. Si una imagen llega mientras se procesa otra, se descarta. */
export async function startBoard(onFrame: OnFrame): Promise<Stop> {
  let stopped = false;
  let busy = false;
  const images = new Channel<ArrayBuffer>(async (jpeg) => {
    if (busy || stopped) return;
    busy = true;
    try {
      const image = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
      if (!stopped) onFrame(image);
      image.close();
    } catch (error) {
      console.warn("Imagen de la placa no válida", error); // con la siguiente se recupera
    } finally {
      busy = false;
    }
  });
  await startBoardCamera(images);
  return () => {
    stopped = true;
    void stopBoardCamera();
  };
}

/** Webcams disponibles. Solo tienen nombre cuando ya se ha dado permiso. */
export async function listWebcams(): Promise<{ id: string; name: string }[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter(({ kind, deviceId }) => kind === "videoinput" && deviceId)
    .map(({ deviceId, label }) => ({ id: deviceId, name: label }));
}
