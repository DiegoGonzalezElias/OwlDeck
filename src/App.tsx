import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { t } from "./i18n";

/** Debe coincidir con AppInfo en src-tauri/src/lib.rs */
interface AppInfo {
  name: string;
  version: string;
}

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    invoke<AppInfo>("app_info")
      .then(setInfo)
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  return (
    <main>
      <h1>OwlDeck</h1>
      {failed && <p role="alert">{t.coreError}</p>}
      {!failed && !info && <p>{t.connecting}</p>}
      {info && (
        <>
          <p className="status">{t.noDevice}</p>
          <p className="muted">{t.noDeviceHint}</p>
          <footer className="muted">
            {t.version} {info.version}
          </footer>
        </>
      )}
    </main>
  );
}
