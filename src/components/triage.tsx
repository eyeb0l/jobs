"use client";

import { Bookmark, BookmarkCheck, RotateCcw, Undo2, X } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { changeTriageAction } from "@/app/actions/jobs";
import type { Triage } from "@/lib/types";
import { Spinner } from "./forms";
import { cx } from "./ui";

export function TriageList({ children, empty }: { children: ReactNode; empty: boolean }) {
  const [result, action, pending] = useActionState(changeTriageAction, null);
  const [hidden, setHidden] = useState(false);
  return (
    <form action={action} onSubmit={() => setHidden(false)}>
      {children}
      {result && !hidden && (
        <div className={cx(
          "mx-auto flex max-w-md items-center gap-2 rounded-xl border border-line-strong bg-surface p-2 pl-4 text-sm",
          empty ? "mt-3" : "fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 shadow-lg md:bottom-6",
        )}>
          <span role="status" className={cx("line-clamp-2 min-w-0 flex-1", result.error && "text-bad")}>{result.message}</span>
          {result.undo && (
            <button type="submit" name="undo" value={result.undo} disabled={pending} className="flex min-h-10 items-center gap-1.5 rounded-lg px-3 font-medium text-accent hover:bg-accent-soft">
              <Undo2 size={16} aria-hidden /> Undo
            </button>
          )}
          <button type="button" aria-label="Close message" onClick={() => setHidden(true)} className="rounded-lg p-2.5 text-muted hover:bg-sunken">
            <X size={17} aria-hidden />
          </button>
        </div>
      )}
    </form>
  );
}

export function TriageButtons({ id, title, triage, updatedAt, tracked }: {
  id: string; title: string; triage: Triage; updatedAt: string; tracked: boolean;
}) {
  const { pending, data } = useFormStatus();
  const saved = triage === "saved";
  function button(to: Triage, label: string, icon: ReactNode) {
    const value = [id, triage, to, updatedAt].join("|");
    return (
      <button
        type="submit" name="change" value={value} title={label}
        aria-label={`${label} ${title}`} disabled={pending}
        className={cx(
          "inline-flex size-10 items-center justify-center rounded-lg",
          saved && to === "new" ? "text-accent" : "text-muted",
          to === "dismissed" ? "hover:bg-bad-soft hover:text-bad" : "hover:bg-accent-soft hover:text-accent",
        )}>
        {data?.get("change") === value ? <Spinner /> : icon}
      </button>
    );
  }
  return (
    <div className="relative z-10 flex shrink-0 items-start self-start">
      {button(saved ? "new" : "saved", saved ? "Unsave" : "Save", saved ? <BookmarkCheck size={19} /> : <Bookmark size={19} />)}
      {triage === "dismissed" ? button("new", "Restore", <RotateCcw size={18} />)
        : !tracked && button("dismissed", "Dismiss", <X size={19} />)}
    </div>
  );
}
