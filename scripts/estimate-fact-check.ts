// Estimate only: no database, secrets, provider client or network calls.
import { DEFAULT_MODEL, modelInfo } from "../src/lib/ai/models";
import { factCheckSystem, preferencesBlock } from "../src/lib/ai/prompts";
import { factCheckInput, sourceMap } from "../src/lib/cv/verify";
import { ProfileSchema } from "../src/lib/types";
import { candidateCv, groundingCases, semanticCases } from "../tests/fixtures/cv-grounding";

const model = modelInfo(DEFAULT_MODEL);
const statements = [...groundingCases, ...semanticCases];
const system = factCheckSystem(new Date("2026-11-15T12:00:00Z"));
const repetitions = 3;
const maxOutputTokens = 8000; // The shared checker's actual per-request ceiling.
const contexts = ["cv", "cover_letter", "form_answer"].map((flow) => {
  const sources = sourceMap(candidateCv, flow === "cv" ? {} : { job: "Administrative Assistant at Example in Bangor. Help with administration and events." });
  if (flow === "form_answer") sources.set("preferences", preferencesBlock(ProfileSchema.parse({})));
  const input = factCheckInput(statements, sources);
  // Conservative approximation, with room for the structured-output schema/envelope.
  const inputTokens = Math.ceil((system.length + input.length) / 3) + 1000;
  const estimatedUsd = (inputTokens * model.inputPerM + maxOutputTokens * model.outputPerM) / 1e6;
  return { flow, statements: statements.length, inputTokens, maxOutputTokens, estimatedUsd };
});
const beforeMargin = contexts.reduce((sum, c) => sum + c.estimatedUsd, 0) * repetitions;
console.log(JSON.stringify({
  estimateOnly: true, asOf: "2026-11-15", model: model.id,
  pricingBasis: "Repository catalogue, not a current provider quote; confirm rates before any live run.",
  inputUsdPerMillion: model.inputPerM, outputUsdPerMillion: model.outputPerM,
  repetitions, requests: contexts.length * repetitions, contexts,
  estimatedUsdWith25PercentMargin: Number((beforeMargin * 1.25).toFixed(4)),
  estimatedUsdIncludingOneRetryPerRequest: Number((beforeMargin * 1.25 * 2).toFixed(4)),
  excludes: "Document generation, other models, changed prompts/prices and further runs; estimate is not a spending cap.",
}, null, 2));
