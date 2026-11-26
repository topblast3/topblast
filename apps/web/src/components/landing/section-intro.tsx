import type { ReactNode } from "react";

export function SectionIntro({
  index,
  label,
  title,
  children,
}: Readonly<{ index: string; label: string; title: string; children: ReactNode }>) {
  return (
    <header className="section-intro" data-reveal>
      <p>
        {label} <em>{index}</em>
      </p>
      <h2>{title}</h2>
      <span>{children}</span>
    </header>
  );
}
