import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Pinned, data-only potion-base-8M distribution. Its safetensors file has
// one contiguous float32 matrix, one row per WordPiece in vocab.txt.
const dimensions = 256;
function loadModel() {
  const root = join(process.cwd(), "node_modules/counterparts-model-potion");
  const vocab = readFileSync(join(root, "vocab.txt"), "utf8").trimEnd().split("\n");
  const file = readFileSync(join(root, "model.safetensors"));
  const start = 8 + Number(file.readBigUInt64LE());
  const weights = new Float32Array(file.buffer, file.byteOffset + start, (file.length - start) / 4);
  if (weights.length !== vocab.length * dimensions) throw new Error("Invalid semantic model dimensions");
  const ids = new Map(vocab.map((word, id) => [word, id]));
  return { ids, weights };
}

let model: ReturnType<typeof loadModel>;

// Greedy longest-match WordPiece. Ignore unknown words rather than assigning
// all of them the same vector (which would spuriously connect unrelated names).
function tokenise(word: string, ids: Map<string, number>): number[] {
  if (word.length > 64) return [];
  const result: number[] = [];
  for (let start = 0; start < word.length;) {
    let end = word.length;
    while (end > start) {
      const id = ids.get((start ? "##" : "") + word.slice(start, end));
      if (id !== undefined) {
        result.push(id);
        break;
      }
      end--;
    }
    if (end === start) return [];
    start = end;
  }
  return result;
}

export function embed(text: string) {
  const { ids, weights } = model ??= loadModel();
  const vector = new Float32Array(dimensions);
  for (const word of text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[a-z0-9]+/g) ?? []) {
    for (const id of tokenise(word, ids)) {
      const offset = id * dimensions;
      for (let i = 0; i < dimensions; i++) vector[i] += weights[offset + i];
    }
  }
  const norm = Math.sqrt(similarity(vector, vector));
  if (norm > 0) for (let i = 0; i < dimensions; i++) vector[i] /= norm;
  return vector;
}

export function similarity(a: Float32Array, b: Float32Array) {
  let dot = 0;
  for (let i = 0; i < dimensions; i++) dot += a[i] * b[i];
  return dot;
}
