import { ImagePlus, SmilePlus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { Icon, isImage } from "./Icon";

const LIBRARY: Record<keyof typeof t.icons, string> = {
  media: "⏯️ ⏭️ ⏮️ ⏹️ ⏺️ 🔀 🔁 🔊 🔉 🔇 🎵 🎧 🎙️ 📻 🎤 🎼",
  streaming: "🎬 🎥 📹 🔴 📡 🖥️ 📺 💬 🎞️ 📸 🟢 ⏱️ 🎭 🖼️ 🎨 👋",
  work: "📁 📂 📄 📝 📋 📌 📎 ✂️ 🔍 📧 📅 📊 💼 🖨️ 🧮 ✅ ❌ 💾 🗑️ 🔗",
  system: "🌐 🔒 🔓 ⚙️ 🔧 💻 ⌨️ 🖱️ 🔋 🔌 📶 🔔 🔕 🚀 🧪 🐞 ⬅️ ➡️ ⬆️ ⬇️ 🔙",
  home: "🏠 💡 🌡️ 🚪 🛏️ 🛋️ 🧹 ☀️ 🌙 ❄️ 🔥 💧 🪟 🚗 📦 ⏰",
  fun: "🎮 🕹️ 🎲 ⚔️ 🏆 ⭐ ❤️ 😀 😎 🎉 👍 👎 👏 🦉 🐱 🐶 🍕 ☕",
};
const SIZE = 96;

/** Botón con el icono, junto a `children`, que despliega la biblioteca debajo. */
export function IconPicker({
  icon,
  onChange,
  children,
}: {
  icon: string;
  onChange: (icon: string) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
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
    <div className="stack">
      <div className="row icon-row">
        <button
          type="button"
          className="icon-trigger"
          aria-label={t.editor.chooseIcon}
          title={t.editor.chooseIcon}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {icon ? <Icon icon={icon} /> : <SmilePlus size={24} />}
        </button>
        {children}
      </div>
      {open && (
        <div className="picker-group">
          <div className="row">
            <input
              className="icon-input"
              aria-label={t.editor.icon}
              placeholder={t.editor.typeIcon}
              value={isImage(icon) ? "" : icon}
              maxLength={8}
              onChange={(event) => onChange(event.target.value)}
            />
            <button type="button" onClick={() => file.current?.click()}>
              <ImagePlus size={16} /> {t.editor.ownImage}
            </button>
            {icon && (
              <button type="button" className="quiet" onClick={() => onChange("")}>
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
              <h3>{t.icons[category as keyof typeof t.icons]}</h3>
              <div className="icons">
                {icons.split(" ").map((option) => (
                  <button
                    type="button"
                    key={option}
                    aria-label={`${t.editor.icon} ${option}`}
                    aria-pressed={option === icon}
                    onClick={() => onChange(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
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
