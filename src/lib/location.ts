import { isAnywhere, isNI, isROI, mightCover, placeCovers } from "./places";
import { relocationMode, type NormalisedJob, type Profile } from "./types";

export { isNI, isROI };

const UK_TERMS = [
  "united kingdom", "uk", "u.k.", "great britain", "gb", "britain", "england", "scotland", "wales", "northern ireland",
  "london", "manchester", "edinburgh", "glasgow", "birmingham", "bristol", "leeds", "cardiff", "liverpool", "newcastle",
  "sheffield", "nottingham", "cambridge", "oxford", "reading", "brighton", "belfast",
];
const BROAD_OK = ["worldwide", "anywhere", "global", "europe", "emea", "eu", "european", "international", "gmt", "ireland"];

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsAny(text: string, terms: string[]): boolean {
  const l = ` ${text.toLowerCase()} `;
  return terms.some((t) => new RegExp(`(^|[^a-z])${escapeRe(t)}([^a-z]|$)`).test(l));
}

/** Can someone living in the UK do this remote job? Unknown restrictions count as eligible. */
export function remoteEligibleFromUK(job: Pick<NormalisedJob, "remoteRegions" | "location">): { ok: boolean; reason?: string } {
  const text = remoteArea(job);
  const stripped = text.toLowerCase().replace(/\b(remote|only|fully|first|based|work from home|wfh)\b/g, "").replace(/[^a-z]+/g, "");
  if (!stripped) return { ok: true };
  if (mentionsAny(text, UK_TERMS) || mentionsAny(text, BROAD_OK)) return { ok: true };
  return { ok: false, reason: `Remote, but restricted to ${text}` };
}

function remoteArea(job: Pick<NormalisedJob, "remoteRegions" | "location">): string {
  const regions = (job.remoteRegions ?? []).filter(Boolean);
  return regions.length ? regions.join(", ") : (job.location ?? "");
}

type LocatedJob = Pick<NormalisedJob, "remote" | "remoteRegions" | "location" | "foundNear">;
type LocationPreferences = Pick<Profile, "workModes" | "locations" | "willingToRelocate"> & Partial<Pick<Profile, "relocation" | "relocationLocations">>;

export interface LocationVerdict {
  ok: boolean;
  reason: string | null;
  /**
   * How the place fits the user's relocation preferences: "target" is in one of the places they named,
   * "open" is somewhere they could move to without having named it, "none" is no move or no match.
   */
  relocation: "none" | "target" | "open";
}

export interface JobLocation extends LocationVerdict {
  /** "relocation" means outside the area they can already work in, whether or not they'd move there. */
  kind: "local" | "remote" | "relocation" | "unknown";
  /** The named relocation place it falls in, as they wrote it. */
  target: string | null;
}

/** Whether taking the job would mean moving. */
export const needsMove = (place: Pick<JobLocation, "kind" | "relocation">) => place.kind === "relocation" || place.relocation !== "none";

/** Where a job sits relative to where the user lives and would move to. */
export function classifyJobLocation(job: LocatedJob, profile: LocationPreferences, opts: { includeROI: boolean }): JobLocation {
  const modes = new Set(profile.workModes.length ? profile.workModes : ["remote", "hybrid", "onsite"]);
  const loc = job.location ?? "";
  const userPlaces = profile.locations.map((l) => l.toLowerCase().trim()).filter(Boolean);
  const moving = relocationMode(profile) !== "no";
  const targets = moving ? (profile.relocationLocations ?? []).filter((t) => t.trim()) : [];
  const targetFor = (place: string) => targets.find((t) => !isAnywhere(t) && placeCovers(t, place)) ?? null;
  const target = targetFor(loc) ?? (job.foundNear ? targetFor(job.foundNear) : null);
  const nearUser =
    isNI(loc) ||
    // A named relocation place (Dublin, say) means a move, even if nearer jobs over the border would be a commute.
    (opts.includeROI && isROI(loc) && !target) ||
    userPlaces.some((p) => p && loc.toLowerCase().includes(p));

  if (job.remote === "remote") {
    const remote = { kind: "remote", relocation: "none", target: null } as const;
    if (!modes.has("remote") && !nearUser) return { ...remote, ok: false, reason: "Remote role (you prefer office-based work)" };
    const elig = remoteEligibleFromUK(job);
    if (elig.ok) return { ...remote, ok: true, reason: null };
    // Restricted to somewhere they plan to live, so it's open to them once they've moved.
    const area = remoteArea(job);
    const moveTo = targetFor(area) ?? targets.find((t) => mightCover(area, t));
    if (moveTo) return { kind: "remote", ok: true, reason: null, relocation: "target", target: moveTo };
    return { ...remote, ok: false, reason: elig.reason ?? "Remote outside the UK" };
  }

  const refused =
    job.remote === "hybrid" && !modes.has("hybrid") && !modes.has("onsite") ? "Hybrid role (you want fully remote)"
    : job.remote === "onsite" && !modes.has("onsite") ? "On-site role (you prefer remote/hybrid)"
    : null;
  if (nearUser) return { kind: "local", ok: !refused, reason: refused, relocation: "none", target: null };
  if (!loc.trim()) return { kind: "unknown", ok: true, reason: null, relocation: "none", target: null }; // Unknown — let the user decide.

  const away = { kind: "relocation", target } as const;
  if (!moving) return { ...away, ok: false, reason: `Based in ${loc}`, relocation: "none" };
  const anywhere = !targets.length || targets.some(isAnywhere);
  const relocation = target ? "target" : anywhere || targets.some((t) => mightCover(loc, t)) ? "open" : "none";
  if (relocation === "none") return { ...away, ok: false, reason: `Based in ${loc}, which isn't one of your relocation places`, relocation };
  // Moving only makes sense for work done at least partly on site.
  const remoteOnly = !modes.has("hybrid") && !modes.has("onsite") ? "Would mean relocating (you want fully remote)" : null;
  return { ...away, ok: !(refused ?? remoteOnly), reason: refused ?? remoteOnly, relocation };
}

