import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Call before loading the app. Its database handle and master key are cached. */
export function isolatedData(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  process.env.JOBS_DATA_DIR = dir;
  process.env.JOBS_KEY_FILE = "";
  return dir;
}

export function responseFor(data: unknown, tokens = 0) {
  return Response.json({
    id: "resp_test", object: "response", status: "completed", model: "gpt-6.1-terra",
    output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(data), annotations: [] }] }],
    usage: { input_tokens: tokens, output_tokens: 0, total_tokens: tokens },
  });
}
