"use client";

import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { checkSavedSearchesAction, savedSearchAction } from "@/app/actions/saved-searches";
import { ActionForm, SubmitButton } from "./forms";
import { Button, Input } from "./ui";

type Search = { id: string; name: string; href: string; summary: string };

export function SavedSearchList({ items, current, filters, maxLength }: {
  items: Search[]; current?: string; filters?: Pick<Search, "href" | "summary">; maxLength: number;
}) {
  const [editing, edit] = useState<string>();
  const [counts, check] = useActionState(checkSavedSearchesAction, null);
  return (
    <>
      <form action={check} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <p className="text-muted" role="status">{counts ? "Results at last check" : "Check how many jobs match each search."}</p>
        <SubmitButton variant="secondary" size="sm" pendingText="Checking…">{counts ? "Refresh counts" : "Check matches"}</SubmitButton>
      </form>
      {items.map(item => {
        const count = counts?.find(c => c.id === item.id);
        if (editing === item.id) return (
          <ActionForm key={item.id} action={savedSearchAction} className="space-y-3 px-4 py-3">
            <input type="hidden" name="replace" value={item.id} />
            <input type="hidden" name="href" value={item.href} />
            <label className="grid max-w-md gap-1.5 font-medium">Saved search name
              <Input name="name" autoFocus className="font-normal" required maxLength={maxLength} defaultValue={item.name} />
            </label>
            <p className="text-muted">{item.summary}</p>
            {filters && (
              <label className="flex items-start gap-2">
                <input type="checkbox" name="current" value={filters.href} className="mt-0.5" />
                <span>Replace with the filters in the current results
                  <span className="mt-1 block text-muted">{filters.summary}</span>
                </span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <SubmitButton size="sm">Update search</SubmitButton>
              <Button type="button" variant="ghost" size="sm" onClick={() => edit(undefined)}>Cancel</Button>
            </div>
          </ActionForm>
        );
        return (
          <div key={item.id} className="flex items-center justify-between px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <Link href={item.href} prefetch={false} className="block" aria-current={current === item.id ? "page" : undefined}>
                <span className="font-semibold text-accent hover:underline">{item.name}</span>
                {current === item.id && <span className="ml-2 text-xs text-muted">Current search</span>}
                <span className="mt-0.5 block text-muted">{item.summary}</span>
              </Link>
              {count && <div className="mt-1 flex flex-wrap items-center gap-x-2 tabular-nums">
                <span>{count.total.toLocaleString("en-GB")} {count.total === 1 ? "match" : "matches"}</span>
                {count.today ? <Link href={count.todayHref} prefetch={false} className="py-1 font-medium text-accent underline">
                  {count.today.toLocaleString("en-GB")} added today<span className="sr-only"> for {item.name}</span>
                </Link> : <span className="text-muted">None added today</span>}
              </div>}
              {counts && !count && <p className="mt-1 text-warn">Changed or removed elsewhere. Refresh the page.</p>}
            </div>
            <Button type="button" variant="ghost" size="sm" aria-label={`Edit saved search ${item.name}`} onClick={() => edit(item.id)}>
              <Pencil size={16} aria-hidden />
            </Button>
            <ActionForm action={savedSearchAction} confirmMessage={`Remove “${item.name}” from saved searches? Your jobs will stay as they are.`}>
              <input type="hidden" name="remove" value={item.id} />
              <SubmitButton variant="ghost" size="sm" aria-label={`Remove saved search ${item.name}`}><Trash2 size={16} aria-hidden /></SubmitButton>
            </ActionForm>
          </div>
        );
      })}
    </>
  );
}
