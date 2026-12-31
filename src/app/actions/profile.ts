"use server";

import { revalidatePath } from "next/cache";
import { aiAvailable } from "@/lib/ai/client";
import { requireAuth } from "@/lib/auth";
import { MAX_UPLOAD_BYTES, extractText, parseCvText } from "@/lib/cv/parse";
import { tx } from "@/lib/db";
import { parsePlaces } from "@/lib/places";
import { cvRevision, getCv, getProfile, registrationRevision, saveCv, saveCvUpload, saveParseReport, saveProfile } from "@/lib/profile";
import { parseSalary } from "@/lib/text";
import { CvSchema, ProfessionalRegistrationsSchema, cvIsEmpty, type Profile } from "@/lib/types";
import type { ActionResult } from "@/components/forms";

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function saveProfileAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const section = fd.get("section");
  if (Array.from(fd.values()).some(v => typeof v === "string" && v.trim().length > 4000)) {
    return { ok: false, message: "Keep each profile field to 4,000 characters or fewer.", at: Date.now() };
  }
  let patch: Partial<Profile>;
  if (section === "details") {
    const salaryMin = parseSalary(text(fd, "salaryMin"));
    if (salaryMin !== null && !Number.isFinite(salaryMin)) {
      return { ok: false, message: "Enter a yearly salary such as £35,000 or 35.5k, or leave it blank.", at: Date.now() };
    }
    patch = {
      fullName: text(fd, "fullName"),
      email: text(fd, "email"),
      phone: text(fd, "phone"),
      town: text(fd, "town"),
      postcode: text(fd, "postcode").toUpperCase(),
      region: text(fd, "region") || "Northern Ireland",
      linkedin: text(fd, "linkedin"),
      website: text(fd, "website"),
      github: text(fd, "github"),
      rightToWork: (text(fd, "rightToWork") || "unspecified") as Profile["rightToWork"],
      drivingLicence: (text(fd, "drivingLicence") || "unspecified") as Profile["drivingLicence"],
      noticePeriod: text(fd, "noticePeriod"),
      salaryMin,
    };
  } else if (section === "preferences") {
    const distance = text(fd, "maxCommuteMiles");
    if (distance && (!/^(?:\d+\.?\d*|\.\d+)$/.test(distance) || !Number.isFinite(Number(distance)))) {
      return { ok: false, message: "Enter a distance in miles, or leave the commute blank.", at: Date.now() };
    }
    const targetTitles = lines(fd.get("targetTitles"));
    if (targetTitles.length > 12) return { ok: false, message: "Enter up to 12 target roles.", at: Date.now() };
    const relocationLocations = parsePlaces(text(fd, "relocationLocations"));
    if (relocationLocations.length > 20 || relocationLocations.some(place => place.length > 80)) {
      return { ok: false, message: "Enter up to 20 places you’d move to, one per line, each 80 characters or fewer.", at: Date.now() };
    }
    patch = {
      targetTitles,
      seniority: text(fd, "seniority"),
      workModes: fd.getAll("workModes").map(String) as Profile["workModes"],
      locations: String(fd.get("locations") ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
      maxCommuteMiles: distance ? Number(distance) : null,
      relocation: text(fd, "relocation") as Profile["relocation"],
      relocationLocations,
      relocationSupport: text(fd, "relocationSupport") as Profile["relocationSupport"],
      relocationTimeline: text(fd, "relocationTimeline").slice(0, 200),
      contractTypes: fd.getAll("contractTypes").map(String) as Profile["contractTypes"],
      // Titles such as “Manager, Finance” contain commas.
      excludeTitles: text(fd, "excludeTitles").split("\n").map((s) => s.trim()).filter(Boolean),
      excludeKeywords: lines(fd.get("excludeKeywords")),
      goals: text(fd, "goals"),
      writingNotes: text(fd, "writingNotes"),
    };
  } else {
    return { ok: false, message: "Unknown profile section.", at: Date.now() };
  }
  try {
    tx(() => saveProfile({ ...getProfile(), ...patch }));
  } catch {
    return { ok: false, message: "Some values weren't valid. Check the form and try again.", at: Date.now() };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved.", at: Date.now() };
}

export async function saveProfessionalRegistrationsAction(fd: FormData) {
  await requireAuth();
  const parsed = ProfessionalRegistrationsSchema.safeParse(fd.getAll("registrationRow").map((row) => ({
    regulator: fd.get(`regulator-${row}`),
    title: fd.get(`title-${row}`),
    number: fd.get(`number-${row}`) ?? "",
    status: fd.get(`status-${row}`) ?? "",
  })));
  if (!parsed.success) {
    return { ok: false as const, message: "Enter a regulatory body and registration title for each entry.", at: Date.now() };
  }
  const registrations = parsed.data;
  let saved: boolean;
  try {
    saved = tx(() => {
      const profile = getProfile();
      if (fd.get("revision") !== registrationRevision(profile.professionalRegistrations)) return false;
      saveProfile({ ...profile, professionalRegistrations: registrations });
      return true;
    });
  } catch {
    return { ok: false as const, message: "Couldn't save registrations. Try again.", at: Date.now() };
  }
  if (!saved) {
    return { ok: false as const, message: "Registrations changed in another tab. Copy any unsaved details before reloading to see the latest list.", at: Date.now() };
  }
  revalidatePath("/profile");
  return { ok: true as const, message: "Registrations saved.", at: Date.now(), registrations, revision: registrationRevision(registrations) };
}

function outdatedCv() {
  return { ok: false, message: "Your stored CV changed in another tab. Copy any edits and reload before replacing it.", at: Date.now() };
}

export async function uploadCvAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const file = fd.get("file");
  const pasted = String(fd.get("pasted") ?? "").trim();
  let upload: Parameters<typeof saveCvUpload>[0];
  if (file instanceof File && file.size > 0) {
    if (pasted) return { ok: false, message: "Choose a file or paste the text. Clear one before continuing.", at: Date.now() };
    if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: "That file is over 10 MB.", at: Date.now() };
    const data = Buffer.from(await file.arrayBuffer());
    let raw: string;
    try {
      raw = await extractText({ name: file.name, type: file.type, data });
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Couldn't read that file.", at: Date.now() };
    }
    if (raw.length < 100)
      return { ok: false, message: "Couldn't find much text in that file — it may be a scanned image. Try pasting the text instead.", at: Date.now() };
    upload = { fileName: file.name.slice(0, 200), mime: file.type, data, text: raw };
  } else if (pasted.length >= 100) {
    if (pasted.length > 100_000) return { ok: false, message: "Paste up to 100,000 characters, or upload a file.", at: Date.now() };
    upload = { fileName: "pasted-cv.txt", mime: "text/plain", data: Buffer.from(pasted), text: pasted };
  } else {
    return { ok: false, message: pasted ? "Paste at least 100 characters of CV text." : "Choose a file or paste your CV text.", at: Date.now() };
  }

  const stored = tx(() => {
    if ((getCv().updatedAt ?? "") !== fd.get("storedAt")) return null;
    saveCvUpload(upload);
    return getCv();
  });
  if (!stored) return outdatedCv();
  revalidatePath("/profile");
  if (!aiAvailable("cv_parse")) {
    return {
      ok: true,
      message: "CV stored securely. Add an API key in Settings to turn it into structured facts automatically, or enter them below.",
      at: Date.now(),
    };
  }
  return parseStored(stored);
}

