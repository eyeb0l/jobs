import { isAnywhere, knownPlace, placeCovers, ukSearchCities } from "../places";
import type { Config } from "../settings";
import { relocationMode, type Profile } from "../types";

/** Relocation places searched on top of the home search. */
export const MAX_RELOCATION_SEARCHES = 3;
const HOME_KEYWORDS = 5;
/** Searches per board per fetch, however many places there are, to stay well inside free API quotas. */
const MAX_QUERIES = 12;

export interface BoardSearch {
  location: string;
  keywords: string[];
  /** The profile's relocation place this covers ("Scotland" for a search around Edinburgh); null for the home search. */
  relocation: string | null;
}

export interface BoardPlan {
  searches: BoardSearch[];
  /** Relocation places left out: Adzuna and Reed only cover the UK here, and there's a limit per fetch. */
  outsideUK: string[];
  /** Places we can't tell are in the UK, so they aren't searched as if they were. */
  unrecognised: string[];
  overLimit: string[];
}

/** Where Adzuna and Reed look: around the home search location, then the relocation places in the profile. */
export function boardPlan(keywords: string[], search: Pick<Config["search"], "location" | "includeRelocationLocations">, profile: Profile): BoardPlan {
  const plan: BoardPlan = { searches: [{ location: search.location, keywords: keywords.slice(0, HOME_KEYWORDS), relocation: null }], outsideUK: [], unrecognised: [], overLimit: [] };
  if (!search.includeRelocationLocations || relocationMode(profile) === "no") return plan;

  const places = profile.relocationLocations.map((place) => ({ place, cities: ukSearchCities(place) }));
  for (const { place, cities } of places) {
    if (!cities.length && !isAnywhere(place)) plan[knownPlace(place) ? "outsideUK" : "unrecognised"].push(place);
  }
  const seen = new Set([search.location.split(",")[0]!.trim().toLowerCase()]);
  const chosen: { location: string; relocation: string }[] = [];
  // Every place gets its main city before any gets a second one.
  for (let round = 0; places.some((p) => p.cities.length > round); round++) {
    for (const { place, cities } of places) {
      const city = cities[round];
      if (!city || seen.has(city.toLowerCase())) continue;
      if (chosen.length < MAX_RELOCATION_SEARCHES) {
        seen.add(city.toLowerCase());
        chosen.push({ location: city, relocation: place });
      } else if (round === 0 && !chosen.some((c) => placeCovers(place, c.location))) plan.overLimit.push(place);
    }
  }
  const each = chosen.length ? Math.min(HOME_KEYWORDS, Math.floor((MAX_QUERIES - HOME_KEYWORDS) / chosen.length)) : 0;
  plan.searches.push(...chosen.map((c) => ({ ...c, keywords: keywords.slice(0, each) })));
  return plan;
}
