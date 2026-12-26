import { Channel, invoke } from "@tauri-apps/api/core";

/** Debe coincidir con Stats en src-tauri/src/video.rs */
export interface VideoStats {
  received: number;
  damaged: number;
  lost: number;
}

/** Recibe el vídeo de la placa. Si una imagen llega mientras se procesa otra, se descarta. */
export function startBoardVideo(
  gray: boolean,
  onImage: (image: ImageBitmap) => void,
  onEnd: (stats: VideoStats) => void,
  onError: (error: unknown) => void,
) {
  let stopped = false;
  let busy = false;
  const stop = () => {
    stopped = true;
    void invoke("spike_video_stop");
  };
  const fail = (error: unknown) => {
    stop();
    onError(error);
  };

  const frames = new Channel<ArrayBuffer>(async (jpeg) => {
    if (busy || stopped) return;
    busy = true;
    try {
      const image = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
      if (!stopped) onImage(image);
      image.close();
    } catch (error) {
      if (!stopped) fail(error);
    } finally {
      busy = false;
    }
  });
  invoke<VideoStats>("spike_video", { gray, frames }).then(onEnd, fail);
  return stop;
}
