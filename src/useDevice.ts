import { useEffect, useState } from "react";
import { deviceStatus, on, type DeviceInput, type DeviceStatus } from "./api";

/** Estado de la placa y de sus controles, en directo. */
export function useDevice() {
  const [status, setStatus] = useState<DeviceStatus>({ state: "searching" });
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  const [wheel, setWheel] = useState<number | null>(null);

  useEffect(() => {
    let fresh = true; // un evento es siempre más reciente que la consulta inicial
    const offStatus = on<DeviceStatus>("device-status", (next) => {
      fresh = false;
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
    void deviceStatus().then((initial) => fresh && setStatus(initial));
    return () => {
      fresh = false;
      offStatus();
      offInput();
    };
  }, []);

  return { status, pressed, wheel };
}
