import { invoke } from "@tauri-apps/api/core";
import { lazy, Suspense, useEffect, useState } from "react";
import { t } from "./i18n";

// Prueba 2 (temporal). Aparte, para no cargar MediaPipe al abrir la app.
const GestureSpike = lazy(() => import("./spikes/GestureSpike"));

/** Debe coincidir con AppInfo en src-tauri/src/lib.rs */
interface AppInfo {
  name: string;
  version: string;
}

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [spike, setSpike] = useState(false);

  useEffect(() => {
    invoke<AppInfo>("app_info")
      .then(setInfo)
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  if (spike) {
    return (
      <Suspense fallback={<main>{t.connecting}</main>}>
        <GestureSpike onBack={() => setSpike(false)} />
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
          <button className="spike-open" onClick={() => setSpike(true)}>
            {t.gestureSpike}
          </button>
          <footer className="muted">
            {t.version} {info.version}
          </footer>
        </>
      )}
    </main>
  );
}
