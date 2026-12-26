import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AppState, DeviceStatus, Live } from "./api";
import App from "./App";
import { EMPTY_CONTROL, type Config } from "./config";
import { setLanguage, t } from "./i18n";

// MediaPipe necesita un navegador de verdad
vi.mock("./gestures/recognizer", () => ({
  createRecognizer: async () => ({ recognize: () => null, close: () => {} }),
  drawPreview: () => {},
}));

// jsdom no sabe abrir diálogos
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};

const CONNECTED: DeviceStatus = {
  state: "connected",
  port: "COM3",
  hello: { protocol: 1, firmware: [0, 1, 0], buttons: 4, wheels: 1, leds: 4, camera: true },
};

const CONFIG: Config = {
  version: 1,
  settings: {
    homeAssistant: "",
    plugins: {},
    customGestures: [],
    language: "system",
    theme: "dark",
    accent: "",
    closeToTray: true,
    setupDone: true,
    obs: { enabled: false, host: "localhost", port: 4455 },
    gestures: {
      enabled: false,
      source: "webcam",
      webcam: "",
      minScore: 0.6,
      holdMs: 400,
      cooldownMs: 1000,
      activation: "gesture",
      activationGesture: "Open_Palm",
      activationButton: 0,
    },
  },
  profiles: [
    {
      id: "general",
      name: "General",
      apps: [],
      gestures: {},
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

const LIVE: Live = {
  position: { profile: "general", page: "principal" },
  leds: [false, false, false, false],
  alternated: [],
  external: {
    microphoneMuted: false,
    obs: {
      connection: "connected",
      scene: "Juego",
      scenes: ["Juego", "Pausa"],
      inputs: ["Micro"],
      muted: [],
      recording: false,
      streaming: false,
    },
  },
};

function mockCore(changes: Partial<AppState> = {}, answers: Record<string, unknown> = {}) {
  const calls: { command: string; args: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const state: AppState = {
    version: "9.8.7",
    simulator: false,
    status: CONNECTED,
    config: CONFIG,
    live: LIVE,
    hasObsPassword: false,
    hasHomeAssistantToken: false,
    canDetectApps: true,
    bundledFirmware: [0, 1, 0],
    systemLanguage: "es",
    warning: null,
    autostart: false,
    ...changes,
  };
  mockIPC(
    (command, args) => {
      calls.push({ command, args });
      if (command === "app_state") return state;
      if (command === "usb_ports") return answers.usb_ports ?? [];
      if (command === "plugins") return answers.plugins ?? { plugins: [], errors: [] };
      return answers[command];
    },
    { shouldMockEvents: true },
  );
  const saved = () => calls.filter((c) => c.command === "save_config").at(-1)?.args.config;
  return { calls, saved: saved as () => Config | undefined };
}

beforeEach(() => setLanguage("es"));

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
  fireEvent.click(screen.getByLabelText(`${t.editor.onPress}: ${t.actions.add}`));
  fireEvent.click(screen.getByRole("button", { name: t.actions.types.hotkey }));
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

test("una página nueva se guarda y se abre, y sigue lo que haga la placa", async () => {
  const { calls, saved } = mockCore();
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: t.profiles.addPage }));
  await waitFor(() => expect(calls.some((c) => c.command === "go_to")).toBe(true));
  const page = saved()!.profiles[0].pages[1];
  expect(calls.find((c) => c.command === "go_to")?.args.page).toBe(page.id);
  // La posición la decide Rust: puede cambiar desde un botón físico
  await act(() => emit("live", { ...LIVE, position: { profile: "general", page: page.id } }));
  expect(screen.queryByText("Play")).toBeNull();
  expect(screen.getByRole("button", { name: page.name }).getAttribute("aria-pressed")).toBe("true");
});

test("se puede eliminar la página abierta si hay más, confirmándolo", async () => {
  const [profile] = CONFIG.profiles;
  const second = { id: "dos", name: "Página 2", controls: {} };
  const config = {
    ...CONFIG,
    profiles: [{ ...profile, pages: [...profile.pages, second] }],
  };
  const live = { ...LIVE, position: { profile: "general", page: "dos" } };
  const { calls, saved } = mockCore({ config, live });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: t.profiles.removePage }));
  expect(screen.getByRole("button", { name: "Página 2" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(t.profiles.removePage) }));
  await waitFor(() =>
    expect(saved()?.profiles[0].pages.map(({ id }) => id)).toEqual(["principal"]),
  );
  expect(calls.find((c) => c.command === "go_to")?.args.page).toBe("principal");
  // La última no se puede eliminar
  expect(screen.queryByRole("button", { name: t.profiles.removePage })).toBeNull();
});

