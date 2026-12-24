import type { Cv } from "../types";
import type { Flag, Statement } from "./doc-types";

// Keep structured end dates alongside the display text: finding a start year anywhere
// in a citation does not establish that it was the year of graduation.
export type FactSources = Map<string, string> & {
  education?: ReadonlyMap<string, Pick<Cv["education"][number], "qualification" | "institution" | "end">>;
  roleBySourceId?: ReadonlyMap<string, Pick<Cv["experience"][number], "id" | "title">>;
};

/** Map of citable id → the text it stands for (bullets carry their role context). */
export function sourceMap(cv: Cv, extra: { job?: string; goals?: string; preferences?: string } = {}): FactSources {
  const m: FactSources = new Map<string, string>();
  m.education = new Map(cv.education.map((e) => [e.id, e]));
  const roles = new Map<string, Pick<Cv["experience"][number], "id" | "title">>();
  m.roleBySourceId = roles;
  if (cv.headline) m.set("headline", cv.headline);
  if (cv.summary) m.set("summary", cv.summary);
  for (const e of cv.experience) {
    const header = `${e.title} at ${e.employer} ${e.location} ${e.start} – ${e.end}`;
    m.set(e.id, header);
    roles.set(e.id, e);
    for (const b of e.bullets) {
      m.set(b.id, `${b.text} (${header})`);
      roles.set(b.id, e);
    }
  }
  for (const p of cv.projects) {
    m.set(p.id, `${p.name} ${p.url}`);
    for (const b of p.bullets) m.set(b.id, `${b.text} (project: ${p.name})`);
  }
  // Same shape as the fact base, so "2023 – 2026" reads as a date range with an end date.
  for (const e of cv.education)
    m.set(e.id, [e.qualification, e.institution, e.grade, [e.start, e.end].filter(Boolean).join(" – "), e.details].filter(Boolean).join(" | "));
  for (const c of cv.certifications) m.set(c.id, [c.name, c.issuer, c.date].join(" "));
  for (const s of cv.skills) m.set(s.id, s.name);
  for (const l of cv.languages) m.set(l.id, `${l.name} ${l.level}`);
  for (const f of cv.facts) m.set(f.id, f.text);
  if (cv.interests) m.set("interests", cv.interests);
  if (extra.job) m.set("job", extra.job);
  if (extra.goals) m.set("goals", extra.goals);
  if (extra.preferences) m.set("preferences", extra.preferences);
  return m;
}

/** The exact cited evidence sent to the shared AI checker, also used by the free estimator. */
export function factCheckInput(statements: Pick<Statement, "id" | "text" | "sourceIds">[], sources: Map<string, string>): string {
  const lines = statements.map((s) => {
    const cited = s.sourceIds
      .filter((id) => sources.has(id) && id !== "job")
      .map((id) => `    [${id}] ${sources.get(id)}`)
      .join("\n");
    return `<statement id="${s.id}">\n  ${s.text}\n  cited facts:\n${cited || "    (none)"}${s.sourceIds.includes("job") ? "\n    [job] (the job advert)" : ""}\n</statement>`;
  });
  return `${sources.has("job") ? `<job_advert>\n${sources.get("job")!.slice(0, 20000)}\n</job_advert>\n\n` : ""}${lines.join("\n\n")}`;
}

const WORD_NUMBERS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", fifty: "50", hundred: "100", dozen: "12",
};

/** Numbers mentioned in text, normalised ("1,200" → "1200", "five" → "5"). */
export function numbersIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) out.add(m[0].replace(/,/g, "").replace(/\.0+$/, ""));
  for (const w of text.toLowerCase().match(/\b[a-z]+\b/g) ?? []) if (WORD_NUMBERS[w]) out.add(WORD_NUMBERS[w]);
  return [...out];
}

