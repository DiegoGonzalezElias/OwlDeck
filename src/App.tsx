import { invoke } from "@tauri-apps/api/core";
import { lazy, Suspense, useEffect, useState } from "react";
import { t } from "./i18n";

// Pruebas 2 y 3 (temporales). Aparte, para no cargar MediaPipe al abrir la app.
const GestureSpike = lazy(() => import("./spikes/GestureSpike"));
const KeyboardSpike = lazy(() => import("./spikes/KeyboardSpike"));

/** Debe coincidir con AppInfo en src-tauri/src/lib.rs */
interface AppInfo {
  name: string;
  version: string;
}

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [spike, setSpike] = useState<"gestures" | "keyboard" | null>(null);

  useEffect(() => {
    invoke<AppInfo>("app_info")
      .then(setInfo)
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  if (spike) {
    const Spike = spike === "gestures" ? GestureSpike : KeyboardSpike;
    return (
      <Suspense fallback={<main>{t.connecting}</main>}>
        <Spike onBack={() => setSpike(null)} />
      </Suspense>
    );
  }

  return (
    <main>
      <h1>OwlDeck</h1>
      {failed && <p role="alert">{t.coreError}</p>}
      {!failed && !info && <p>{t.connecting}</p>}
      {info && (
        <>
          <p className="status">{t.noDevice}</p>
          <p className="muted">{t.noDeviceHint}</p>
          <div className="spike-controls">
            <button onClick={() => setSpike("gestures")}>{t.gestureSpike}</button>
            <button onClick={() => setSpike("keyboard")}>{t.keyboardSpike}</button>
          </div>
          <footer className="muted">
            {t.version} {info.version}
          </footer>
        </>
      )}
    </main>
  );
}
