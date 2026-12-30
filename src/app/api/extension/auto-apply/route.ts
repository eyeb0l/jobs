import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { collectDocuments, prepareDocuments } from "@/lib/auto-apply/documents";
import { applicationAnswers, beginEditing, canAttach, confirmSubmission, continueApplication, formChecked, grantSubmit, nextTask, stopAttempt, stopReasons } from "@/lib/auto-apply/queue";
import { get } from "@/lib/db";
import { ADVERT_CHECKS, json, preflight, requireToken } from "@/lib/extension-api";
import { APPLY_SITES } from "@/lib/job-url";
import { getConfig } from "@/lib/settings";

export const OPTIONS = preflight;

const id = z.string().min(1).max(60);
const field = z.enum(["absent", "optional", "required"]);
const operations = z.discriminatedUnion("op", [
  z.object({ op: z.literal("next"), sites: z.array(z.enum(APPLY_SITES)).min(1).max(2).optional(), requestedSite: z.enum(APPLY_SITES).optional() }),
  z.object({ op: z.literal("continue"), id, ready: z.boolean() }),
  z.object({ op: z.literal("questions"), id, ready: z.boolean(), keys: z.array(z.enum(["ukWork", "sponsorship", "fullLicence"])).min(1).max(2) }),
  z.object({ op: z.literal("inspect"), id, field, replaceCv: z.boolean() }),
  z.object({ op: z.literal("begin"), id, field }),
  z.object({ op: z.literal("replace"), id }),
  z.object({ op: z.literal("letter"), id }),
  z.object({ op: z.literal("stage"), id }),
  z.object({ op: z.literal("delete"), id }),
  z.object({ op: z.literal("collect"), id, field, cv: z.enum(["pdf", "docx"]), letter: z.enum(["pdf", "docx", "text"]).nullable() }),
  z.object({ op: z.literal("submit"), id }),
  z.object({ op: z.literal("confirmed"), id }),
  z.object({ op: z.literal("stop"), id, reason: z.enum(Object.keys(stopReasons) as (keyof typeof stopReasons)[]) }),
]).and(z.object({ advertChecks: z.number().optional() }));

/** No job IDs, document IDs, destination URLs or arbitrary messages supplied by the browser. */
export async function POST(req: Request) {
  const token = requireToken(req);
  if (token instanceof Response) return token;
  if (Number(req.headers.get("content-length")) > 2048) return json(req, { ok: false }, 413);
  const raw = await req.text();
  if (raw.length > 2048) return json(req, { ok: false }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json(req, { ok: false, error: "Expected JSON." }, 400); }
  const parsed = operations.safeParse(body);
  if (!parsed.success) return json(req, { ok: false, error: "Invalid operation." }, 400);
  const input = parsed.data;
  const browser = token.id;
  const rule = getConfig().autoApply;
  // A receipt can arrive just after Stop. It cannot retrieve data or grant another submission.
  if (input.op !== "confirmed" && input.op !== "stop" && (!token.autofill || browser !== rule.browserId || rule.mode === "off")) {
    return json(req, { ok: false, error: "Choose this browser in Jobs → Settings → Auto-apply first." }, 403);
  }
  const reply = (data: Record<string, unknown>) => json(req, { ok: true, ...data });
  // Older workers miss instructions on follow-on forms and in field guidance.
  if (input.advertChecks !== ADVERT_CHECKS && input.op !== "stop" && input.op !== "confirmed") {
    const message = "Update the Jobs extension in Settings → Browser extension and reload it in Chrome to resume checks.";
    return input.op === "next" ? reply({ message }) : json(req, { ok: false, error: message }, 409);
  }
  switch (input.op) {
    case "next": {
      const result = nextTask(browser, input.sites, input.requestedSite);
      return reply(result ?? { message: "Paused." });
    }
    case "continue":
      return reply(continueApplication(browser, input.id, input.ready));
    case "questions":
      return reply({ answers: applicationAnswers(browser, input.id, input.ready, input.keys) });
    case "inspect": {
      const state = formChecked(browser, input.id, input.field, input.replaceCv);
      if (state === "writing") after(async () => {
        await prepareDocuments(browser, input.id);
        revalidatePath("/", "layout");
      });
      return reply({ state });
    }
    case "begin": {
      if (get("SELECT 1 FROM auto_apply_attempts WHERE id = ? AND browser_id = ? AND state = 'writing'", input.id, browser))
        return reply({ waiting: true });
      return reply({ contact: beginEditing(browser, input.id, input.field) });
    }
    case "replace":
    case "stage":
    case "delete":
    case "letter":
      return reply({ allowed: canAttach(browser, input.id, input.op) });
    case "collect":
      return reply({ files: await collectDocuments(browser, input.id, input) });
    case "submit":
      return reply({ granted: grantSubmit(browser, input.id) });
    case "confirmed": {
      const recorded = confirmSubmission(input.id, browser);
      if (recorded) revalidatePath("/", "layout");
      return reply({ recorded });
    }
    case "stop":
      return reply({ recorded: stopAttempt(browser, input.id, input.reason) });
  }
}
