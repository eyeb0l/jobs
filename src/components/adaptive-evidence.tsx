import Link from "next/link";
import { dimensionLabels, MAX_SHIFT, MIN_GROUP, MIN_OUTCOMES, type AdaptiveEvidence } from "@/lib/matching/adaptive";

export function AdaptiveSummary({ evidence, cv = false, discovery }: { evidence: AdaptiveEvidence; cv?: boolean; discovery?: boolean }) {
  const { overall, groups, pending } = evidence;
  const characteristics = [...groups.values()]
    .sort((a, b) => Math.abs(b.shift ?? 0) - Math.abs(a.shift ?? 0) || b.count - a.count);
  const status = (
    <p className="mt-1 text-sm text-ink-2">
      {overall.count < MIN_OUTCOMES
        ? `${cv ? "" : "Best fit order for now. "}${overall.count} of ${MIN_OUTCOMES} recorded outcomes needed before feedback can affect the order.`
        : !characteristics.some((g) => g.shift !== null)
          ? `${cv ? "" : "Best fit order for now. "}No group has enough comparable outcomes yet.`
          : `Based on ${overall.count} recorded outcomes. New opportunities can move up or down by up to ${MAX_SHIFT} ranking points.`}
    </p>
  );
  return (
    <section className="mt-5 rounded-lg border border-line bg-surface p-4" aria-labelledby="adaptive-title">
      <h2 id="adaptive-title" className="font-semibold">{cv ? "CV match" : "Adaptive fit"}</h2>
      {cv && (
        <p className="mt-1 text-sm text-ink-2">
          CV points reflect shared wording, similar responsibilities and approved transferable skills. Titles carry no weight. The fit filter uses the separate fit score.{" "}
          <Link href="/settings?tab=sources#search" className="font-medium text-accent hover:underline">
            {discovery ? "Edit CV discovery" : "Use CV discovery for new jobs"}
          </Link>{" · "}
          <Link href="/settings?tab=sources#transferable" className="font-medium text-accent hover:underline">Find transferable skills</Link>
        </p>
      )}
      {!cv && status}
      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer font-medium">View ranking evidence</summary>
        {cv && status}
        {cv && <p className="mt-3 text-muted">Closed jobs and those outside your current location, work mode or keyword rules come last. Short adverts may have fewer matches. Check the original for requirements.</p>}
        <p className="mt-3 text-muted">
          {overall.interviews} of {overall.count} applications with a recorded outcome reached interview or offer.
          {" "}{pending} without a measured outcome excluded. Update an application’s status to add evidence.
          Each application counts once at its furthest recorded stage. Agency contact carries less weight than employer contact,
          then screening, interview and offer. An explicit no response or rejection counts as zero unless contact or a further stage was recorded.
        </p>
        <p className="mt-2 text-muted">
          Jobs are grouped by {cv ? "employer, location and work mode" : "title, employer, location, work mode and assessed fit"}. A group needs {MIN_GROUP} outcomes
          and {MIN_GROUP} outcomes in other groups for the same characteristic.
          Smaller groups get less weight. Matching adjustments are averaged. Your fit scores and minimum-fit filter stay the same.
        </p>
        {characteristics.length > 0 && (
          <div className="mt-3 max-h-72 overflow-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Outcomes and ranking adjustments by job characteristic</caption>
              <thead className="border-b border-line text-muted">
                <tr><th scope="col">Characteristic</th><th scope="col" className="px-2">Interview or offer</th><th scope="col" className="text-right">Points</th></tr>
              </thead>
              <tbody>{characteristics.map((g) => (
                <tr key={g.dimension + ":" + g.label} className="border-b border-line last:border-0">
                  <th scope="row" className="break-words py-2 font-normal"><span className="block text-xs text-muted">{dimensionLabels[g.dimension]}</span>{g.label}</th>
                  <td className="px-2 tabular-nums">{g.interviews}/{g.count} ({Math.round(100 * g.interviews / g.count)}%)</td>
                  <td className="text-right tabular-nums">{g.shift === null ? "—" : (g.shift > 0 ? "+" : "") + g.shift.toFixed(1)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </details>
    </section>
  );
}
