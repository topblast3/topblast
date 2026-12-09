import PatternWaves from "../pattern-waves/PatternWaves";

export function HeroBackground({
  className = "hero-background",
}: Readonly<{ className?: string | undefined }>) {
  return (
    <div className={className} aria-hidden="true">
      <PatternWaves
        preset="silk"
        color="#ffffff"
        backgroundColor="#000000"
        fade="center"
        interactive
        cursorSize={50}
        cursorStrength={0.6}
        shine={0.65}
        contrast={1.05}
        scale={0.7}
        direction={131}
      />
    </div>
  );
}
