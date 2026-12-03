/**
 * Small "!" or "i" marker with an explanation that shows on hover and on keyboard
 * focus. Place it inside a badge; the badge keeps its own link or action.
 */
export function Hint({
  text,
  tone = "info",
}: Readonly<{ text: string; tone?: "info" | "warn" }>) {
  return (
    <span
      className={`hint hint-${tone}`}
      tabIndex={0}
      aria-label={text}
      onClick={(event) => {
        // Reading the hint should not follow the badge's link.
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <span className="hint-icon" aria-hidden="true">
        {tone === "warn" ? "!" : "i"}
      </span>
      <span className="hint-tip" role="tooltip" aria-hidden="true">
        {text}
      </span>
    </span>
  );
}
