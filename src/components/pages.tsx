import { ChevronLeft, ChevronRight } from "lucide-react";
import { LinkButton } from "./ui";

export function Pages({ label, page, pages, href }: { label: string; page: number; pages: number; href: (page: number) => string }) {
  if (pages < 2) return null;
  return (
    <nav aria-label={label} className="mt-5 flex flex-wrap items-center justify-center gap-3 text-sm tabular-nums">
      {page > 1 && <LinkButton size="sm" href={href(page - 1)}><ChevronLeft size={15} /> Previous</LinkButton>}
      <span className="text-muted">Page {page} of {pages}</span>
      {page < pages && <LinkButton size="sm" href={href(page + 1)}>Next <ChevronRight size={15} /></LinkButton>}
    </nav>
  );
}
