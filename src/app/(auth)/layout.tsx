export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-16">
      <div className="w-full max-w-[380px]">
        <div className="mb-10 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-[7px] bg-btn text-[0.95rem] font-semibold text-btn-ink">J</span>
          <span className="text-[1.05rem] font-semibold tracking-[-0.01em]">Jobs</span>
        </div>
        {children}
      </div>
    </main>
  );
}
