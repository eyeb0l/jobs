import { normaliseSpace, tokens } from "../text";
import type { Cv, NormalisedJob, Profile } from "../types";

const TITLE_NOISE = new Set(["senior", "junior", "lead", "principal", "staff", "head", "mid", "level", "i", "ii", "iii", "iv", "graduate", "trainee", "associate", "remote", "hybrid", "uk", "ni", "belfast", "x", "f", "m"]);

function titleTokens(s: string): Set<string> {
  return new Set(tokens(s.replace(/[()[\]|,–—-]/g, " ")).filter((t) => !TITLE_NOISE.has(t)));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / Math.min(a.size, b.size) * (inter / Math.max(a.size, b.size)) ** 0.25;
}

/** The first term found as whole words, ignoring case. */
function firstMention(text: string, terms: string[]) {
  const haystack = text.toLowerCase();
  return terms.map((t) => t.trim()).find((t) =>
    t && new RegExp(`(^|[^a-z0-9])${t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(haystack));
}

export function titleExclusion(title: string, profile: Pick<Profile, "excludeTitles">) {
  const term = firstMention(normaliseSpace(title), profile.excludeTitles.map(normaliseSpace));
  return term ? `Job title contains “${term}”` : null;
}

/** The user's own exclusions: by title alone, then by anything the advert mentions. */
export function keywordExclusion(job: Pick<NormalisedJob, "title" | "description">, profile: Profile) {
  const title = titleExclusion(job.title, profile);
  if (title) return title;
  const term = firstMention(`${job.title}\n${job.description}`, profile.excludeKeywords);
  return term ? `Contains excluded keyword “${term}”` : null;
}

export interface Prescore {
  score: number;
  titleScore: number;
  skillHits: string[];
  excluded: string | null;
}

/**
 * Cheap relevance estimate used to rank and decide which jobs get an AI assessment.
 * Only *positive* overlap counts: a job is never penalised for listing requirements
 * the candidate lacks (employer requirements are a wishlist).
 */
export function prescore(job: NormalisedJob, profile: Profile, cv: Cv): Prescore {
  const excluded = keywordExclusion(job, profile);
  if (excluded) return { score: 0, titleScore: 0, skillHits: [], excluded };
  const haystack = `${job.title}\n${job.description}`.toLowerCase();

  // Title similarity against target titles (fall back to CV job titles / headline).
  const targets = profile.targetTitles.length
    ? profile.targetTitles
    : [cv.headline, ...cv.experience.slice(0, 2).map((e) => e.title)].filter(Boolean);
  const jt = titleTokens(job.title);
  const titleScore = targets.reduce((best, t) => Math.max(best, jaccard(jt, titleTokens(t))), 0);

  // Skill overlap: how many of the candidate's skills the advert mentions.
  const skills = cv.skills.map((s) => s.name.trim()).filter((s) => s.length > 1);
  const skillHits = skills.filter((s) => {
    const k = s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${k}([^a-z0-9]|$)`).test(haystack);
  });
  const skillScore = skills.length ? Math.min(1, skillHits.length / Math.min(8, Math.max(3, skills.length * 0.4))) : 0;

  // Recency.
  const ageDays = job.postedAt ? (Date.now() - Date.parse(job.postedAt)) / 86400_000 : 14;
  const recency = Number.isFinite(ageDays) ? Math.max(0, 1 - ageDays / 30) : 0.5;

  const hasSignals = targets.length > 0 || skills.length > 0;
  const score = hasSignals ? 55 * titleScore + 35 * skillScore + 10 * recency : 30 + 10 * recency;
  return { score: Math.round(Math.min(100, score)), titleScore, skillHits, excluded: null };
}
