import Link from "next/link";
import { LogOut } from "lucide-react";
import { logoutAction } from "@/app/actions/auth";
import { BottomNav, TopNav } from "@/components/nav";
import { requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireAuth();
  return (
    <div className="min-h-dvh pb-24 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5" aria-label="Jobs — overview">
              <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-btn text-[0.85rem] font-semibold text-btn-ink">J</span>
              <span className="text-[0.98rem] font-semibold tracking-[-0.01em]">Jobs</span>
            </Link>
            <TopNav />
          </div>
          <form action={logoutAction}>
            <button className="flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[0.85rem] text-muted hover:bg-sunken hover:text-ink" title="Sign out">
              <LogOut size={15} aria-hidden />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-5 pt-8 sm:px-8 sm:pt-12">{children}</main>
      <BottomNav />
    </div>
  );
}
