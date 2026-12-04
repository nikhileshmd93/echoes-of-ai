function Pulse({ className }: { className: string }) {
  return <div className={`animate-pulse bg-gray-100 dark:bg-gray-700 rounded ${className}`} />;
}

export function SkeletonHero() {
  return (
    <div className="bg-gradient-to-br from-gray-900 to-gray-700 rounded-2xl p-7 animate-pulse">
      <Pulse className="h-3 w-28 bg-gray-600 mb-4" />
      <Pulse className="h-12 w-56 bg-gray-600 mb-3" />
      <Pulse className="h-5 w-40 bg-gray-700" />
    </div>
  );
}

export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm p-6 animate-pulse">
      <Pulse className="h-2.5 w-20 mb-4" />
      <Pulse className="h-8 w-36 mb-2" />
      {lines >= 2 && <Pulse className="h-3 w-24" />}
    </div>
  );
}

export function SkeletonAllocationBar() {
  return (
    <div className="animate-pulse">
      <Pulse className="h-2.5 w-32 mb-3" />
      <Pulse className="h-3 w-full rounded-full" />
      <div className="flex gap-5 mt-2">
        <Pulse className="h-2.5 w-16" />
        <Pulse className="h-2.5 w-16" />
      </div>
    </div>
  );
}

export function SkeletonInsightCard() {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm p-6 animate-pulse flex flex-col gap-3">
      <Pulse className="h-2.5 w-24" />
      {[70, 55, 45, 60].map((w, i) => (
        <div key={i} className="flex flex-col gap-1">
          <div className="flex justify-between">
            <Pulse className={`h-2.5 w-${w === 70 ? "16" : w === 55 ? "14" : w === 45 ? "12" : "20"}`} />
            <Pulse className="h-2.5 w-12" />
          </div>
          <Pulse className="h-1.5 w-full rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonTableGroup() {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden animate-pulse">
      <div className="flex items-center justify-between px-4 py-3 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="flex gap-2">
          <Pulse className="h-5 w-16 rounded" />
          <Pulse className="h-5 w-32 rounded" />
        </div>
        <Pulse className="h-4 w-20 rounded" />
      </div>
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3 border-b border-gray-50 dark:border-gray-700/50 bg-white dark:bg-gray-800/30">
          <Pulse className="h-3 w-14" />
          <Pulse className="h-3 w-12 ml-auto" />
          <Pulse className="h-3 w-16" />
          <Pulse className="h-3 w-20" />
          <Pulse className="h-3 w-16" />
          <Pulse className="h-5 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}
