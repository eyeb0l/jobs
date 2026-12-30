import "server-only";
import { z } from "zod";
import { ADVERT_CHECKS } from "../../extension/advert.js";
import { aiAvailable } from "./ai/client";
import { checkAdvertText, extractJobFromText, importFromAts, jobFromJsonLd } from "./import";
import { advertBoard, canonicalJobUrl } from "./job-url";
import { DESCRIPTION_LIMIT, findByUrl, findDuplicate, insertJob } from "./jobs";
import { prescore } from "./matching/heuristic";
import { getCv, getProfile } from "./profile";
import { inferRemote } from "./sources/http";
import type { NormalisedJob } from "./types";

const field = z.string().trim().max(300).optional().default("");

/** What the browser extension reads from the page you're looking at. All of it is untrusted page content. */
export const CaptureSchema = z.object({
  url: z
    .string()
    .max(4000)
    .refine((u) => {
      try {
        return /^https?:$/.test(new URL(u).protocol);
      } catch {
        return false;
      }
    }, "Only http(s) pages can be saved."),
  pageTitle: z.string().max(1000).optional().default(""),
  /** Raw contents of the page's application/ld+json scripts that mention JobPosting. */
  jsonLd: z.array(z.string().max(500_000)).max(20).optional().default([]),
  /** Selected text if there was a selection, otherwise the text of the advert's container. */
  text: z.string().max(200_000).optional().default(""),
  selection: z.boolean().optional().default(false),
  incomplete: z.boolean().optional(),
  advertChecks: z.number().int().optional(),
  /** Shown to you in the extension before saving (and possibly edited). Empty means "work it out". */
  fields: z.object({ title: field, company: field, location: field }).optional().default({ title: "", company: "", location: "" }),
});
export type Capture = z.infer<typeof CaptureSchema>;

const MIN_TEXT = 80;
const filled = (o: Partial<NormalisedJob>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "")) as Partial<NormalisedJob>;

/**
 * Builds a job from a captured page, preferring (in order): the page's structured JobPosting data,
 * the employer's ATS API, AI extraction from the advert text, and finally the advert text as-is
 * with the fields you confirmed in the extension. Fields you typed in the extension always win.
 */
export async function jobFromCapture(c: Capture): Promise<NormalisedJob> {
  const url = canonicalJobUrl(c.url);
  const { title, company, location } = c.fields;
  const text = c.text.trim();
  // A selection is an explicit "this is the advert", so the page's own data (which may describe
  // another listing) isn't used at all.
  const ld = c.selection ? null : jobFromJsonLd(c.jsonLd, url);
  let job: NormalisedJob | null = null;
  if (!c.selection) job = ld && ld.description.length > 200 ? ld : await importFromAts(new URL(url)).catch(() => null);
  if (!job && text.length >= MIN_TEXT && aiAvailable("job_extract")) {
    // The fields shown in the extension come from the page's own heading/top card, so they're given as context.
    const header = [title, [company, location].filter(Boolean).join(", ")].filter(Boolean).join("\n");
    const input = title && !text.startsWith(title) ? `${header}\n\n${text}` : text;
    const extracted = await extractJobFromText(input, url, c.selection ? text : undefined);
    job = ld ? { ...extracted, ...filled(ld), description: extracted.description } : extracted;
  }
  if (!job) {
    const description = text.length >= MIN_TEXT ? text : (ld?.description ?? "");
    if (description.length < MIN_TEXT) throw new Error("Not enough advert text on this page. Select the advert text and try again.");
    const jobTitle = title || ld?.title;
    if (!jobTitle) throw new Error("Couldn't tell the job title. Type it in and save again.");
    job = {
      ...(ld ?? {}),
      source: "manual",
      externalId: null,
      url,
      applyUrl: ld?.applyUrl ?? url,
      title: jobTitle,
      company: ld?.company ?? null,
      location: ld?.location ?? null,
      remote: ld?.remote ?? inferRemote(jobTitle, description),
      description,
    };
  }
  if (!c.selection) job = checkAdvertText(job, [text]);
  // An older popup can save an exact text match while missing instructions
  // in the form or its accessible help. Keep the job, but hold automatic
  // drafting and sending until the complete advert has been confirmed.
  const unchecked = !c.selection && advertBoard(url) && (c.advertChecks !== ADVERT_CHECKS || c.incomplete === undefined);
  if (c.incomplete) job.descriptionTruncated = true;
  if (unchecked && !job.descriptionTruncated) {
    job.descriptionTruncated = true;
    if (c.text.length < DESCRIPTION_LIMIT) job.descriptionUnverified = true;
  }
  return {
    ...job,
    source: "manual",
    externalId: null,
    url,
    applyUrl: job.applyUrl ?? url,
    title: title || job.title,
    company: company || job.company,
    location: location || job.location,
  };
}

/** Stores an imported job (saved for later), or returns the existing one, unchanged, if it's already here. */
export function saveImportedJob(j: NormalisedJob): { id: string; duplicate: boolean } {
  // Each recruiter call is its own conversation, whatever the agency and role are called.
  const introduction = j.source === "recruiter" && !j.url && !j.description.trim();
  const existing = introduction ? null : (j.url && findByUrl(j.url)?.id) || findDuplicate({ ...j, source: "manual" });
  if (existing) return { id: existing, duplicate: true };
  const p = prescore(j, getProfile(), getCv().cv);
  const id = insertJob(j, {
    triage: "saved",
    locationOk: true,
    filterReason: null,
    prescore: p.score,
    coverLetterRequested: null,
  });
  return { id, duplicate: false };
}