const INFLATION_FAMILIES: [string, RegExp][] = [
  ["led", /\b(led|lead|leads|leading|leader|leadership)\b/i],
  ["managed", /\b(manage|managed|manages|managing|manager|management)\b/i],
  ["headed", /\b(head|headed|heading)\b/i],
  ["spearheaded", /\bspearhead(ed|ing|s)?\b/i],
  ["owned", /\b(own|owned|owning|owner|ownership)\b/i],
  ["directed", /\b(direct|directed|directing|director)\b/i],
  ["architected", /\barchitect(ed|ing|ure)?\b/i],
  ["founded", /\b(found|founded|founder|co-founded)\b/i],
  ["oversaw", /\b(oversaw|oversee|oversees|overseeing|oversight)\b/i],
  ["supervised", /\bsupervis(e|ed|es|ing|or)\b/i],
  ["mentored", /\bmentor(ed|ing|s|ship)?\b/i],
  ["expert", /\b(expert|expertise)\b/i],
  ["senior", /\bsenior\b/i],
];

const PAID_WORK = String.raw`(?:paid|salaried) (?:employment|work|role|position|job)`;
const PAID_WORK_MENTION = new RegExp(String.raw`\b${PAID_WORK}\b`, "i");
// A mention alone can be an aspiration or a description of the advertised role.
// Only explicit past/current assertions get an automatic error; other wording
// remains subject to semantic AI review.
const PAID_WORK_ASSERTION = new RegExp(
  String.raw`(?:(?:\bI\s+(?:(?:have|had)\s+)?|(?:^|[.!?]\s+))(?:gained|held|undertook|performed|worked in)|\bI (?:have|had|hold|work in|am in|was in)|\bmy)\s+(?:(?:a|an|the)\s+)?${PAID_WORK}\b`,
  "i",
);

const COMMON_CAPS = new Set(
  ("I A An The My Our This That These In On At For With And But Or As By From To Of Over Under During Across Within Since " +
    "Dear Yours Kind Regards Sincerely Faithfully Hiring Manager Team Ltd UK NI CV Northern Ireland Belfast British English " +
    "January February March April May June July August September October November December Present Current").split(" "),
);

