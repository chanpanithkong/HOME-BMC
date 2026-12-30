export function DriveSkeleton() {
  return (
    <div className="space-y-3 p-6">
      <div className="h-8 w-56 rounded-lg skeleton-shimmer" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl border border-border skeleton-shimmer" />
        ))}
      </div>
    </div>
  );
}
