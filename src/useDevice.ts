import { useEffect, useState } from "react";
import { on, type DeviceInput, type DeviceStatus } from "./api";

/** Estado de la placa y de sus controles, en directo. */
export function useDevice(initial: DeviceStatus) {
  const [status, setStatus] = useState(initial);
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  const [wheel, setWheel] = useState<number | null>(null);

  useEffect(() => {
    const offStatus = on<DeviceStatus>("device-status", (next) => {
      setStatus(next);
      if (next.state !== "connected") setPressed(new Set()); // no dejar teclas atascadas
    });
    const offInput = on<DeviceInput>("device-input", (input) => {
      if (input.kind === "wheel") return setWheel(input.position);
      setPressed((previous) => {
        const next = new Set(previous);
        if (input.pressed) next.add(input.index);
        else next.delete(input.index);
        return next;
      });
    });
    return () => {
      offStatus();
      offInput();
    };
  }, []);

  return { status, pressed, wheel };
}
