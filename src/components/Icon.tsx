/** Emoji, o imagen propia guardada como `data:image/…`. */
export function Icon({ icon }: { icon?: string }) {
  return (
    <span className="icon">
      {isImage(icon) ? <img src={icon} alt="" width={40} height={40} /> : icon}
    </span>
  );
}

export const isImage = (icon?: string) => !!icon?.startsWith("data:image/");
