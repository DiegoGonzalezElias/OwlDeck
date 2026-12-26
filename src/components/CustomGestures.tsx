import { Hand } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CustomGesture } from "../config";
import { t } from "../i18n";
import { ConfirmButton } from "./ConfirmButton";
import { Section } from "./Section";

const COUNTDOWN = 3;
export const SAMPLES = 20;

/** Grabar y borrar gestos propios. */
export function CustomGestures({
  customs,
  cameraOn,
  record,
  onChange,
}: {
  customs: CustomGesture[];
  cameraOn: boolean;
  /** Junta muestras de la mano. `null` si no la ha visto bastante. */
  record: () => Promise<number[][] | null>;
  onChange: (customs: CustomGesture[]) => void;
}) {
  const [name, setName] = useState("");
  const [step, setStep] = useState<number | "recording" | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(customs);
  useEffect(() => {
    latest.current = customs;
  });

  const start = async () => {
    setFailed(false);
    for (let left = COUNTDOWN; left > 0; left--) {
      setStep(left);
      await new Promise((done) => setTimeout(done, 1000));
    }
    setStep("recording");
    const samples = await record();
    setStep(null);
    if (!samples) return setFailed(true);
    onChange([...latest.current, { id: `custom-${crypto.randomUUID()}`, name, samples }]);
    setName("");
  };

  return (
    <Section icon={<Hand size={18} />} title={t.custom.title} help={t.custom.help}>
      {customs.map(({ id, name }) => (
        <div className="row" key={id}>
          <b className="grow">{name}</b>
          <ConfirmButton
            label={t.actions.remove}
            onConfirm={() => onChange(customs.filter((custom) => custom.id !== id))}
          />
        </div>
      ))}
      <div className="row">
        <input
          className="grow"
          aria-label={t.custom.name}
          placeholder={t.custom.name}
          maxLength={30}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="button"
          disabled={!cameraOn || !name.trim() || step !== null}
          onClick={() => void start()}
        >
          {step === null
            ? t.custom.record
            : step === "recording"
              ? t.custom.recording
              : `${t.custom.ready} ${step}`}
        </button>
      </div>
      {failed && <p role="alert">{t.custom.failed}</p>}
      {!cameraOn && <p className="muted">{t.custom.needsCamera}</p>}
    </Section>
  );
}
