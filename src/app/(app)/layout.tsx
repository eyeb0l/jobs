import Link from "next/link";
import { LogOut } from "lucide-react";
import { logoutAction } from "@/app/actions/auth";
import { Brand } from "@/components/brand";
import { BottomNav, TopNav } from "@/components/nav";
import { requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireAuth();
  return (
    <div className="min-h-dvh pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0">
      <a className="sr-only z-50 rounded-lg bg-btn px-4 py-2 text-btn-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3" href="#main">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-4 px-4 sm:px-8 lg:gap-10">
          <Link href="/" className="inline-flex rounded-lg" aria-label="Jobs — overview"><Brand /></Link>
          <TopNav />
          <form data-leave="" action={logoutAction} className="ml-auto">
            <button className="flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm text-muted hover:bg-sunken hover:text-ink" aria-label="Sign out">
              <LogOut size={17} aria-hidden />
              <span>Sign out</span>
            </button>
          </form>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-[1240px] px-4 pt-6 outline-none sm:px-8 sm:pt-9">{children}</main>
      <BottomNav />
    </div>
  );
}
