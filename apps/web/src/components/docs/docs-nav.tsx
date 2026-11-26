"use client";

import { useEffect, useState } from "react";

import { docsSections } from "./docs-sections";

// Highlights the section currently in view so long-form docs stay navigable.
export function DocsNav() {
  const [active, setActive] = useState<string>(docsSections[0].id);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        const top = visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    for (const section of docsSections) {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, []);

  return (
    <nav className="docs-nav" aria-label="Documentation sections">
      <p>On this page</p>
      <ol>
        {docsSections.map((section, index) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              aria-current={active === section.id ? "location" : undefined}
              onClick={() => setActive(section.id)}
            >
              <small>{String(index + 1).padStart(2, "0")}</small>
              {section.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