async function parseStored({ rawText, cv: before }: ReturnType<typeof getCv>): Promise<ActionResult> {
  if (!rawText) return { ok: false, message: "Upload your CV first.", at: Date.now() };
  try {
    const { cv, model, lowOverlap } = await parseCvText(rawText);
    const saved = tx(() => {
      const latest = getCv();
      if (latest.rawText !== rawText || cvRevision(latest.cv) !== cvRevision(before)) return false;
      saveCv(cv);
      saveParseReport({ model, parsedAt: new Date().toISOString(), lowOverlap });
      return true;
    });
    if (!saved) return { ok: false, message: "Your CV changed while it was being read. Your newer changes are safe. Reload before trying again.", at: Date.now() };
    revalidatePath("/profile");
    return {
      ok: true,
      message: `Read ${cv.experience.length} role${cv.experience.length === 1 ? "" : "s"}, ${cv.skills.length} skill${cv.skills.length === 1 ? "" : "s"} and ${cv.education.length} qualification${cv.education.length === 1 ? "" : "s"}. Check the facts before using them.${lowOverlap.length ? " Some wording differs from your file and needs review." : ""}`,
      at: Date.now(),
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Parsing failed.", at: Date.now() };
  }
}

export async function reparseCvAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  if (!aiAvailable("cv_parse")) return { ok: false, message: "Add an API key in Settings first.", at: Date.now() };
  const stored = getCv();
  if (stored.updatedAt !== fd.get("storedAt")) return outdatedCv();
  return parseStored(stored);
}

export async function saveCvAction(json: string, revision: string) {
  await requireAuth();
  try {
    const cv = CvSchema.parse(JSON.parse(json));
    const saved = tx(() => {
      if (cvRevision(getCv().cv) !== revision) return null;
      saveCv(cv);
      return getCv().cv;
    });
    if (!saved) return { ok: false as const, message: "CV facts changed elsewhere. Copy your edits before reloading the latest version." };
    revalidatePath("/profile");
    return { ok: true as const, cv: saved, revision: cvRevision(saved), message: cvIsEmpty(saved) ? "Saved (your fact base is still empty)." : "Fact base saved." };
  } catch {
    return { ok: false as const, message: "Couldn’t save your facts. Check the fields and try again." };
  }
}