/** Distinctive terms: capitalised words mid-sentence, acronyms, or tech-like tokens (C#, Node.js, ISO 27001). */
export function distinctiveTerms(text: string): string[] {
  const out = new Set<string>();
  const sentences = text.split(/(?<=[.!?:;])\s+|\n+/);
  for (const sentence of sentences) {
    const words = sentence.match(/[A-Za-z][A-Za-z0-9+#.\-/&']*[A-Za-z0-9+#]|[A-Z]/g) ?? [];
    words.forEach((w, i) => {
      const clean = w.replace(/['’]s$/, "");
      if (COMMON_CAPS.has(clean)) return;
      const techy = /[+#]|\.[a-z]|[a-z][A-Z]|\d/.test(clean);
      const acronym = /^[A-Z]{2,}$/.test(clean);
      const capitalised = /^[A-Z]/.test(clean) && i > 0;
      if (techy || acronym || capitalised) out.add(clean);
    });
  }
  return [...out];
}

const has = (hay: string, needle: string) => hay.toLowerCase().includes(needle.toLowerCase());
const literalPhrase = (text: string) => text.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(String.raw`\s+`);

/**
 * Deterministic checks that don't need a model:
 * citations exist, numbers appear in cited facts, distinctive terms exist in the fact base,
 * and claim strength (led/managed/…) isn't stronger than the cited facts.
 */
export function checkStatement(
  s: Pick<Statement, "text" | "sourceIds">,
  sources: FactSources,
  opts: { allowJobTerms: boolean },
): Flag[] {
  const flags: Flag[] = [];
  const text = s.text.trim();
  if (!text) return flags;
  const known = s.sourceIds.filter((id) => sources.has(id));
  const unknown = s.sourceIds.filter((id) => !sources.has(id));
  if (!s.sourceIds.length) flags.push({ kind: "no_source", severity: "error", message: "No supporting fact cited." });
  if (unknown.length)
    flags.push({ kind: "unknown_source", severity: "error", message: `Cites facts that don't exist (${unknown.join(", ")}).` });

  const cited = known.map((id) => sources.get(id)!).join("\n");
  const factText = [...sources.entries()].filter(([k]) => k !== "job").map(([, v]) => v).join("\n");
  const jobText = sources.get("job") ?? "";

  const citedNums = new Set(numbersIn(cited));
  const missingNums = numbersIn(text).filter((n) => !citedNums.has(n));
  if (missingNums.length)
    flags.push({
      kind: "number",
      severity: "error",
      message: `Number${missingNums.length > 1 ? "s" : ""} ${missingNums.join(", ")} not found in the cited facts.`,
    });

  // Match a year directly attached to a recognised completion phrase. Do not
  // search through arbitrary clauses: "after enrolling in 2023" is not graduation.
  const degrees = [...new Set(known)].flatMap((id) => sources.education?.has(id) ? [sources.education.get(id)!] : []);
  const negatedCompletion = /\b(?:not|never)\s+(?:yet\s+)?(?:graduated|completed)\b/i.test(text);
  if (degrees.length === 1 && !negatedCompletion) {
    const degree = degrees[0]!;
    const qualification = [degree.qualification, "degree", "LLB", "LLM", "BSc", "BA", "MSc", "MA", "PhD"].filter(Boolean).map(literalPhrase).join("|");
    const institution = degree.institution ? String.raw`(?:\s+from\s+(?:the\s+)?${literalPhrase(degree.institution)})?` : "";
    const completion = new RegExp(String.raw`\b(?:graduated${institution}|completed\s+(?:(?:my|the|a|an)\s+)?(?:${qualification}))\s+in\s+((?:19|20)\d{2})\b`, "i").exec(text);
    const endYear = /\b(?:19|20)\d{2}\b/.exec(degree.end)?.[0];
    if (completion && endYear && completion[1] !== endYear)
      flags.push({ kind: "education_date", severity: "error", message: `Claims completion in ${completion[1]}, but the cited qualification ends in ${endYear}.` });
  }

  // Only one explicitly voluntary role can establish this automatic conflict.
  // Mixed roles, other facts, and pay evidence need semantic attribution.
  const citedRoles = known.map((id) => sources.roleBySourceId?.get(id));
  const role = citedRoles[0];
  const oneVoluntaryRole = role && citedRoles.every((r) => r?.id === role.id) && (/^volunteer$/i.test(role.title.trim()) || /\b(?:voluntary|unpaid)\b/i.test(role.title));
  const payEvidence = PAID_WORK_MENTION.test(cited) || /\b(?:salary|wages?|remuneration|hourly pay)\b/i.test(cited);
  if (oneVoluntaryRole && PAID_WORK_ASSERTION.test(text) && !payEvidence && !/\b(?:not|no|never)\b[^.!?]*\b(?:paid|salaried)\b/i.test(text))
    flags.push({ kind: "employment_type", severity: "error", message: "The cited voluntary experience does not establish paid employment." });

  const novel = distinctiveTerms(text).filter((t) => !has(factText, t) && !(opts.allowJobTerms && has(jobText, t)));
  if (novel.length) {
    const fromJob = novel.filter((t) => has(jobText, t));
    const other = novel.filter((t) => !has(jobText, t));
    if (fromJob.length)
      flags.push({ kind: "new_term", severity: "warning", message: `“${fromJob.join("”, “")}” comes from the job advert, not your CV.` });
    if (other.length) flags.push({ kind: "new_term", severity: "warning", message: `“${other.join("”, “")}” isn't in your CV.` });
  }

  for (const [label, re] of INFLATION_FAMILIES) {
    if (re.test(text) && !re.test(cited) && !(opts.allowJobTerms && known.includes("job") && re.test(jobText) && !/\b(I|my)\b/.test(text))) {
      flags.push({ kind: "inflation", severity: "warning", message: `Says “${label}”, which the cited facts don't.` });
    }
  }
  return flags;
}

/**
 * Skills the writer wants to add that aren't on the CV's skills list. Each must cite a candidate-written
 * source (a job-local answer or a saved additional fact) whose text names the skill, and not repeat a chosen skill.
 */
export function groundedExtraSkills(
  proposed: { name: string; sourceId: string }[],
  candidateText: Map<string, string>,
  chosen: string[],
): string[] {
  const out: string[] = [];
  const seen = new Set(chosen.map((c) => c.toLowerCase()));
  for (const s of proposed) {
    const name = s.name.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key) || !candidateText.get(s.sourceId)?.toLowerCase().includes(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}
