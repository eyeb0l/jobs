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

function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const path = usePathname();
  return ITEMS.map(({ href, label, icon: Icon }) => {
    const active = path === href || path.startsWith(href + "/") || (href === "/jobs" && path.startsWith("/documents/"));
    return (
      <Link key={href} href={href} aria-label={mobile && label === "Applications" ? "Applications tracker" : undefined} aria-current={active ? "page" : undefined}
        className={cx(
          "relative flex items-center justify-center font-medium focus-visible:-outline-offset-4",
          mobile
            ? "flex-col gap-1 py-2.5 text-[0.71rem]"
            : "h-full gap-2 px-2.5 text-[0.92rem] lg:px-4",
          active ? "text-accent" : "text-muted hover:bg-sunken hover:text-ink",
        )}>
        <Icon size={mobile ? 21 : 17} strokeWidth={active ? 2.25 : 1.8} aria-hidden className={mobile ? "" : "hidden lg:block"} />
        {mobile && label === "Applications" ? "Tracker" : label}
        {active && <span className={cx("absolute inset-x-3 h-[3px] rounded-full bg-accent", mobile ? "top-0" : "bottom-0")} />}
      </Link>
    );
  });
}

export function TopNav() {
  return <nav aria-label="Main" className="hidden h-full items-center gap-1 md:flex"><NavLinks /></nav>;
}

export function BottomNav() {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      <NavLinks mobile />
    </nav>
  );
}
