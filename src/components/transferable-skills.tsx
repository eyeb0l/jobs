import Link from "next/link";
import { approveTransfersAction, suggestTransfersAction } from "@/app/actions/settings";
import { aiAvailable } from "@/lib/ai/client";
import { transferQuote, transferReview } from "@/lib/matching/transfer";
import { getCv } from "@/lib/profile";
import { ActionForm, SubmitButton } from "./forms";
import { Section } from "./ui";

export function TransferableSkills() {
  const { cv } = getCv();
  const quote = transferQuote(cv);
  const { revision, stale, items } = transferReview(cv);
  const count = items.filter(s => s.approved).length;
  return (
    <Section id="transferable" title="Transferable skills" className="border-t border-line"
      description="Find different ways employers describe work you’ve done. Choose the phrases that fit your experience. Your CV and application documents stay unchanged.">
      {stale && <p className="mb-3 text-sm text-ink-2">Your CV changed. Previous suggestions are inactive. Generate a fresh set to review.</p>}
      {!quote.ready ? <Link href="/profile" className="text-accent">Add skills or experience to your CV first</Link>
        : !aiAvailable("cv_transfer") ? <Link href="/settings?tab=ai" className="text-accent">Set up an AI model and key to get suggestions</Link>
        : count < 18 && (
          <ActionForm action={suggestTransfersAction} className="grid justify-items-start gap-3 text-sm">
            <input type="hidden" name="quote" value={quote.key} />
            <label className="flex items-start gap-3">
              <input type="checkbox" name="confirm" required className="mt-0.5 size-4 shrink-0" />
              <span>Send my CV summary, skills, experience, projects, education and extra facts to {quote.model} for one request.
                <span className="block text-muted">Estimated cost US ${quote.usd.toFixed(4)}. Actual cost can vary. Matching runs locally after that.</span>
              </span>
            </label>
            <SubmitButton variant="secondary" pendingText="Finding phrases…">{items.length ? "Refresh suggestions" : "Suggest phrases"}</SubmitButton>
          </ActionForm>
        )}
      {items.length > 0 && (
        <ActionForm action={approveTransfersAction} protectEdits className="mt-5 grid gap-3 text-sm">
          <input type="hidden" name="revision" value={revision} />
          <p>Tick phrases to use in CV match and CV discovery. Collecting all vacancies keeps these phrases local. For keyword searches, select each phrase separately under <a className="text-accent underline" href="#search">What to search for</a> after saving.</p>
          <div key={revision} className="panel divide-y divide-line">
            {items.map(s => (
              <label className="flex cursor-pointer items-start gap-3 p-4 has-checked:bg-accent-soft/50" key={s.phrase}>
                <input type="checkbox" className="mt-1 size-4 shrink-0" name="phrase" value={s.phrase} defaultChecked={s.approved} />
                <span className="min-w-0 break-words">
                  <span className="font-semibold">{s.phrase}</span>
                  <span className="mt-1 block text-muted">From your CV · {s.evidence}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <SubmitButton pendingText="Saving…">Save transferable skills</SubmitButton>
            <Link href="/jobs?sort=cv" className="font-medium text-accent hover:underline">View CV matches</Link>
          </div>
        </ActionForm>
      )}
    </Section>
  );
}
