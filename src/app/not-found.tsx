import { Brand } from "@/components/brand";
import { LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg px-5 py-20">
      <Brand />
      <h1 className="mt-7 text-3xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-3 text-muted">The link may be out of date, or this item may have been deleted.</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <LinkButton href="/" variant="primary">Overview</LinkButton>
        <LinkButton href="/jobs?view=all">All jobs</LinkButton>
      </div>
    </main>
  );
}
