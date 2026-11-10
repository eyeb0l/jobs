import type { Cv, Profile } from "../types";
import type { DocHeader, Statement, TailoredCv } from "./doc-types";

export function headerFrom(p: Profile): DocHeader {
  return {
    name: p.fullName,
    email: p.email,
    phone: p.phone,
    location: [p.town, p.region].filter(Boolean).join(", "),
    links: [p.linkedin, p.github, p.website].filter(Boolean),
  };
}

/** Whether the fact base has anything the general CV would show (additional facts don't count: they're left out). */
export function hasExportableFacts(cv: Cv): boolean {
  const filled = (s: string) => !!s.trim();
  return (
    filled(cv.headline) ||
    filled(cv.summary) ||
    filled(cv.interests) ||
    cv.experience.length > 0 ||
    cv.education.length > 0 ||
    cv.projects.some((p) => filled(p.name) || p.bullets.some((b) => filled(b.text))) ||
    [...cv.skills, ...cv.certifications, ...cv.languages].some((x) => filled(x.name))
  );
}

/** Why a CV can't be built from the profile yet, or null if it can. */
export function masterCvBlocker(cv: Cv, profile: Profile): string | null {
  if (!hasExportableFacts(cv)) return "Add your CV facts first: upload a CV or fill them in on the “CV and facts” tab.";
  if (!profile.fullName.trim()) return "Add your name on the “Personal details” tab first.";
  return null;
}

const source = (id: string, text: string): Statement => ({ id, text: text.trim(), sourceIds: [id], origin: "source", flags: [] });

/**
 * A general CV built word for word from the fact base and profile, with no AI involved.
 * Every statement is a fact quoted under its own id, so it is grounded by construction.
 * Additional facts are left out: they are notes for the writer (often answers to an advert's asks), not CV lines.
 */
export function masterCv(cv: Cv, profile: Profile): TailoredCv {
  return {
    kind: "cv",
    header: headerFrom(profile),
    headline: source("headline", cv.headline),
    summary: source("summary", cv.summary),
    experience: cv.experience.map((e) => ({
      experienceId: e.id,
      employer: e.employer,
      title: e.title,
      location: e.location,
      start: e.start,
      end: e.end,
      bullets: e.bullets.filter((b) => b.text.trim()).map((b) => source(b.id, b.text)),
    })),
    projects: cv.projects
      .filter((p) => p.name.trim() || p.bullets.some((b) => b.text.trim()))
      .map((p) => ({ projectId: p.id, name: p.name, url: p.url, bullets: p.bullets.filter((b) => b.text.trim()).map((b) => source(b.id, b.text)) })),
    skills: [...new Set(cv.skills.map((s) => s.name.trim()).filter(Boolean))],
    education: cv.education.map(({ qualification, institution, start, end, grade, details }) => ({ qualification, institution, start, end, grade, details })),
    certifications: cv.certifications.filter((c) => c.name.trim()).map(({ name, issuer, date }) => ({ name, issuer, date })),
    languages: cv.languages.filter((l) => l.name.trim()).map(({ name, level }) => ({ name, level })),
    interests: cv.interests,
    notes: [],
    verification: { deterministic: true, aiModel: null, aiError: null, checkedAt: new Date().toISOString() },
  };
}
