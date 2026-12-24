import { isAnywhere, isNI, isROI, knownPlace, mightCover, placeCovers } from "./places";
import { relocationMode, type NormalisedJob, type Profile, type RemoteType } from "./types";

export { isNI, isROI };

/** Wide enough to include someone in the UK. The EU isn't, unless it's only about working hours. */
const BROAD = /(?<![a-z])(?:worldwide|global|europe|emea|european(?! (?:union|economic area))|international|gmt|(?:eu|european union)(?=[\s-]*(?:time|hours)))(?![a-z])/i;
/** "Anywhere" on its own or "in the world", not "anywhere in the EU" or "Anywhere, USA". */
const ANYWHERE = /(?<![a-z])anywhere(?![a-z])(?!\s+(?:in|within|across|from|inside|throughout|around)\s+(?!(?:the\s+)?(?:world|globe)(?![a-z])))/i;
const isBroad = (area: string) => BROAD.test(area) || (ANYWHERE.test(area) && !knownPlace(area));
const EU = /(?<![a-z])(?:eu|eea|european (?:union|economic area))(?![a-z])/i;

type RemoteArea = Pick<NormalisedJob, "remoteRegions" | "location">;

/** The places a remote role is limited to, each on its own. Empty when the advert only says it's remote. */
function remoteAreas(job: RemoteArea): string[] {
  const regions = (job.remoteRegions ?? []).filter(Boolean);
  return (regions.length ? regions : [job.location ?? ""]).filter((area) =>
    area.toLowerCase().replace(/\b(remote|only|fully|first|based|work from home|wfh)\b/g, "").replace(/[^a-z]+/g, ""));
}

/**
 * Can someone living in the UK do this remote job? Unknown restrictions count as eligible.
 * One limited to the Republic of Ireland is only for people who also look for work there.
 */
