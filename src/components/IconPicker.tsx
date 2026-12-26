import { useRef, useState } from "react";
import { t } from "../i18n";
import { isImage } from "./Icon";

const LIBRARY: Record<keyof typeof t.icons, string> = {
  media: "⏯️ ⏭️ ⏮️ ⏹️ ⏺️ 🔀 🔁 🔊 🔉 🔇 🎵 🎧 🎙️ 📻 🎤 🎼",
  streaming: "🎬 🎥 📹 🔴 📡 🖥️ 📺 💬 🎞️ 📸 🟢 ⏱️ 🎭 🖼️ 🎨 👋",
  work: "📁 📂 📄 📝 📋 📌 📎 ✂️ 🔍 📧 📅 📊 💼 🖨️ 🧮 ✅ ❌ 💾 🗑️ 🔗",
  system: "🌐 🔒 🔓 ⚙️ 🔧 💻 ⌨️ 🖱️ 🔋 🔌 📶 🔔 🔕 🚀 🧪 🐞 ⬅️ ➡️ ⬆️ ⬇️ 🔙",
  home: "🏠 💡 🌡️ 🚪 🛏️ 🛋️ 🧹 ☀️ 🌙 ❄️ 🔥 💧 🪟 🚗 📦 ⏰",
  fun: "🎮 🕹️ 🎲 ⚔️ 🏆 ⭐ ❤️ 😀 😎 🎉 👍 👎 👏 🦉 🐱 🐶 🍕 ☕",
};
const SIZE = 96;

export function IconPicker({ icon, onChange }: { icon: string; onChange: (icon: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);

  const load = async (image?: File) => {
    if (!image) return;
    try {
      onChange(await shrink(image));
      setFailed(false);
    } catch (error) {
      console.warn(error);
      setFailed(true);
    }
  };

  return (
    <details>
      <summary>{t.editor.chooseIcon}</summary>
      <div className="row">
        <button type="button" onClick={() => file.current?.click()}>
          {t.editor.ownImage}
        </button>
        {isImage(icon) && (
          <button type="button" onClick={() => onChange("")}>
            {t.actions.remove}
          </button>
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            void load(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {failed && <p role="alert">{t.editor.badImage}</p>}
      {Object.entries(LIBRARY).map(([category, icons]) => (
        <div key={category}>
          <small className="muted">{t.icons[category as keyof typeof t.icons]}</small>
          <div className="icons">
            {icons.split(" ").map((option) => (
              <button
                type="button"
                key={option}
                aria-label={`${t.editor.icon} ${option}`}
                onClick={() => onChange(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}

/** Reduce la imagen: se guarda dentro de la configuración. */
async function shrink(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const scale = Math.min(SIZE / image.width, SIZE / image.height);
  const [width, height] = [image.width * scale, image.height * scale];
  canvas.getContext("2d")!.drawImage(image, (SIZE - width) / 2, (SIZE - height) / 2, width, height);
  image.close();
  return canvas.toDataURL("image/png");
}
