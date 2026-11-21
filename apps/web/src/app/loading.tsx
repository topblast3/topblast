export default function Loading() {
  return (
    <div className="page-state" aria-busy="true" aria-label="Loading page">
      <span className="spinner" aria-hidden="true" />
      <p>Loading Topblast</p>
    </div>
  );
}
