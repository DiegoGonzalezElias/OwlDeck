import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import App from "./App";
import { t } from "./i18n";

afterEach(() => {
  cleanup();
  clearMocks();
  vi.restoreAllMocks();
});

test("muestra la versión que devuelve Rust", async () => {
  mockIPC((cmd) => (cmd === "app_info" ? { name: "owldeck", version: "9.8.7" } : undefined));
  render(<App />);
  expect(await screen.findByText(/9\.8\.7/)).toBeTruthy();
  expect(screen.getByText(t.noDevice)).toBeTruthy();
});

test("avisa si el núcleo no responde", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockIPC(() => {
    throw new Error("fallo");
  });
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toBe(t.coreError);
});