/** Lo que hay en cada botón de la página abierta, según lo último guardado. */
const labels = (config?: Config) =>
  [0, 1, 2].map((i) => config?.profiles[0].pages[0].controls[`button:${i}`]?.label ?? "");

test("copiar, pegar, deshacer y rehacer con el teclado", async () => {
  const { saved } = mockCore();
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /Play/ }));
  fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
  fireEvent.click(screen.getByRole("button", { name: /^3/ }));
  fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
  await waitFor(() => expect(labels(saved())).toEqual(["Play", "", "Play"]));
  // En un campo de texto, Ctrl+Z es el del campo
  fireEvent.keyDown(screen.getByLabelText(t.editor.label), { key: "z", ctrlKey: true });
  expect(screen.getAllByRole("button", { name: /Play/ })).toHaveLength(2);
  fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
  await waitFor(() => expect(labels(saved())).toEqual(["Play", "", ""]));
  fireEvent.keyDown(document.body, { key: "Z", ctrlKey: true, shiftKey: true });
  await waitFor(() => expect(labels(saved())).toEqual(["Play", "", "Play"]));
});

test("lo que se escribe seguido se deshace junto; lo demás, de uno en uno", async () => {
  const { saved } = mockCore();
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /Play/ }));
  fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
  for (const name of [/^2/, /^3/]) {
    fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
  }
  const label = screen.getByLabelText<HTMLInputElement>(t.editor.label);
  label.focus();
  for (const value of ["a", "ab", "abc"]) fireEvent.change(label, { target: { value } });
  await waitFor(() => expect(labels(saved())).toEqual(["Play", "Play", "abc"]));
  const undo = () => fireEvent.click(screen.getByRole("button", { name: t.undo }));
  undo();
  await waitFor(() => expect(labels(saved())).toEqual(["Play", "Play", "Play"]));
  undo();
  await waitFor(() => expect(labels(saved())).toEqual(["Play", "Play", ""]));
});

test("arrastrar una tecla la cambia de sitio, y con Ctrl la copia", async () => {
  const { saved } = mockCore();
  render(<App />);
  const dataTransfer = { setData: () => {} };
  const drag = (to: RegExp, ctrlKey: boolean) => {
    fireEvent.dragStart(screen.getAllByRole("button", { name: /Play/ })[0], { dataTransfer });
    const target = screen.getByRole("button", { name: to });
    fireEvent.dragOver(target, { dataTransfer });
    const drop = createEvent.drop(target, { dataTransfer });
    Object.defineProperty(drop, "ctrlKey", { value: ctrlKey });
    fireEvent(target, drop);
  };
  await screen.findByRole("status");
  drag(/^2/, false);
  await waitFor(() => expect(labels(saved())).toEqual(["", "Play", ""]));
  drag(/^3/, true);
  await waitFor(() => expect(labels(saved())).toEqual(["", "Play", "Play"]));
});

test("un botón con dos estados enseña el que está activo", async () => {
  const { saved } = mockCore();
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /Play/ }));
  fireEvent.click(screen.getByLabelText(t.editor.twoStates));
  fireEvent.change(screen.getByLabelText(t.editor.alternateLabel), { target: { value: "Pausa" } });
  fireEvent.click(screen.getByLabelText(`${t.editor.onPressAlternate}: ${t.actions.add}`));
  fireEvent.click(screen.getByRole("button", { name: t.actions.types.toggleMicrophone }));
  await waitFor(() =>
    expect(saved()?.profiles[0].pages[0].controls["button:0"]).toMatchObject({
      label: "Play",
      press: [{ type: "media", key: "next" }],
      led: { type: "alternate" },
      alternate: { label: "Pausa", icon: "", press: [{ type: "toggleMicrophone" }] },
    }),
  );
  expect(screen.queryByRole("button", { name: /^1.*Pausa/ })).toBeNull();
  await act(() => emit("live", { ...LIVE, alternated: ["button:0"] }));
  expect(screen.getByRole("button", { name: /^1.*Pausa/ })).toBeTruthy();
});

