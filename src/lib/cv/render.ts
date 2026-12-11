import type { CoverLetter, DocContent, DocHeader, TailoredCv } from "./doc-types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dates = (a: string, b: string) => [a, b].filter(Boolean).join(" – ");
const linkText = (l: string) => l.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

const CSS = `
@page { size: A4; margin: 16mm 17mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif; color: #1c1b19; font-size: 10.2pt; line-height: 1.42; background: #fff; }
.page { max-width: 176mm; margin: 0 auto; }
.screen .page { padding: clamp(16px, 8vw, 14mm) clamp(16px, 7vw, 13mm); max-width: 210mm; overflow-wrap: anywhere; }
.screen .role-head { flex-wrap: wrap; row-gap: 1pt; }
.screen .role-dates { white-space: normal; }
.screen .contact > *, .screen .role-head > * { min-width: 0; }
h1 { font-size: 21pt; font-weight: 600; letter-spacing: -0.01em; margin: 0; }
.headline { font-size: 11pt; color: #514d46; margin-top: 2pt; }
.contact { margin-top: 6pt; color: #514d46; font-size: 9.2pt; display: flex; flex-wrap: wrap; gap: 0 10pt; }
h2 { font-size: 8.6pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #6b675f; margin: 15pt 0 6pt; padding-bottom: 3pt; border-bottom: 0.6pt solid #d9d5cc; }
.role { margin-bottom: 8pt; break-inside: avoid-page; }
.role-head { display: flex; justify-content: space-between; gap: 12pt; align-items: baseline; }
.role-title { font-weight: 600; }
.role-org { color: #3a3732; }
.role-dates { color: #6b675f; font-size: 9.2pt; white-space: nowrap; }
ul { margin: 3pt 0 0; padding-left: 13pt; }
li { margin: 1.5pt 0; }
.skills { line-height: 1.6; }
p { margin: 0 0 9pt; }
.letter .meta { margin: 18pt 0 16pt; }
.letter .body p { margin-bottom: 10pt; }
.letter .sign { margin-top: 18pt; }
`;

function header(h: DocHeader, headline?: string) {
  const contact = [h.location, h.phone, h.email, ...h.links.map(linkText)].filter(Boolean).map((c) => `<span>${esc(c)}</span>`).join("");
  return `<header><h1>${esc(h.name)}</h1>${headline ? `<div class="headline">${esc(headline)}</div>` : ""}<div class="contact">${contact}</div></header>`;
}

function cvBody(d: TailoredCv) {
  const parts: string[] = [header(d.header, d.headline.text)];
  if (d.summary.text.trim()) parts.push(`<h2>Profile</h2><p>${esc(d.summary.text)}</p>`);
  if (d.experience.length) {
    parts.push("<h2>Experience</h2>");
    for (const e of d.experience) {
      const bullets = e.bullets.filter((b) => b.text.trim());
      parts.push(`<div class="role"><div class="role-head"><div><span class="role-title">${esc(e.title)}</span>${e.employer ? ` <span class="role-org">· ${esc(e.employer)}${e.location ? `, ${esc(e.location)}` : ""}</span>` : ""}</div><div class="role-dates">${esc(dates(e.start, e.end))}</div></div>${bullets.length ? `<ul>${bullets.map((b) => `<li>${esc(b.text)}</li>`).join("")}</ul>` : ""}</div>`);
    }
  }
  if (d.projects.length) {
    parts.push("<h2>Projects</h2>");
    for (const p of d.projects)
      parts.push(`<div class="role"><div class="role-head"><span class="role-title">${esc(p.name)}</span>${p.url ? `<span class="role-dates">${esc(linkText(p.url))}</span>` : ""}</div><ul>${p.bullets.filter((b) => b.text.trim()).map((b) => `<li>${esc(b.text)}</li>`).join("")}</ul></div>`);
  }
  if (d.education.length) {
    parts.push("<h2>Education</h2>");
    for (const e of d.education)
      parts.push(`<div class="role"><div class="role-head"><div><span class="role-title">${esc(e.qualification)}</span>${e.institution ? ` <span class="role-org">· ${esc(e.institution)}</span>` : ""}${e.grade ? ` <span class="role-org">— ${esc(e.grade)}</span>` : ""}</div><div class="role-dates">${esc(dates(e.start, e.end))}</div></div>${e.details ? `<div>${esc(e.details)}</div>` : ""}</div>`);
  }
  if (d.certifications.length)
    parts.push(`<h2>Certifications</h2><ul>${d.certifications.map((c) => `<li>${esc([c.name, c.issuer, c.date].filter(Boolean).join(" · "))}</li>`).join("")}</ul>`);
  if (d.skills.length) parts.push(`<h2>Skills</h2><div class="skills">${d.skills.map(esc).join(" · ")}</div>`);
  if (d.languages.length) parts.push(`<h2>Languages</h2><div>${d.languages.map((l) => esc([l.name, l.level].filter(Boolean).join(" — "))).join(" · ")}</div>`);
  if (d.interests.trim()) parts.push(`<h2>Interests</h2><div>${esc(d.interests)}</div>`);
  return parts.join("\n");
}

