import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page-state">
      <span className="state-icon" aria-hidden="true">
        404
      </span>
      <h1>Page not found</h1>
      <p>The page may have moved, or the link may be incorrect.</p>
      <Link className="button button-primary" href="/">
        Return home
      </Link>
    </div>
  );
}
