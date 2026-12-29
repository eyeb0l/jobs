import { monthlyUsage, usageHistory } from "@/lib/ai/client";
import { DECISION_TASKS, TASKS } from "@/lib/ai/models";
import { formatDate } from "@/lib/text";
import { Badge, Section, cx } from "./ui";

const tasks = { ...TASKS, ...DECISION_TASKS };
const count = (value: number) => value.toLocaleString("en-GB");
const dollars = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const usd = (amount: number) => amount > 0 && amount < 0.0001 ? "<$0.0001" : `$${dollars.format(amount)}`;

export function AiSpend({ budget }: { budget: number }) {
  const now = new Date();
  const { rows, totals, reset } = monthlyUsage(now);
  const history = usageHistory(now);
  const remaining = budget - totals.cost;
  const status = !budget ? "No monthly limit" : remaining > 0 ? `${usd(remaining)} remaining`
    : remaining === 0 ? "Budget reached" : `${usd(-remaining)} over budget`;
  const when = formatDate(reset, { timeZone: "UTC", day: "numeric", month: "long" });

  return (
    <Section id="spend" title="Spend this month" className="border-t border-line"
      actions={<a href="#limits" className="inline-flex min-h-10 items-center text-sm font-medium text-accent hover:underline">Edit budget</a>}>
      <p className="-mt-3 mb-4 text-sm text-muted">Estimated from recorded tokens in USD. Resets on {when} at 00:00 UTC.</p>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 tabular-nums">
        <p className="text-sm text-muted"><strong className="text-xl font-semibold text-ink">{usd(totals.cost)}</strong>{budget > 0 && ` of ${usd(budget)}`}</p>
        <p className={cx("text-sm font-medium", budget > 0 && remaining <= 0 && "text-bad")}>{status}</p>
      </div>
      {budget > 0 && (
        <progress className="progress mt-2" aria-label="Budget used this month" value={Math.min(totals.cost, budget)} max={budget} />
      )}
      {!rows.length ? (
        <p className="mt-4 text-sm text-muted">No AI usage yet this month.</p>
      ) : (
        <>
          <p className="my-4 text-sm text-muted">
            {count(totals.calls)} {totals.calls === 1 ? "call" : "calls"}
            {totals.failed > 0 && <span className="text-warn"> · {count(totals.failed)} failed{totals.failedCost > 0 && ` (${usd(totals.failedCost)} included above)`}</span>}
            {totals.unmetered > 0 && <span className="mt-1 block">{count(totals.unmetered)} {totals.unmetered === 1 ? "call has" : "calls have"} no recorded tokens. The estimate may be low.</span>}
          </p>
          <div className="panel overflow-x-auto px-3 py-1 sm:px-4">
            <table className="w-full text-left text-[0.88rem]" aria-label="AI usage by task and model">
              <thead className="text-muted">
                <tr className="border-b border-line">
                  <th className="py-2 pr-3 font-medium">Task</th>
                  <th className="hidden py-2 pr-3 font-medium sm:table-cell">Model</th>
                  <th className="py-2 pr-3 text-right font-medium">Calls</th>
                  <th className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Tokens in / out</th>
                  <th className="py-2 text-right font-medium">Cost</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {rows.map(row => (
                  <tr key={JSON.stringify([row.task, row.model, row.fast])} className="border-b border-line last:border-0">
                    <td className="py-2.5 pr-3">
                      {tasks[row.task as keyof typeof tasks]?.label ?? row.task}
                      {!!row.fast && <Badge tone="accent" className="ml-2">Fast</Badge>}
                      <span className="mt-1 block text-xs text-muted sm:hidden">{row.model} · {count(row.inp)} in / {count(row.out)} out</span>
                      {row.failed > 0 && (
                        <span className="mt-1 block text-xs font-medium text-warn">{count(row.failed)} failed{row.failedCost > 0 && ` · ${usd(row.failedCost)}`}</span>
                      )}
                    </td>
                    <td className="hidden py-2 pr-3 text-ink-2 sm:table-cell">{row.model}</td>
                    <td className="py-2 pr-3 text-right">{count(row.calls)}</td>
                    <td className="hidden py-2 pr-3 text-right sm:table-cell">{count(row.inp)} / {count(row.out)}</td>
                    <td className="py-2 text-right whitespace-nowrap">{row.unmetered === row.calls ? <span className="text-muted">Unknown</span> : usd(row.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {history.length > 0 && (
        <details className="mt-5 text-sm">
          <summary className="min-h-10 w-fit py-2 font-medium text-accent">Previous 12 months</summary>
          <p className="mb-2 text-muted">Only months with recorded activity are shown. Failed calls with usage count towards the total.</p>
          <table className="w-full text-right tabular-nums" aria-label="Previous monthly AI costs">
            <thead className="text-muted"><tr>
              <th scope="col" className="py-2 text-left font-medium">Month</th>
              <th scope="col" className="font-medium">Calls</th>
              <th scope="col" className="font-medium">Failed</th>
              <th scope="col" className="font-medium">Cost</th>
            </tr></thead>
            <tbody>
              {history.map(row => (
                <tr key={row.month} className="border-t border-line">
                  <th scope="row" className="py-2.5 text-left font-medium">
                    {formatDate(row.month + "-01", { month: "short", year: "numeric", timeZone: "UTC" })}
                    {row.unmetered > 0 && <span className="mt-0.5 block text-xs font-normal text-warn">{count(row.unmetered)} unmetered</span>}
                  </th>
                  <td>{count(row.calls)}</td>
                  <td className={row.failed ? "text-warn" : ""}>
                    {count(row.failed)}
                    {row.failedCost > 0 && <span className="block text-xs">{usd(row.failedCost)}</span>}
                  </td>
                  <td>{row.unmetered === row.calls ? "Unknown" : usd(row.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </Section>
  );
}