function letterBody(d: CoverLetter) {
  return `<div class="letter">${header(d.header)}
<div class="meta"><div>${esc(d.date)}</div>${d.company ? `<div style="margin-top:8pt">${esc(d.recipient)}<br>${esc(d.company)}</div>` : ""}</div>
<div class="body"><p>${esc(d.salutation)},</p>${d.paragraphs.filter((p) => p.text.trim()).map((p) => `<p>${esc(p.text)}</p>`).join("")}</div>
<div class="sign"><p>${esc(d.signOff)},</p><p>${esc(d.header.name)}</p></div></div>`;
}

export function renderHtml(doc: DocContent, opts: { screen?: boolean } = {}): string {
  const body = doc.kind === "cv" ? cvBody(doc) : letterBody(doc);
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.header.name)}</title><style>${CSS}</style></head><body class="${opts.screen ? "screen" : ""}"><div class="page">${body}</div></body></html>`;
}

export function renderPlainText(doc: DocContent): string {
  if (doc.kind === "cover_letter") {
    return [doc.header.name, [doc.header.location, doc.header.phone, doc.header.email].filter(Boolean).join(" | "), "", doc.date, "", `${doc.salutation},`, "", ...doc.paragraphs.map((p) => p.text + "\n"), `${doc.signOff},`, doc.header.name].join("\n");
  }
  const contact = [doc.header.location, doc.header.phone, doc.header.email, ...doc.header.links].filter(Boolean).join(" | ");
  const out = [...[doc.header.name, doc.headline.text, contact].filter((l) => l.trim()), ""];
  if (doc.summary.text) out.push("PROFILE", doc.summary.text, "");
  if (doc.experience.length) out.push("EXPERIENCE");
  for (const e of doc.experience) {
    out.push(`${[e.title, e.employer].filter(Boolean).join(" — ")}${e.location ? `, ${e.location}` : ""}${dates(e.start, e.end) ? ` (${dates(e.start, e.end)})` : ""}`);
    for (const b of e.bullets) if (b.text.trim()) out.push(`• ${b.text}`);
    out.push("");
  }
  if (doc.projects.length) {
    out.push("PROJECTS");
    for (const p of doc.projects) {
      out.push(p.name);
      for (const b of p.bullets) if (b.text.trim()) out.push(`• ${b.text}`);
    }
    out.push("");
  }
  if (doc.education.length) {
    out.push("EDUCATION");
    for (const e of doc.education) out.push([e.qualification, e.institution, e.grade, dates(e.start, e.end)].filter(Boolean).join(" — "));
    out.push("");
  }
  if (doc.certifications.length) out.push("CERTIFICATIONS", ...doc.certifications.map((c) => [c.name, c.issuer, c.date].filter(Boolean).join(" — ")), "");
  if (doc.skills.length) out.push("SKILLS", doc.skills.join(", "), "");
  if (doc.languages.length) out.push("LANGUAGES", doc.languages.map((l) => [l.name, l.level].filter(Boolean).join(" — ")).join(", "), "");
  if (doc.interests.trim()) out.push("INTERESTS", doc.interests, "");
  return out.join("\n").trim();
}

export function fileBaseName(doc: DocContent, company: string | null): string {
  const name = doc.header.name.trim().replace(/\s+/g, "-") || "Candidate";
  const kind = doc.kind === "cv" ? "CV" : "Cover-Letter";
  const co = (company ?? "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return [name, kind, co].filter(Boolean).join("-").replace(/[^A-Za-z0-9-]/g, "");
}
