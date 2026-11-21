"use client";

export default function ErrorPage({ reset }: Readonly<{ reset: () => void }>) {
  return (
    <div className="page-state" role="alert">
      <span className="state-icon" aria-hidden="true">
        !
      </span>
      <h1>This page could not be loaded</h1>
      <p>Nothing was changed. Try loading the page again.</p>
      <button className="button button-primary" type="button" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
