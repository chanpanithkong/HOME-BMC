export default function Loading() {
  return (
    <div className="p-6 space-y-4">
      <div className="h-9 w-64 rounded-lg skeleton-shimmer" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl border border-border skeleton-shimmer" />
        ))}
      </div>
    </div>
  );
}
