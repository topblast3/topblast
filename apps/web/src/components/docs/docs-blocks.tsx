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

export function DocsTable({
  caption,
  headers,
  rows,
}: Readonly<{
  caption: string;
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}>) {
  return (
    <div className="contract-table-wrap">
      <table className="contract-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]}>
              <th scope="row">
                <strong>{row[0]}</strong>
              </th>
              {row.slice(1).map((cell, index) => (
                <td key={`${row[0]}-${index}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
