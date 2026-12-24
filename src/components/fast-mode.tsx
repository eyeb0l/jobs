import { fastModeCost, supportsFastMode } from "@/lib/ai/models";
import type { DocContent } from "@/lib/cv/doc-types";
import type { Config } from "@/lib/settings";

type Kind = DocContent["kind"];
export type WriterRoutes = Partial<Record<Kind, Config["ai"]["routes"]["cv_tailor"]>>;

const TASK = { cv: "cv_tailor", cover_letter: "cover_letter" } as const;
const NAME: Record<Kind, string> = { cv: "CV", cover_letter: "Cover letter" };

/**
 * Per-run fast mode choice for a form that writes documents, starting from the saved setting.
 * `routes` has an entry for every document the form can write. Renders nothing when none can use fast mode.
 */
export function FastModeToggle({ routes }: { routes: WriterRoutes }) {
  const kinds = Object.keys(routes) as Kind[];
  const writers = kinds.flatMap((kind) => {
    const route = routes[kind];
    return route && supportsFastMode(route.model, TASK[kind]) ? [{ kind, fast: route.fast, cost: fastModeCost(route.model) }] : [];
  });
  if (!writers.length) return null;
  // One box can't show two different saved settings, so each document gets its own when they differ.
  const split = writers.some((w) => w.fast !== writers[0]!.fast);
  const sameCost = writers.every((w) => w.cost === writers[0]!.cost);
  const boxes = split
    ? writers.map((w) => ({ kinds: w.kind as string, label: `Fast mode · ${NAME[w.kind]}`, hints: [w.cost], fast: w.fast }))
    : [{
        kinds: writers.map((w) => w.kind).join(" "),
        label: "Fast mode",
        hints: writers.length < kinds.length ? [`${NAME[writers[0]!.kind]} only · ${writers[0]!.cost}`]
          : sameCost ? [writers[0]!.cost]
          : writers.map((w) => `${NAME[w.kind]}: ${w.cost}`),
        fast: writers[0]!.fast,
      }];
  return (
    <div className="grid gap-2">
      {/* An unticked box submits nothing, so this tells the action the choice was offered. */}
      <input type="hidden" name="fast_override" value="1" />
      {boxes.map((box) => (
        <label key={box.kinds} className="flex items-start gap-2.5 text-[0.9rem]">
          <input type="checkbox" name="fast" value={box.kinds} defaultChecked={box.fast} className="mt-1 h-4 w-4" />
          <span className="min-w-0">
            <span className="font-medium">{box.label}</span>
            {box.hints.map((hint) => <span key={hint} className="block text-[0.82rem] text-muted">{hint}</span>)}
          </span>
        </label>
      ))}
    </div>
  );
}

/** The choice made in FastModeToggle, or undefined (use the saved setting) when the form didn't offer one. */
export function fastChoice(fd: FormData, kind: Kind): boolean | undefined {
  if (!fd.has("fast_override")) return undefined;
  return fd.getAll("fast").some((kinds) => String(kinds).split(" ").includes(kind));
}
