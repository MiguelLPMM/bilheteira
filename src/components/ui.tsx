/** Shared styles and small layout pieces (usable from Server and Client Components). */

export const cls = {
  input:
    "w-full min-w-0 rounded-md border border-border bg-background px-3 py-1.5 outline-none focus:ring-2 focus:ring-accent disabled:opacity-60",
  button:
    "inline-flex items-center justify-center gap-1 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground disabled:opacity-50",
  ghost: "inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm text-muted hover:bg-card disabled:opacity-50",
  danger: "inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950 disabled:opacity-50",
  card: "rounded-lg border border-border bg-card p-4",
  label: "block space-y-1 text-sm",
  muted: "text-sm text-muted",
  badge: "inline-block rounded bg-card px-1.5 py-0.5 text-xs text-muted border border-border",
};

export function Page({ title, back, children }: { title: string; back?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      {/* data-up: where the back gesture goes when the app was opened straight on this page. */}
      {back && <div data-up>{back}</div>}
      <h1 className="text-2xl font-bold">{title}</h1>
      {children}
    </main>
  );
}

export function Section({
  title,
  help,
  actions,
  children,
}: {
  title: string;
  help?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {actions}
      </div>
      {help && <p className={cls.muted}>{help}</p>}
      {children}
    </section>
  );
}

export function Feedback({ error, success }: { error?: string | null; success?: string | null }) {
  if (error) return <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  if (success) return <p className="text-sm text-green-700 dark:text-green-400">{success}</p>;
  return null;
}
