import Link from "next/link";
import { cx } from "./ui";

export function Tabs({ items, active }: { items: { key: string; label: React.ReactNode; href: string; count?: number }[]; active: string }) {
  const counts = items.every((item) => item.count !== undefined);
  return (
    <nav aria-label="Sections" className={cx(
      "grid gap-1 rounded-xl border border-line bg-surface p-1 sm:flex sm:w-fit sm:max-w-full sm:flex-wrap",
      counts ? "grid-cols-4" : "grid-cols-2",
    )}>
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cx(
            "flex min-h-11 items-center justify-center rounded-lg px-2 py-2 text-center font-medium leading-snug sm:min-h-10 sm:px-4 sm:text-[0.91rem]",
            counts ? "flex-col gap-1 max-sm:px-0 text-[0.8rem] sm:flex-row sm:gap-2" : "text-sm",
            t.key === active ? "bg-accent-soft text-accent" : "text-muted hover:bg-sunken hover:text-ink",
          )}>
          {t.label}
          {t.count !== undefined && <span className={cx(
            "min-w-5 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums",
            t.key === active ? "bg-btn text-btn-ink" : "bg-sunken text-muted",
          )}>{t.count.toLocaleString("en-GB")}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** A short index for the long, independent sections of an editor or settings form. */
export function SectionIndex({ links }: { links: [string, string][] }) {
  const items = (
    <ul className="grid grid-cols-2 gap-x-3 lg:grid-cols-1">
      {links.map(([id, label]) => (
        <li key={id}>
          <a href={`#${id}`} className="flex min-h-10 items-center rounded-lg px-2 text-sm text-ink-2 hover:bg-accent-soft hover:text-accent">{label}</a>
        </li>
      ))}
    </ul>
  );
  return (
    <nav aria-label="On this page" className="mt-4 self-start lg:sticky lg:top-24 lg:mt-7 lg:w-full lg:border-l lg:border-line lg:pl-4">
      <details className="lg:hidden">
        <summary className="min-h-10 py-2 text-sm font-medium text-accent">On this page</summary>
        {items}
      </details>
      <div className="hidden lg:block">
        <p className="mb-2 px-2 text-sm font-semibold">On this page</p>
        {items}
      </div>
    </nav>
  );
}
