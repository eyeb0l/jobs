import { quickStatusAction } from "@/app/actions/jobs";
import { APPLICATION_STATUSES } from "@/lib/types";

export function StatusSelect({ jobId, status, label }: { jobId: string; status: string; label: string }) {
  return (
    <form action={quickStatusAction} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={jobId} />
      <select
        name="status"
        defaultValue={status}
        aria-label={`Status for ${label}`}
        className="h-7 rounded-[5px] border border-line bg-surface px-1.5 text-[0.78rem] text-ink-2 focus:border-ink focus:outline-none"
      >
        {Object.entries(APPLICATION_STATUSES).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <button type="submit" aria-label={`Save status for ${label}`} className="h-7 rounded-[5px] border border-line bg-surface px-2 text-[0.78rem] font-medium hover:bg-sunken">
        Save
      </button>
    </form>
  );
}
