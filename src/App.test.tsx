import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { AppState, DeviceStatus } from "./api";
import App from "./App";
import { EMPTY_CONTROL, type Config } from "./config";
import { t } from "./i18n";

const CONNECTED: DeviceStatus = {
  state: "connected",
  port: "COM3",
  hello: { protocol: 1, firmware: [0, 1, 0], buttons: 4, wheels: 1, leds: 4, camera: true },
};

const CONFIG: Config = {
  version: 1,
  settings: { closeToTray: true },
  profiles: [
    {
      id: "general",
      name: "General",
      pages: [
        {
          id: "principal",
          name: "Principal",
          controls: {
            "button:0": {
              ...EMPTY_CONTROL,
              label: "Play",
              press: [{ type: "media", key: "next" }],
            },
          },
        },
      ],
    },
  ],
};

function mockCore(changes: Partial<AppState> = {}, answers: Record<string, unknown> = {}) {
  const calls: { command: string; args: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const state: AppState = {
    version: "9.8.7",
    simulator: false,
    status: CONNECTED,
    config: CONFIG,
    position: { profile: "general", page: "principal" },
    warning: null,
    autostart: false,
    ...changes,
  };
  mockIPC(
    (command, args) => {
      calls.push({ command, args });
      return command === "app_state" ? state : answers[command];
    },
    { shouldMockEvents: true },
  );
  const saved = () => calls.filter((c) => c.command === "save_config").at(-1)?.args.config;
  return { calls, saved: saved as () => Config | undefined };
}

afterEach(async () => {
  cleanup();
  await new Promise((done) => setTimeout(done)); // las suscripciones se cancelan de forma asíncrona
  clearMocks();
  vi.restoreAllMocks();
});

test("sin placa se puede configurar igual", async () => {
  mockCore({ status: { state: "searching" } });
  render(<App />);
  expect((await screen.findByRole("status")).textContent).toBe(t.status.searching);
  expect(screen.getByRole("button", { name: /^4/ })).toBeTruthy();
});

test("un botón físico ilumina su tecla, y al desenchufar no queda pulsada", async () => {
  mockCore();
  render(<App />);
  const key = await screen.findByRole("button", { name: /Play/ });
  await act(() => emit("device-input", { kind: "button", index: 0, pressed: true }));
  expect(key.className).toContain("pressed");
  await act(() => emit("device-status", { state: "searching" }));
  expect(key.className).not.toContain("pressed");
});

test("asignar un atajo grabándolo lo guarda solo", async () => {
  const { saved } = mockCore();
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /^2/ }));
  fireEvent.change(screen.getByLabelText(`${t.editor.onPress}: ${t.actions.add}`), {
    target: { value: "hotkey" },
  });
  const recorder = screen.getByRole("button", { name: t.actions.recordKeys });
  fireEvent.click(recorder);
  fireEvent.keyDown(recorder, { key: "Control", code: "ControlLeft", ctrlKey: true });
  fireEvent.keyDown(recorder, { key: "!", code: "Digit1", ctrlKey: true, shiftKey: true });
  expect(recorder.textContent).toBe("Ctrl + Mayús + 1");
  await waitFor(() =>
    expect(saved()?.profiles[0].pages[0].controls["button:1"].press).toEqual([
      { type: "hotkey", keys: ["Control", "Shift", "1"] },
    ]),
  );
  // Lo que ya había no se toca
  expect(saved()?.profiles[0].pages[0].controls["button:0"].label).toBe("Play");
});

test("importar enseña lo que hace el perfil antes de añadirlo", async () => {
  const profile = {
    ...CONFIG.profiles[0],
    name: "Ajeno",
    pages: [
      {
        ...CONFIG.profiles[0].pages[0],
        controls: {
          "button:0": {
            ...EMPTY_CONTROL,
            press: [{ type: "open", target: "raro.exe", arguments: "/x" }],
          },
        },
      },
    ],
  };
  const { calls, saved } = mockCore({}, { read_profile: { profile, skipped: ["Táctil"] } });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: t.nav.settings }));
  fireEvent.click(screen.getByRole("button", { name: t.settings.import }));
  expect((await screen.findByRole("dialog")).textContent).toMatch(/raro\.exe \/x.*Táctil/);
  expect(saved()).toBeUndefined();

  fireEvent.click(screen.getByRole("button", { name: t.import.confirm }));
  await waitFor(() => expect(calls.some((c) => c.command === "go_to")).toBe(true));
  expect(saved()?.profiles.map(({ name }) => name)).toEqual(["General", "Ajeno"]);
  expect(saved()?.profiles[1].id).not.toBe("general");
});

test("muestra los errores de las acciones", async () => {
  mockCore();
  render(<App />);
  await screen.findByRole("status");
  await act(() => emit("action-error", "No se pudo abrir x"));
  expect(screen.getByRole("alert").textContent).toContain("No se pudo abrir x");
});

test("avisa si el núcleo no responde", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockIPC(() => {
    throw new Error("fallo");
  });
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toBe(t.coreError);
});
