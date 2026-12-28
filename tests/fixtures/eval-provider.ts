// Preloaded only in the isolated evaluator CLI tests. No request leaves the child.
import fs from "node:fs";
import path from "node:path";
import { responseFor } from "./unit";

const fixture = process.env.EVAL_FIXTURE!;
const dir = process.env.JOBS_DATA_DIR!;
let calls = 0;

// Model two processes observing the same absent leaf before either claims it.
// Their actual directory creations still compete on the real filesystem.
if (fixture === "race") {
  const out = process.argv[process.argv.indexOf("--out") + 1];
  const exists = fs.existsSync;
  fs.existsSync = file => file !== out && exists(file);
}

globalThis.fetch = async (url, init) => {
  fs.appendFileSync(path.join(dir, "calls"), String(url) + "\n");
  calls++;
  if (init?.redirect !== "manual") throw new Error("Refusing to follow redirects with a provider credential.");
  const req = JSON.parse(String(init?.body));
  if (fixture.startsWith("403-")) return new Response("private provider diagnostic", { status: 403 });
  if (fixture === "redirect") return new Response("private provider diagnostic", { status: 302, headers: { location: "https://example.invalid/" } });
  if (fixture === "error") return Response.json({ error: { message: "private provider diagnostic" } }, { status: 400 });
  if (fixture === "retry" && calls === 1) return new Response("Busy", { status: 503, headers: { "retry-after-ms": "1" } });

  const input = req.input ?? req.messages[0].content;
  const results = [...String(input).matchAll(/<statement id="([^"]+)">/g)].map(([, id]) => ({ id, verdict: "supported", explanation: "Fixture." }));
  if (fixture === "partial") {
    results.pop();
    results.push(results[0]!, { ...results[0]!, id: "unexpected" });
    results[1]!.verdict = "unknown";
  }
  if (fixture === "truncated") return Response.json({
    model: req.model, stop_reason: "max_tokens", content: [{ type: "text", text: '{"results":[' }],
    usage: { input_tokens: 3500, output_tokens: 8000 },
  });
  if (req.model.startsWith("claude")) return Response.json({
    model: req.model, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ results }) }],
    usage: { input_tokens: 1000, output_tokens: 1000 },
  });
  const body = await responseFor({ results }, 1000).json();
  if (fixture === "no-usage") delete body.usage;
  if (fixture === "partial") body.usage = { input_tokens: 1000, output_tokens: 2000, total_tokens: 3000 };
  if (fixture === "retry" && calls === 2) {
    body.output[0].phase = "final_answer";
    body.output.unshift({ type: "message", phase: "commentary", content: [{ type: "output_text", text: "Checking…" }] });
  }
  return Response.json({ ...body, service_tier: fixture === "retry" && calls === 2 ? "priority" : "default" });
};
