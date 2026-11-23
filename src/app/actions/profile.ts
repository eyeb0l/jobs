"use server";

import { revalidatePath } from "next/cache";
import { aiAvailable } from "@/lib/ai/client";
import { requireAuth } from "@/lib/auth";
import { MAX_UPLOAD_BYTES, extractText, parseCvText } from "@/lib/cv/parse";
import { tx } from "@/lib/db";
import { getCv, getProfile, registrationRevision, saveCv, saveCvUpload, saveParseReport, saveProfile } from "@/lib/profile";
import { CvSchema, ProfessionalRegistrationsSchema, cvIsEmpty, type Profile } from "@/lib/types";
import type { ActionResult } from "@/components/forms";

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim().slice(0, 4000);
const num = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "").replace(/[£,\s]/g, "");
  if (!v) return null;
  const n = Number(v.replace(/k$/i, "000"));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export async function saveProfileAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const section = fd.get("section");
  let patch: Partial<Profile>;
  if (section === "details") {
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
      salaryMin: num(fd, "salaryMin"),
    };
  } else if (section === "preferences") {
    patch = {
      targetTitles: lines(fd.get("targetTitles")).slice(0, 12),
      seniority: text(fd, "seniority"),
      workModes: fd.getAll("workModes").map(String) as Profile["workModes"],
      locations: String(fd.get("locations") ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
      maxCommuteMiles: num(fd, "maxCommuteMiles"),
      willingToRelocate: fd.get("willingToRelocate") === "on",
      contractTypes: fd.getAll("contractTypes").map(String) as Profile["contractTypes"],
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

export async function uploadCvAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAuth();
  const file = fd.get("file");
  const pasted = String(fd.get("pasted") ?? "").trim();
  let raw: string;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: "That file is over 10 MB.", at: Date.now() };
    const data = Buffer.from(await file.arrayBuffer());
    try {
      raw = await extractText({ name: file.name, type: file.type, data });
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Couldn't read that file.", at: Date.now() };
    }
    if (raw.length < 100)
      return { ok: false, message: "Couldn't find much text in that file — it may be a scanned image. Try pasting the text instead.", at: Date.now() };
    saveCvUpload({ fileName: file.name.slice(0, 200), mime: file.type, data, text: raw });
  } else if (pasted.length >= 100) {
    raw = pasted.slice(0, 100_000);
    saveCvUpload({ fileName: "pasted-cv.txt", mime: "text/plain", data: Buffer.from(raw), text: raw });
  } else {
    return { ok: false, message: "Choose a file or paste your CV text.", at: Date.now() };
  }

  revalidatePath("/profile");
  if (!aiAvailable("cv_parse")) {
    return {
      ok: true,
      message: "CV stored securely. Add an API key in Settings to turn it into structured facts automatically, or enter them below.",
      at: Date.now(),
    };
  }
  return parseStored();
}

async function parseStored(): Promise<ActionResult> {
  const { rawText } = getCv();
  if (!rawText) return { ok: false, message: "Upload your CV first.", at: Date.now() };
  try {
    const { cv, model, lowOverlap } = await parseCvText(rawText);
    saveCv(cv);
    saveParseReport({ model, parsedAt: new Date().toISOString(), lowOverlap });
    revalidatePath("/profile");
    return {
      ok: true,
      message: `Read ${cv.experience.length} roles, ${cv.skills.length} skills and ${cv.education.length} qualifications. Check them below — these are the only facts the AI will use.${lowOverlap.length ? ` ${lowOverlap.length} item(s) are worded differently from your file; please review them.` : ""}`,
      at: Date.now(),
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Parsing failed.", at: Date.now() };
  }
}

export async function reparseCvAction(_: ActionResult): Promise<ActionResult> {
  await requireAuth();
  if (!aiAvailable("cv_parse")) return { ok: false, message: "Add an API key in Settings first.", at: Date.now() };
  return parseStored();
}

export async function saveCvAction(json: string): Promise<{ ok: boolean; message: string }> {
  await requireAuth();
  const parsed = CvSchema.safeParse(JSON.parse(json));
  if (!parsed.success) return { ok: false, message: "Couldn't save — some fields were invalid." };
  saveCv(parsed.data);
  revalidatePath("/profile");
  return { ok: true, message: cvIsEmpty(parsed.data) ? "Saved (your fact base is still empty)." : "Fact base saved." };
}
