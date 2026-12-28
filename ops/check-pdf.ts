import { toPdf } from "../src/lib/cv/export";
import { masterCv } from "../src/lib/cv/master";
import { CvSchema, emptyProfile } from "../src/lib/types";

const doc = masterCv(CvSchema.parse({ headline: "Test export" }), { ...emptyProfile(), fullName: "Example Candidate" });
const pdf = await toPdf(doc);
if (!pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("The PDF export check failed.");
