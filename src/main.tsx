import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { logError } from "./api";
import App from "./App";
import "@fontsource-variable/figtree/wght.css";
import "./styles.css";

// Los errores que nadie ha tratado, al registro
const report = (error: unknown) =>
  void logError(error instanceof Error ? `${error} ${error.stack ?? ""}` : String(error)).catch(
    () => {},
  );
window.addEventListener("error", ({ error, message }) => report(error ?? message));
window.addEventListener("unhandledrejection", ({ reason }) => report(reason));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
