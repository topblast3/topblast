import type { ReactNode } from "react";

export function DocsSection({
  id,
  index,
  title,
  lead,
  children,
}: Readonly<{ id: string; index: string; title: string; lead: string; children: ReactNode }>) {
  return (
    <section className="docs-section" id={id} aria-labelledby={`${id}-title`} data-reveal>
      <p className="docs-section-index">{index}</p>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className="docs-lead">{lead}</p>
      {children}
    </section>
  );
}

export function DocsCards({
  items,
}: Readonly<{ items: readonly { readonly title: string; readonly text: string }[] }>) {
  return (
    <div className="docs-cards">
      {items.map((item) => (
        <article key={item.title} data-glow>
          <h3>{item.title}</h3>
          <p>{item.text}</p>
        </article>
      ))}
    </div>
  );
}

export function DocsFacts({ items }: Readonly<{ items: readonly (readonly [string, string])[] }>) {
  return (
    <dl className="docs-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
