import "server-only";
import { AlignmentType, BorderStyle, Document, Packer, Paragraph, TabStopType, TextRun } from "docx";
import type { CoverLetter, DocContent, TailoredCv } from "./doc-types";
import { renderHtml } from "./render";

/** Render several documents with a single browser launch, in the order given. */
export async function toPdfs(docs: DocContent[]): Promise<Buffer[]> {
  if (!docs.length) return [];
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ headless: true, args: ["--disable-gpu", "--no-sandbox"] });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    const pdfs: Buffer[] = [];
    for (const doc of docs) {
      const page = await context.newPage();
      try {
        await page.setContent(renderHtml(doc), { waitUntil: "load" });
        pdfs.push(Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true })));
      } finally {
        await page.close();
      }
    }
    return pdfs;
  } finally {
    await browser.close();
  }
}

export async function toPdf(doc: DocContent): Promise<Buffer> {
  return (await toPdfs([doc]))[0]!;
}

const FONT = "Arial";
const run = (text: string, o: { bold?: boolean; size?: number; color?: string } = {}) =>
  new TextRun({ text, font: FONT, bold: o.bold, size: o.size ?? 20, color: o.color });

function heading(text: string) {
  return new Paragraph({
    spacing: { before: 260, after: 100 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "D9D5CC", space: 2 } },
    children: [run(text.toUpperCase(), { bold: true, size: 17, color: "6B675F" })],
  });
}

function headerParas(d: DocContent, headline?: string) {
  const h = d.header;
  return [
    new Paragraph({ children: [run(h.name, { bold: true, size: 40 })] }),
    ...(headline ? [new Paragraph({ children: [run(headline, { size: 22, color: "514D46" })] })] : []),
    new Paragraph({
      spacing: { after: 120 },
      children: [run([h.location, h.phone, h.email, ...h.links].filter(Boolean).join("  ·  "), { size: 18, color: "514D46" })],
    }),
  ];
}

const RIGHT_TAB = 9600;
function roleLine(left: string, right: string, sub?: string) {
  return new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: RIGHT_TAB }],
    spacing: { before: 120 },
    children: [run(left, { bold: true }), ...(sub ? [run(`  ·  ${sub}`)] : []), ...(right ? [new TextRun({ text: `\t${right}`, font: FONT, size: 18, color: "6B675F" })] : [])],
  });
}
const bullet = (t: string) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 30 }, children: [run(t)] });

function cvParas(d: TailoredCv): Paragraph[] {
  const p: Paragraph[] = headerParas(d, d.headline.text);
  if (d.summary.text) p.push(heading("Profile"), new Paragraph({ children: [run(d.summary.text)] }));
  if (d.experience.length) p.push(heading("Experience"));
  for (const e of d.experience) {
    p.push(roleLine(e.title, [e.start, e.end].filter(Boolean).join(" – "), [e.employer, e.location].filter(Boolean).join(", ")));
    for (const b of e.bullets) if (b.text.trim()) p.push(bullet(b.text));
  }
  if (d.projects.length) p.push(heading("Projects"));
  for (const pr of d.projects) {
    p.push(roleLine(pr.name, pr.url));
    for (const b of pr.bullets) if (b.text.trim()) p.push(bullet(b.text));
  }
  if (d.education.length) p.push(heading("Education"));
  for (const e of d.education) {
    p.push(roleLine(e.qualification, [e.start, e.end].filter(Boolean).join(" – "), [e.institution, e.grade].filter(Boolean).join(" — ")));
    if (e.details) p.push(new Paragraph({ children: [run(e.details)] }));
  }
  if (d.certifications.length) {
    p.push(heading("Certifications"));
    for (const c of d.certifications) p.push(bullet([c.name, c.issuer, c.date].filter(Boolean).join(" · ")));
  }
  if (d.skills.length) p.push(heading("Skills"), new Paragraph({ children: [run(d.skills.join("  ·  "))] }));
  if (d.languages.length) p.push(heading("Languages"), new Paragraph({ children: [run(d.languages.map((l) => [l.name, l.level].filter(Boolean).join(" — ")).join("  ·  "))] }));
  if (d.interests.trim()) p.push(heading("Interests"), new Paragraph({ children: [run(d.interests)] }));
  return p;
}

function letterParas(d: CoverLetter): Paragraph[] {
  const para = (t: string, after = 200) => new Paragraph({ spacing: { after }, children: [run(t, { size: 21 })] });
  return [
    ...headerParas(d),
    new Paragraph({ spacing: { before: 300, after: 200 }, children: [run(d.date, { size: 21 })] }),
    ...(d.company ? [para(d.recipient, 0), para(d.company, 300)] : []),
    para(`${d.salutation},`),
    ...d.paragraphs.filter((x) => x.text.trim()).map((x) => new Paragraph({ spacing: { after: 200 }, alignment: AlignmentType.LEFT, children: [run(x.text, { size: 21 })] })),
    new Paragraph({ spacing: { before: 200, after: 400 }, children: [run(`${d.signOff},`, { size: 21 })] }),
    para(d.header.name),
  ];
}

export async function toDocx(doc: DocContent): Promise<Buffer> {
  const document = new Document({
    creator: doc.header.name,
    title: doc.kind === "cv" ? `${doc.header.name} CV` : `${doc.header.name} cover letter`,
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 900, bottom: 900, left: 1000, right: 1000 } } },
        children: doc.kind === "cv" ? cvParas(doc) : letterParas(doc),
      },
    ],
  });
  return Buffer.from(await Packer.toBuffer(document));
}
