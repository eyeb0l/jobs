export default function Loading() {
  return (
    <div role="status" className="motion-safe:animate-pulse">
      <span className="sr-only">Loading page…</span>
      <div className="mb-4 h-9 w-52 rounded-lg bg-sunken" />
      <div className="mb-8 h-4 w-2/3 max-w-md rounded bg-sunken" />
      <div className="panel space-y-5 p-5">
        {[1, 2, 3].map(i => <div key={i} className="h-12 rounded-lg bg-sunken" />)}
      </div>
    </div>
  );
}
