export default function DashboardLoading() {
  return (
    <div className="animate-pulse space-y-6">
      {/* Page title */}
      <div className="space-y-2">
        <div className="h-8 w-48 rounded-lg bg-muted" />
        <div className="h-4 w-64 rounded bg-muted" />
      </div>

      {/* Main KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-xl border bg-card p-5">
            <div className="h-4 w-28 rounded bg-muted" />
            <div className="h-8 w-20 rounded bg-muted" />
            <div className="h-3 w-36 rounded bg-muted" />
          </div>
        ))}
      </div>

      {/* Panels */}
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="h-80 rounded-xl border bg-card xl:col-span-2" />
        <div className="h-80 rounded-xl border bg-card" />
      </div>
    </div>
  );
}
