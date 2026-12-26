import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { DeviceStatus } from "./api";
import App from "./App";
import { t } from "./i18n";

const CONNECTED: DeviceStatus = {
  state: "connected",
  port: "COM3",
  hello: { protocol: 1, firmware: [0, 1, 0], buttons: 4, wheels: 1, leds: 4, camera: true },
};

function mockCore(status: DeviceStatus) {
  const calls: [string, unknown][] = [];
  mockIPC(
    (command, args) => {
      calls.push([command, args]);
      if (command === "app_info") return { name: "owldeck", version: "9.8.7", simulator: false };
      if (command === "device_status") return status;
    },
    { shouldMockEvents: true },
  );
  return calls;
}

afterEach(async () => {
  cleanup();
  await new Promise((done) => setTimeout(done)); // las suscripciones se cancelan de forma asíncrona
  clearMocks();
  vi.restoreAllMocks();
});

test("sin placa, la busca y muestra la versión", async () => {
  mockCore({ state: "searching" });
  render(<App />);
  expect(await screen.findByText(/9\.8\.7/)).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe(t.status.searching);
});

test("un botón físico ilumina su tecla, y al desenchufar no queda pulsada", async () => {
  mockCore(CONNECTED);
  render(<App />);
  const key = await screen.findByRole("button", { name: "2" });
  await act(() => emit("device-input", { kind: "button", index: 1, pressed: true }));
  expect(key.className).toContain("pressed");
  await act(() => emit("device-status", { state: "searching" }));
  await act(() => emit("device-status", CONNECTED));
  expect(screen.getByRole("button", { name: "2" }).className).not.toContain("pressed");
});

test("un clic enciende el LED de la placa", async () => {
  const calls = mockCore(CONNECTED);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "3" }));
  expect(calls).toContainEqual(["set_led", { index: 2, on: true }]);
});

test("avisa si el núcleo no responde", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockIPC(
    (command) => {
      if (command === "app_info") throw new Error("fallo");
      return { state: "searching" };
    },
    { shouldMockEvents: true },
  );
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toBe(t.coreError);
});
