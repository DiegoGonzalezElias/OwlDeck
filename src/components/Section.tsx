import type { ReactNode } from "react";

/** Tarjeta con título para agrupar ajustes. */
export function Section({
  icon,
  title,
  help,
  aside,
  children,
}: {
  icon?: ReactNode;
  title: string;
  help?: string;
  /** A la derecha del título. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="card">
      <header>
        {icon && <span className="badge">{icon}</span>}
        <div className="grow">
          <h2>{title}</h2>
          {help && <p className="muted">{help}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}