test("el LED de la pantalla sigue al de la placa", async () => {
  mockCore();
  render(<App />);
  const key = await screen.findByRole("button", { name: /Play/ });
  await act(() => emit("live", { ...LIVE, leds: [true, false, false, false] }));
  expect(key.querySelector(".led.on")).toBeTruthy();
});

test("asigna una acción a un gesto en el perfil", async () => {
  const { saved } = mockCore();
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: t.nav.gestures }));
  fireEvent.click(screen.getByRole("button", { name: /Victoria/ }));
  fireEvent.click(screen.getByLabelText(`${t.editor.onGesture}: ${t.actions.add}`));
  fireEvent.click(screen.getByRole("button", { name: t.actions.types.media }));
  await waitFor(() =>
    expect(saved()?.profiles[0].gestures.Victory.press).toEqual([
      { type: "media", key: "playPause" },
    ]),
  );
});

test("un plugin enseña a dónde se conecta y hay que aprobarlo", async () => {
  const manifest = {
    id: "luz",
    name: "Luz",
    description: "",
    hosts: ["{{servidor}}"],
    settings: [{ key: "servidor", label: "Servidor", default: "10.0.0.5", secret: false }],
    actions: [],
  };
  const plugin = { manifest, fingerprint: "abc", savedSecrets: [] };
  const { saved } = mockCore({}, { plugins: { plugins: [plugin], errors: [] } });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: t.nav.settings }));
  const card = await screen.findByRole("group", { name: "Luz" });
  expect(card.textContent).toContain("10.0.0.5 (Servidor)");
  const approve = screen.getByLabelText<HTMLInputElement>(t.integrations.approve);
  expect(approve.checked).toBe(false);
  fireEvent.click(approve);
  await waitFor(() => expect(saved()?.settings.plugins.luz.approved).toBe("abc"));
});

test("el idioma cambia al momento y se guarda", async () => {
  const { saved } = mockCore();
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Ajustes" }));
  fireEvent.change(screen.getByLabelText("Idioma"), { target: { value: "en" } });
  expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Gestures" })).toBeTruthy();
  expect(document.documentElement.lang).toBe("en");
  await waitFor(() => expect(saved()?.settings.language).toBe("en"));
  fireEvent.change(screen.getByLabelText("Language"), { target: { value: "system" } });
  expect(screen.getByRole("heading", { name: "Ajustes" })).toBeTruthy();
});

test("la primera vez guía hasta probar los controles, y solo una vez", async () => {
  const config = { ...CONFIG, settings: { ...CONFIG.settings, setupDone: false } };
  const { saved } = mockCore({ config });
  render(<App />);
  expect(await screen.findByText(new RegExp(t.setup.upToDate))).toBeTruthy();
  await act(() => emit("device-input", { kind: "button", index: 2, pressed: true }));
  await act(() => emit("device-input", { kind: "button", index: 2, pressed: false }));
  expect(screen.getAllByText(/^✓/).map((e) => e.textContent)).toEqual(["✓ Botón 3"]);
  fireEvent.click(screen.getByRole("button", { name: t.setup.finish }));
  await waitFor(() => expect(saved()?.settings.setupDone).toBe(true));
});

test("instala el firmware solo al pedirlo, en el puerto elegido", async () => {
  const config = { ...CONFIG, settings: { ...CONFIG.settings, setupDone: false } };
  const { calls } = mockCore(
    { config, status: { state: "searching" } },
    { usb_ports: [{ port: "COM7", name: "CH340" }] },
  );
  render(<App />);
  const install = await screen.findByRole<HTMLButtonElement>("button", { name: t.setup.install });
  await waitFor(() => expect(install.disabled).toBe(false));
  expect(calls.some((c) => c.command === "install_firmware")).toBe(false);
  fireEvent.click(install);
  expect(await screen.findByText(t.setup.done)).toBeTruthy();
  expect(calls.find((c) => c.command === "install_firmware")?.args.port).toBe("COM7");
});

test("si la cámara falla, se apaga y se explica", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockCore(); // jsdom no tiene cámara
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: t.nav.gestures }));
  fireEvent.click(screen.getByRole("button", { name: t.gestures.turnOn }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("button", { name: t.gestures.turnOn })).toBeTruthy();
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
