import "server-only";
import { newId, openJSON, sealJSON, seal, openBuffer, sha256 } from "./crypto";
import { get, now, run } from "./db";
import { CvSchema, ProfileSchema, emptyCv, emptyProfile, relocationMode, type Cv, type ProfessionalRegistration, type Profile } from "./types";

export function cvRevision(cv: Cv) {
  return sha256(JSON.stringify(cv));
}

export function registrationRevision(registrations: ProfessionalRegistration[]): string {
  return sha256(JSON.stringify(registrations));
}

export function getProfile(): Profile {
  const row = get<{ data: string }>("SELECT data FROM profile WHERE id = 1");
  const raw = openJSON<unknown>(row?.data, "profile");
  const parsed = ProfileSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : emptyProfile();
}

export function saveProfile(profile: Profile) {
  const parsed = ProfileSchema.parse(profile);
  const valid = { ...parsed, willingToRelocate: relocationMode(parsed) !== "no" };
  run(
    `INSERT INTO profile (id, data, updated_at) VALUES (1, ?, ?)
     ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    sealJSON(valid, "profile"),
    now(),
  );
}

interface CvRow {
  structured: string | null;
  raw_text: string | null;
  file_name: string | null;
  file_mime: string | null;
  parse_report: string | null;
  updated_at: string;
}

export interface CvRecord {
  cv: Cv;
  rawText: string | null;
  fileName: string | null;
  fileMime: string | null;
  parseReport: ParseReport | null;
  updatedAt: string | null;
}

export interface ParseReport {
  model: string | null;
  parsedAt: string;
  /** Items whose wording could not be located in the uploaded text — review these. */
  lowOverlap: { path: string; text: string }[];
}

export function getCv(): CvRecord {
  const row = get<CvRow>("SELECT structured, raw_text, file_name, file_mime, parse_report, updated_at FROM cv WHERE id = 1");
  const parsed = CvSchema.safeParse(openJSON<unknown>(row?.structured, "cv.structured") ?? {});
  return {
    cv: parsed.success ? parsed.data : emptyCv(),
    rawText: row?.raw_text ? openJSON<string>(row.raw_text, "cv.raw_text") : null,
    fileName: row?.file_name ?? null,
    fileMime: row?.file_mime ?? null,
    parseReport: openJSON<ParseReport>(row?.parse_report, "cv.parse_report"),
    updatedAt: row?.updated_at ?? null,
  };
}

function ensureRow() {
  run("INSERT OR IGNORE INTO cv (id, updated_at) VALUES (1, ?)", now());
}

/** Assign ids to any items missing them, and drop empty bullets. */
export function normaliseCv(input: unknown): Cv {
  const cv = CvSchema.parse(input);
  const id = (v: string | undefined) => (v && v.trim() ? v : newId());
  const bullets = (b: { id: string; text: string }[]) =>
    b.filter((x) => x.text.trim()).map((x) => ({ id: id(x.id), text: x.text.trim() }));
  return {
    ...cv,
    experience: cv.experience.map((e) => ({ ...e, id: id(e.id), bullets: bullets(e.bullets) })),
    education: cv.education.map((e) => ({ ...e, id: id(e.id) })),
    skills: cv.skills.filter((s) => s.name.trim()).map((s) => ({ ...s, id: id(s.id), name: s.name.trim() })),
    certifications: cv.certifications.filter((c) => c.name.trim()).map((c) => ({ ...c, id: id(c.id) })),
    projects: cv.projects.map((p) => ({ ...p, id: id(p.id), bullets: bullets(p.bullets) })),
    facts: bullets(cv.facts),
    languages: cv.languages.filter((l) => l.name.trim()).map((l) => ({ ...l, id: id(l.id) })),
  };
}

export function saveCv(cv: Cv) {
  ensureRow();
  run("UPDATE cv SET structured = ?, updated_at = ? WHERE id = 1", sealJSON(normaliseCv(cv), "cv.structured"), now());
}

export function saveCvUpload(args: { fileName: string; mime: string; data: Buffer; text: string }) {
  ensureRow();
  run(
    "UPDATE cv SET raw_text = ?, file_name = ?, file_mime = ?, file_data = ?, updated_at = ? WHERE id = 1",
    sealJSON(args.text, "cv.raw_text"),
    args.fileName,
    args.mime,
    seal(args.data, "cv.file"),
    now(),
  );
}

export function saveParseReport(report: ParseReport) {
  ensureRow();
  run("UPDATE cv SET parse_report = ? WHERE id = 1", sealJSON(report, "cv.parse_report"));
}

export function getCvFile(): { name: string; mime: string; data: Buffer } | null {
  const row = get<{ file_name: string | null; file_mime: string | null; file_data: string | null }>(
    "SELECT file_name, file_mime, file_data FROM cv WHERE id = 1",
  );
  if (!row?.file_data || !row.file_name) return null;
  return { name: row.file_name, mime: row.file_mime ?? "application/octet-stream", data: openBuffer(row.file_data, "cv.file") };
}
