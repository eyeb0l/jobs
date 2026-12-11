"use client";

import { Button, LinkButton } from "@/components/ui";

export default function PageError({ retry }: { retry: () => void }) {
  return (
    <section className="panel mx-auto max-w-lg p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Couldn’t load this page</h1>
      <p className="mt-2 text-muted">Check your connection and try again. If you were saving changes, check the record before resubmitting.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="primary" onClick={retry}>Try again</Button>
        <LinkButton href="/">Return to overview</LinkButton>
      </div>
    </section>
  );
}