/**
 * Hard filter based only on the user's own stated preferences (where they can work and would move to).
 * Employer requirements never filter a job out — that happens in scoring, softly.
 */
export function assessLocation(job: LocatedJob, profile: LocationPreferences, opts: { includeROI: boolean }): LocationVerdict {
  const { ok, reason, relocation } = classifyJobLocation(job, profile, opts);
  return { ok, reason, relocation };
}

// ---------- Relocation support mentioned in an advert ----------

const SUPPORT = "(?:assistance|support|packages?|allowance|bonus|benefits?|budget|grant|stipend|reimbursement|help|contribution|payments?|expenses|costs?|scheme|funding)";
const SUPPORT_MENTION = new RegExp(
  [
    // "relocation package", "relocation and visa support"; not a "relocation support worker".
    String.raw`\brelocation(?:\s*(?:,|and|&|\/|or)\s*(?:[\w-]+\s+){0,2}?)?\s*${SUPPORT}\b(?!\s+(?:officer|worker|manager|specialist|co-?ordinator|consultant|advis[eo]r|administrator|caseworker|executive|lead|team)\b)`,
    // "help with relocating", "support to relocate"; not "support for the relocation of patients".
    String.raw`\b(?:assistance|assist|support|help|package|contribution)\s+(?:with|for|towards?|to|in)\s+(?:(?:your|any|the|a)\s+)?relocat(?:ion|e|ing)\b(?!\s+of\b)`,
    String.raw`\b(?:help|support|assist)\s+(?:you|candidates|applicants|(?:the\s+)?successful\s+(?:candidate|applicant)s?)\s+(?:(?:to|with|in)\s+)?(?:(?:your|a|the)\s+)?relocat(?:ion|e|ing)\b`,
    String.raw`\brelocation\s+(?:(?:is|are|will\s+be|can\s+be|may\s+be)\s+)?(?:available|offered|provided|covered|paid|funded|supported)\b`,
    String.raw`\b(?:paid|(?<!self[-\s])funded|assisted|subsidised)\s+relocation\b`,
    String.raw`\b(?:cover|pay(?:\s+for)?|reimburse|contribute\s+to(?:wards)?)\s+(?:(?:your|all|any|reasonable)\s+){0,2}(?:relocation|relocating|moving|removal)\b`,
  ].join("|"),
  "gi",
);
/** The job is handling other people's moves, so it says nothing about yours. */
const DUTY_BEFORE = /\b(?:manag|administ|co-?ordinat|process|overse|handl|arrang)\w*\s+(?:[\w-]+\s+){0,3}$/i;
const DUTY_AFTER = /^\s+(?:to|for)\s+(?:our\s+|the\s+)?(?:clients|customers|families|refugees|residents|tenants|service users|patients|households|assignees)\b/i;
/** Negatives that say nothing about the offer itself: "If you're not local, we offer…". */
const IDIOMS = /\b(?:not only|no matter|whether or not|not local(?:ly)?|no problem)\b|\b(?:if|where|when|unless)\b[^,:–—]*[,:–—]/gi;
const NEW_SUBJECT = /\b(?:we|there|you(?:'ll| will| can)?)\b/i;
const NOT = String.raw`(?:\b(?:not|cannot|unable|never)\b|n['’]t\b)`;
const REFUSED_BEFORE = [
  // "we do not offer visa sponsorship or relocation support"
  new RegExp(String.raw`${NOT}((?:\s+\w+){0,3}?\s+(?:offer|provid|cover|pay|support|help|assist|includ|fund|give|contribut|eligib|entitle|qualif|come)\w*[^]*)$`, "i"),
  // "without relocation support", "no visa sponsorship or relocation support"
  new RegExp(String.raw`(?:\b(?:no|without|nor|neither|excluding|zero)\b|${NOT})((?:\s+[\w/-]+){0,6}\s*)$`, "i"),
];
const REFUSED_AFTER = new RegExp(
  String.raw`^(?:(?!\b(?:available|offered|provided|included)\b)[^,]){0,60}?(?:(?:\b(?:is|are|will|can|could|may)\s+not|\b(?:is|are|wo|ca)n['’]t|\bcannot)\b|\bnot\s+(?:be\s+)?(?:available|offered|provided|covered|included|applicable)\b|\bunavailable\b)` +
    String.raw`|^\s*[:–-]\s*(?:no\b|none\b|n\/a|not\b)|^[^,]{0,60}\b(?:at\s+(?:your|their)\s+own|your\s+own|(?:responsibility\s+of|(?:met|borne|paid|covered)\s+by)\s+(?:the\s+)?(?:successful\s+)?(?:candidate|applicant|employee|you\b))`,
  "i",
);

/**
 * What an advert says about helping with a move, by fixed rules: "offered", "refused" or null when it
 * doesn't say. Any refusal wins, so a mixed advert is never shown as offering help.
 */
export function relocationSupportIn(description: string | null | undefined): "offered" | "refused" | null {
  if (!description || !/relocat|moving|removal/i.test(description)) return null;
  let offered = false;
  for (const clause of description.split(/[.!?;•\n]+|\s(?:but|however|although|though|whereas)\s/i)) {
    if (!/relocat|moving|removal/i.test(clause)) continue;
    const text = clause.replace(IDIOMS, " ");
    for (const m of text.matchAll(SUPPORT_MENTION)) {
      const before = text.slice(0, m.index);
      const after = text.slice(m.index + m[0].length);
      const gaps = REFUSED_BEFORE.map((re) => before.match(re)?.[1]);
      if (gaps.some((gap) => gap !== undefined && !NEW_SUBJECT.test(gap)) || REFUSED_AFTER.test(after)) return "refused";
      if (!DUTY_BEFORE.test(before) && !DUTY_AFTER.test(after)) offered = true;
    }
  }
  return offered ? "offered" : null;
}

/** True when the advert says help with relocating is on offer. */
export const detectsRelocationSupport = (description: string | null | undefined): boolean => relocationSupportIn(description) === "offered";

/** How a job that means moving fits what they've said about relocating, in a few plain sentences. */
export function relocationSummary(
  job: Pick<NormalisedJob, "location" | "foundNear" | "description"> & { descriptionTruncated?: boolean },
  place: JobLocation,
  profile: Pick<Profile, "willingToRelocate" | "relocation" | "relocationLocations" | "relocationSupport">,
): string[] {
  if (!needsMove(place)) return [];
  const moving = relocationMode(profile) !== "no";
  const { target } = place;
  const loc = (job.location ?? "").trim();
  const same = (a: string, b: string | null) => a.toLowerCase() === b?.toLowerCase();
  const where = place.kind === "remote" ? `This remote role is only open to people in certain places, and you’ve said you’d move to ${target}.`
    : target && same(loc, target) ? `${target} is one of your relocation places.`
    : target && placeCovers(target, loc) ? `${loc} is in ${target}, one of your relocation places.`
    : target ? `This came from a search around ${job.foundNear}${same(job.foundNear ?? "", target) ? "" : ` for ${target}`}, one of your relocation places.`
    : !moving ? "This is outside the area you can work in now, and you’ve said you’re staying local."
    : place.relocation === "none" ? `You’d need to move for this job, and ${loc} isn’t one of your relocation places.`
    : !profile.relocationLocations.length || profile.relocationLocations.some(isAnywhere) ? "You’d need to move for this job, and you’ve said you’d move anywhere."
    : `The advert only gives its location as “${loc}”, so check it’s somewhere you’d move to.`;

  const needed = moving && profile.relocationSupport === "required";
  const support = relocationSupportIn(job.description);
  const help = support === "offered" ? "The advert mentions help with relocating. Check what it covers."
    : support === "refused" ? `The advert says it doesn’t help with relocating${needed ? ", which you’ve said you’d need" : ""}.`
    : !moving || profile.relocationSupport === "not_needed" ? null
    : job.descriptionTruncated ? "Only part of the advert is saved here, so check the full version for help with relocating."
    : `The advert doesn’t mention help with relocating${needed ? ", which you’ve said you’d need" : ""}.`;
  return help ? [where, help] : [where];
}
