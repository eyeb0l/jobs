import assert from "node:assert/strict";
import { crc32, inflateRawSync } from "node:zlib";

/** Read a ZIP back through its central directory, checking sizes and checksums, so tests need no unzip tool. */
export function unzip(zip: Buffer): { name: string; data: Buffer }[] {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  assert.ok(end >= 0, "no end-of-archive record");
  let at = zip.readUInt32LE(end + 16);
  return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    assert.equal(zip.readUInt32LE(at), 0x02014b50, "bad central directory entry");
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(start, start + zip.readUInt32LE(at + 20));
    const data = zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(body) : Buffer.from(body);
    assert.equal(data.length, zip.readUInt32LE(at + 24), `${name}: wrong size`);
    assert.equal(crc32(data), zip.readUInt32LE(at + 16), `${name}: bad checksum`);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    return { name, data };
  });
}
