import Link from "next/link";
import { cx } from "./ui";

export function Tabs({ items, active }: { items: { key: string; label: React.ReactNode; href: string; count?: number }[]; active: string }) {
  return (
    <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
      <nav className="flex min-w-max gap-6 border-b border-line" aria-label="Sections">
        {items.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === active ? "page" : undefined}
            className={cx(
              "-mb-px flex items-center gap-2 border-b-2 py-3 text-[0.92rem] transition-colors",
              t.key === active ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined && <span className="rounded-full bg-sunken px-1.5 text-[0.72rem] tabular-nums text-muted">{t.count}</span>}
          </Link>
        ))}
      </nav>
    </div>
  );
}
