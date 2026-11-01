import type { NormalisedJob, Profile } from "./types";

// Towns and cities in Northern Ireland (plus common variants).
export const NI_PLACES = [
  "northern ireland", "belfast", "lisburn", "newry", "derry", "londonderry", "derry~londonderry", "bangor", "craigavon",
  "portadown", "lurgan", "ballymena", "newtownabbey", "antrim", "coleraine", "omagh", "enniskillen", "armagh", "dungannon",
  "carrickfergus", "holywood", "newtownards", "larne", "banbridge", "cookstown", "magherafelt", "strabane", "limavady",
  "ballymoney", "downpatrick", "comber", "dundonald", "carryduff", "ballyclare", "portrush", "portstewart", "kilkeel",
  "warrenpoint", "dromore", "hillsborough", "moira", "randalstown", "maghera", "ballynahinch", "county antrim",
  "county down", "county armagh", "county tyrone", "county fermanagh", "county londonderry", "co. antrim", "co. down",
  "co antrim", "co down", "titanic quarter", "sydenham",
];

const ROI_PLACES = [
  "republic of ireland", "dublin", "cork", "galway", "limerick", "waterford", "dundalk", "drogheda", "letterkenny",
  "sligo", "athlone", "kilkenny", "wexford", "navan", "monaghan", "cavan", "donegal", "kildare", "wicklow", "meath",
];

const UK_TERMS = [
  "united kingdom", "uk", "u.k.", "great britain", "gb", "britain", "england", "scotland", "wales", "northern ireland",
  "london", "manchester", "edinburgh", "glasgow", "birmingham", "bristol", "leeds", "cardiff", "liverpool", "newcastle",
  "sheffield", "nottingham", "cambridge", "oxford", "reading", "brighton", "belfast",
];
const BROAD_OK = ["worldwide", "anywhere", "global", "europe", "emea", "eu", "european", "international", "gmt", "ireland"];

const NI_POSTCODE = /\bBT\d{1,2}\b/i;

export function isNI(location: string | null | undefined): boolean {
  if (!location) return false;
  const l = location.toLowerCase();
  return NI_POSTCODE.test(location) || NI_PLACES.some((p) => new RegExp(`(^|[^a-z])${escapeRe(p)}([^a-z]|$)`).test(l));
}

export function isROI(location: string | null | undefined): boolean {
  if (!location) return false;
  const l = location.toLowerCase();
  if (isNI(location)) return false;
  return ROI_PLACES.some((p) => new RegExp(`(^|[^a-z])${escapeRe(p)}([^a-z]|$)`).test(l)) || /\bireland\b/.test(l);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsAny(text: string, terms: string[]): boolean {
  const l = ` ${text.toLowerCase()} `;
  return terms.some((t) => new RegExp(`(^|[^a-z])${escapeRe(t)}([^a-z]|$)`).test(l));
}

/** Can someone living in the UK do this remote job? Unknown restrictions count as eligible. */
export function remoteEligibleFromUK(job: Pick<NormalisedJob, "remoteRegions" | "location">): { ok: boolean; reason?: string } {
  const regions = (job.remoteRegions ?? []).filter(Boolean);
  const text = regions.length ? regions.join(", ") : (job.location ?? "");
  const stripped = text.toLowerCase().replace(/\b(remote|only|fully|first|based|work from home|wfh)\b/g, "").replace(/[^a-z]+/g, "");
  if (!stripped) return { ok: true };
  if (mentionsAny(text, UK_TERMS) || mentionsAny(text, BROAD_OK)) return { ok: true };
  return { ok: false, reason: `Remote, but restricted to ${text}` };
}

export interface LocationVerdict {
  ok: boolean;
  reason: string | null;
}

/**
 * Hard filter based only on the user's own stated preferences (where they can work).
 * Employer requirements never filter a job out — that happens in scoring, softly.
 */
export function assessLocation(
  job: Pick<NormalisedJob, "remote" | "remoteRegions" | "location">,
  profile: Pick<Profile, "workModes" | "locations" | "willingToRelocate">,
  opts: { includeROI: boolean },
): LocationVerdict {
  const modes = new Set(profile.workModes.length ? profile.workModes : ["remote", "hybrid", "onsite"]);
  const loc = job.location ?? "";
  const userPlaces = profile.locations.map((l) => l.toLowerCase().trim()).filter(Boolean);
  const nearUser =
    isNI(loc) ||
    (opts.includeROI && isROI(loc)) ||
    userPlaces.some((p) => p && loc.toLowerCase().includes(p));

  if (job.remote === "remote") {
    if (!modes.has("remote") && !nearUser) return { ok: false, reason: "Remote role (you prefer office-based work)" };
    const elig = remoteEligibleFromUK(job);
    return elig.ok ? { ok: true, reason: null } : { ok: false, reason: elig.reason ?? "Remote outside the UK" };
  }
  if (nearUser) {
    if (job.remote === "hybrid" && !modes.has("hybrid") && !modes.has("onsite")) return { ok: false, reason: "Hybrid role (you want fully remote)" };
    if (job.remote === "onsite" && !modes.has("onsite")) return { ok: false, reason: "On-site role (you prefer remote/hybrid)" };
    return { ok: true, reason: null };
  }
  if (!loc.trim()) return { ok: true, reason: null }; // Unknown — let the user decide.
  if (profile.willingToRelocate) return { ok: true, reason: null };
  return { ok: false, reason: `Based in ${loc}` };
}
