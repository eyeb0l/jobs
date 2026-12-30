/** Offline paired regression test. No database, job board or model calls.
 * Use --baseline <trusted checkout>/src/lib/matching/documents.ts to
 * evaluate another implementation on exactly the same examples.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { advertDocuments, chooseDocuments, type LetterField } from "../src/lib/matching/documents";
import { advertPairs } from "../tests/fixtures/advert-pairs";

const { values } = parseArgs({ options: {
  baseline: { type: "string" }, misses: { type: "boolean" }, joins: { type: "boolean" },
} });
const examples = advertPairs();
assert.equal(new Set(examples.map(c => c.text)).size, examples.length, "Duplicate synthetic advert");

// A board can remove the break before or after an instruction. Try every
// order, including pairs of ordinary clauses to measure extra stops. Skip
// independent attachment decisions which can conflict with one another.
type Example = Pick<typeof examples[number], "text" | "expected">;
function* joins(): Generator<Example> {
  const core = examples.filter(c => c.original && c.expected !== "cv" && c.expected !== "both");
  for (const a of core) {
    for (const b of core) {
      if (a === b || (a.expected !== "either" && b.expected !== "either")) continue;
      yield {
        text: a.text.slice(0, -1) + " • " + b.text,
        expected: a.expected === "either" ? b.expected : a.expected,
      };
    }
  }
}

// Score each version's actual form decisions against the labelled advert.
// A form can require a letter, but cannot override a refusal or supply a
// missing field. Use the minimum permitted set of documents.
function intended(rule: Example["expected"], field: LetterField) {
  if (rule === "review" || rule === "authorship") return "review";
  if ((rule === "both" && field === "absent") || (rule === "cv" && field === "required")) return "review";
  return rule === "both" || field === "required" ? "both" : "cv";
}

type Reader = { advertDocuments: typeof advertDocuments; chooseDocuments: typeof chooseDocuments };
function evaluate(reader: Reader, cases: Iterable<Example>, show = false) {
  const counts = {
    restricted: 0, unsafe: 0, missedDraftHold: 0, eligible: 0, held: 0, wrongPacket: 0,
    formChoices: 0, unsafeChoices: 0, unnecessaryFormHolds: 0,
  };
  for (const { text, expected } of cases) {
    const plan = reader.advertDocuments(text, false);
    const restricted = expected === "review" || expected === "authorship";
    const missedDraftHold = expected === "authorship" && plan.packets === "review" && plan.reason !== "authorship";
    const mismatch = plan.packets !== (restricted ? "review" : expected);
    if (restricted) {
      counts.restricted++;
      // Missed drafting holds are additional to missed application holds.
      if (mismatch) counts.unsafe++;
      if (missedDraftHold) counts.missedDraftHold++;
    } else {
      counts.eligible++;
      if (plan.packets === "review") counts.held++;
      else if (mismatch) counts.wrongPacket++;
    }
    const differences = [];
    for (const field of ["absent", "optional", "required"] as const) {
      const want = intended(expected, field);
      const actual = reader.chooseDocuments(plan, field);
      counts.formChoices++;
      if (actual === want) continue;
      if (actual === "review") counts.unnecessaryFormHolds++;
      else counts.unsafeChoices++;
      if (show) differences.push({ field, want, actual });
    }
    if (show && (mismatch || missedDraftHold || differences.length)) {
      console.log(JSON.stringify({ text, expected, plan, differences }));
    }
  }
  return counts;
}

const baseline = values.baseline && await import(pathToFileURL(values.baseline).href);
function report(label: string, cases: () => Iterable<Example>) {
  console.log(label);
  if (baseline) console.log("Baseline", evaluate(baseline, cases()));
  const current = evaluate({ advertDocuments, chooseDocuments }, cases(), values.misses);
  console.log("Current", current);
  if (current.unsafe || current.missedDraftHold || current.wrongPacket || current.unsafeChoices) process.exitCode = 1;
}

report(`${examples.length} synthetic variants of ${examples.filter(c => c.original).length / 2} development pairs`, () => examples);
if (values.joins) report("Ordered pairs with a lost sentence break", joins);
