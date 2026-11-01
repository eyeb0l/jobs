"use client";

import { BriefcaseBusiness, KanbanSquare, LayoutGrid, Settings, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

const ITEMS = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/jobs", label: "Jobs", icon: BriefcaseBusiness },
  { href: "/applications", label: "Applications", icon: KanbanSquare },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/") || (href === "/jobs" && path.startsWith("/documents"));
}

export function TopNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {ITEMS.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={isActive(path, i.href) ? "page" : undefined}
          className={cx(
            "rounded-[6px] px-3 py-1.5 text-[0.9rem] transition-colors",
            isActive(path, i.href) ? "bg-sunken font-medium text-ink" : "text-muted hover:text-ink",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid grid-cols-5">
        {ITEMS.map((i) => {
          const active = isActive(path, i.href);
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={active ? "page" : undefined}
                className={cx("flex flex-col items-center gap-1 py-2.5 text-[0.68rem]", active ? "font-medium text-ink" : "text-muted")}
              >
                <i.icon size={20} strokeWidth={active ? 2.1 : 1.7} aria-hidden />
                {i.label === "Applications" ? "Applied" : i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
