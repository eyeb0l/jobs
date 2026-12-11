import { Brand } from "@/components/brand";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 text-center"><Brand /></div>
        <div className="panel p-6 sm:p-9">{children}</div>
      </div>
    </main>
  );
}