export function remoteEligibleFromUK(job: RemoteArea, opts: { includeROI?: boolean } = {}): { ok: boolean; reason?: string } {
  const areas = remoteAreas(job);
  if (!areas.length || areas.some((area) => isBroad(area) || placeCovers("UK", area) || (opts.includeROI && isROI(area)))) return { ok: true };
  return { ok: false, reason: `Remote, but restricted to ${areas.join(", ")}` };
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

/**
 * Whether a job means a move they've said they'd make: somewhere they named, or anywhere if they named nowhere,
 * and a way of working they ticked. Stricter than keeping the job in the list, because letters and forms say it for
 * them: a vague "United Kingdom" isn't enough when they only want Edinburgh, nor a hybrid job when they only ticked on-site.
 */
export function wouldMoveFor(place: LocationVerdict, remote: RemoteType, profile: Pick<Profile, "relocationLocations" | "workModes">): boolean {
  const { relocationLocations: places, workModes } = profile;
  const accepted = remote === "unknown" || !workModes.length || workModes.includes(remote);
  return place.ok && accepted && (place.relocation === "target" || (place.relocation === "open" && (!places.length || places.some(isAnywhere))));
}

/** Where a job sits relative to where the user lives and would move to. */
export function classifyJobLocation(job: LocatedJob, profile: LocationPreferences, opts: { includeROI: boolean }): JobLocation {
  const modes = new Set(profile.workModes.length ? profile.workModes : ["remote", "hybrid", "onsite"]);
  const loc = job.location ?? "";
  const home = profile.locations.filter((l) => !isAnywhere(l));
  const moving = relocationMode(profile) !== "no";
  const targets = moving ? (profile.relocationLocations ?? []).filter((t) => t.trim()) : [];
  const anywhere = moving && (!targets.length || targets.some(isAnywhere));
  const targetFor = (place: string) => targets.find((t) => !isAnywhere(t) && placeCovers(t, place)) ?? null;
  // Where the search found it only counts for a town we don't know, never against what the advert says.
  const target = targetFor(loc) ?? (job.foundNear && !knownPlace(loc) ? targetFor(job.foundNear) : null);
  const nearUser =
    isNI(loc) ||
    // A named relocation place (Dublin, say) means a move, even if nearer jobs over the border would be a commute.
    (opts.includeROI && isROI(loc) && !target) ||
    home.some((place) => placeCovers(place, loc));

  if (job.remote === "remote") {
    const remote = { kind: "remote", relocation: "none", target: null } as const;
    if (!modes.has("remote") && !nearUser) return { ...remote, ok: false, reason: "Remote role (you prefer office-based work)" };
    const elig = remoteEligibleFromUK(job, { includeROI: opts.includeROI || home.some(isROI) });
    if (elig.ok) return { ...remote, ok: true, reason: null };
    // Restricted to somewhere they plan to live, so it's open to them once they've moved.
    const areas = remoteAreas(job);
    const listed = areas.flatMap((area) => area.split(/[,/;|&+()]|\s[–-]\s|\s(?:and|or)\s/)).filter(knownPlace);
    const moveTo = areas.map(targetFor).find(Boolean) ?? targets.find((t) => listed.some((area) => mightCover(area, t)));
    if (moveTo) return { kind: "remote", ok: true, reason: null, relocation: "target", target: moveTo };
    // Moving anywhere includes Ireland, which British and Irish citizens can move to freely. Other countries need naming.
    if (anywhere && areas.some((area) => isROI(area) || EU.test(area))) return { ...remote, ok: true, reason: null, relocation: "open" };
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
const IDIOMS = /\b(?:not only|no matter|whether or not|not local(?:ly)?|no problem|(?:do\s+not|don['’]t)\s+(?:worry|hesitate))\b|\b(?:if|where|when|unless)\b[^,:–—]*[,:–—]/gi;

const MOVE = String.raw`(?:relocat(?:ion|ing)|(?:moving|removals?)\s+(?:costs?|expenses?))`;
const GIVEN = String.raw`(?:offered|provided|available|covered|funded|paid|reimbursed|included|supported|subsidised|applicable|on\s+offer)`;
const NOT = String.raw`(?:\b(?:not|cannot|unable|never)\b|n['’]t\b)`;
const CANDIDATE = String.raw`(?:the\s+)?(?:successful\s+|appointed\s+)?(?:candidates?|applicants?|employees?|you(?:rself)?)\b`;
const PERSON = String.raw`(?:you|(?:the\s+)?(?:successful\s+)?(?:candidates?|applicants?|employees?|staff))`;
/** "assistance to relocate", "help with relocating", "support for candidates to relocate" */
const HELP_TO_MOVE = String.raw`${SUPPORT}\s+(?:(?:with|for|towards?|in)\s+)?(?:(?:your|any|the|${PERSON})\s+)?(?:to\s+)?relocat(?:e|ion|ing)`;
const words = (max: number) => String.raw`(?:[\w/'’-]+,?\s+){0,${max}}?`;
/**
 * Adverts that won't pay for a move, whether or not they also mention help. What has to come between the words
 * in a pattern is its "gap", which mustn't start a new statement. Having to live nearby already isn't one of these:
 * "relocation is not possible" or "not required" says nothing about who pays.
 */
const REFUSALS: { re: RegExp; gap?: RegExp }[] = [
  // "we do not offer visa sponsorship or relocation support", "unable to fund relocation"
  {
    re: new RegExp(String.raw`${NOT}\s+(?<gap>${words(5)}(?:offer|provid|cover|pay|support|help|assist|includ|fund|reimburs|subsidis|sponsor|guarantee|facilitat|giv|contribut|eligib|entitl|qualif|com[ei])\w*\s+${words(8)})${MOVE}(?!(?:\s+${SUPPORT})?\s+(?:of|is|are|was|were|will|has|may|can|must)\b)`, "gi"),
    gap: /\b(?:need|have)\s+to\b|\b(?:we|there|you(?:['’]ll|\s+will|\s+can))\b/i,
  },
  // "cannot provide financial assistance to relocate", "unable to help you relocate", "won't pay for candidates to relocate".
  // Something has to be about help: "we don't offer remote work, so you must relocate" isn't.
  {
    re: new RegExp(String.raw`${NOT}\s+(?<gap>${words(5)}(?:(?:help|assist|support|enabl|pay|fund|sponsor)\w*\s+${words(6)}|(?:offer|provid|giv|includ|guarantee|contribut|eligib|entitl|qualif|com[ei])\w*\s+${words(6)}${SUPPORT}\s+${words(6)}))relocate\b`, "gi"),
    gap: /^(?:need|have)\s+to\b|\b(?:we|there|so|because|therefore|must|should|will|expect\w*|you(?:['’]ll|\s+(?:can|need|have)))\b|(?:,|\band)\s+(?:you|candidates?|applicants?|employees?)\b/i,
  },
  // "no visa sponsorship or relocation support", "no relocation available", "without help with relocating"
  {
    re: new RegExp(String.raw`\b(?:no|without|nor|neither|excluding|zero)\s+(?<gap>(?:[\w/-]+\s+){0,6}?)(?:${MOVE}(?:\s*(?:,|and|or|&|\/)\s*[\w-]+)?\s+(?:(?:is|are|will\s+be|currently)\s+)*(?:${SUPPORT}|${GIVEN})|${HELP_TO_MOVE})\b`, "gi"),
    gap: /\b(?:we|there|you|required|needed|necessary|essential)\b/i,
  },
  // "relocation is not provided", "relocation will not be funded"; not "costs are not paid by the candidate"
  {
    re: new RegExp(String.raw`\b(?:${MOVE}|${HELP_TO_MOVE})\b(?<gap>[^,]{0,60}?)(?:${NOT}\s+(?:(?!(?:required|needed|necessary|essential|mandatory|only|just|and)\b)[\w-]+\s+){0,4}?(?:${GIVEN}\b(?!\s+by\s+${CANDIDATE})|we\s+(?:can\s+|currently\s+)?(?:offer|provide)\b)|\b(?:unavailable|unfunded|self[-\s]funded)\b)`, "gi"),
    gap: new RegExp(String.raw`\b(?:${GIVEN}|because|since|so|(?<!well\s)as(?!\s+well))\b`, "i"),
  },
  // "relocation assistance: none"
  { re: new RegExp(String.raw`\b(?:${MOVE}\s+${SUPPORT}|${HELP_TO_MOVE})\s*[:–-]\s*(?:no|none|n\/a|not)\b(?!\s+(?:required|needed|necessary|essential|problem)\b)`, "gi") },
  // "relocation expenses must be paid by you", "relocate at your own expense"
  {
    re: new RegExp(String.raw`(?:\b${MOVE}|\brelocate)\b(?<gap>[^,]{0,60}?)\b(?:at\s+(?:your|their)\s+own\s+(?:cost|expense)|(?:responsibility\s+of|(?:met|borne|paid|covered|funded|arranged)\s+by)\s+${CANDIDATE}|your\s+(?:own\s+)?responsibility\b)`, "gi"),
    gap: new RegExp(NOT, "i"),
  },
  // "you will need to cover all moving costs", "candidates must fund their own relocation"
  { re: /\b(?:you|candidates?|applicants?|employees?)(?:['’]ll|\s+(?:will|must|should|would|shall|are|is|need|have))(?:\s+(?:be|to|need|have|expected|required|also|therefore))*\s+(?:pay|cover|meet|fund|bear|responsible)\s+(?:for\s+)?(?:(?:any|all|the|associated|your|their)\s+){0,3}(?:own\s+(?:relocation|moving|removals?)|(?:relocation|moving|removals?)\s+(?:costs?|expenses?))\b/gi },
  { re: /\b(?:self[-\s]funded|unfunded)\s+relocation\b/gi },
];
const refusesSupport = (text: string) =>
  REFUSALS.some(({ re, gap }) => [...text.matchAll(re)].some((m) => !gap?.test(m.groups?.gap ?? "")));

/**
 * What an advert says about helping with a move, by fixed rules: "offered", "refused" or null when it
 * doesn't say. Any refusal wins, so a mixed advert is never shown as offering help.
 */
export function relocationSupportIn(description: string | null | undefined): "offered" | "refused" | null {
  if (!description) return null;
  const clauses = description.split(/[.!?;•\n]+|\s(?:but|however|although|though|whereas)\s/i)
    .filter((clause) => /relocat|moving|removal/i.test(clause)).map((clause) => clause.replace(IDIOMS, " "));
  if (clauses.some(refusesSupport)) return "refused";
  const offered = clauses.some((text) => [...text.matchAll(SUPPORT_MENTION)].some((m) =>
    !DUTY_BEFORE.test(text.slice(0, m.index)) && !DUTY_AFTER.test(text.slice(m.index + m[0].length))));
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
  const where = place.kind === "remote" ? `This remote role is only open to people in certain places, and you’ve said you’d move ${target ? `to ${target}` : "anywhere"}.`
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
