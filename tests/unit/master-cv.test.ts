import assert from "node:assert/strict";
import { test } from "node:test";
import { statementsOf } from "../../src/lib/cv/doc-types";
import { masterCv, masterCvBlocker } from "../../src/lib/cv/master";
import { renderHtml, renderPlainText } from "../../src/lib/cv/render";
import { checkStatement, sourceMap } from "../../src/lib/cv/verify";
import { CvSchema, ProfileSchema } from "../../src/lib/types";

const cv = CvSchema.parse({
  headline: "Data Analyst",
  summary: "Analyst with experience in reporting and SQL.",
  experience: [
    {
      id: "e1",
      employer: "Ulster Bank",
      title: "Data Analyst",
      location: "Belfast",
      start: "2021",
      end: "Present",
      bullets: [
        { id: "b1", text: "Built weekly Power BI dashboards used by 40 branch managers." },
        { id: "b2", text: "   " },
      ],
    },
  ],
  projects: [{ id: "p1", name: "Bus tracker", url: "https://example.org/bus", bullets: [{ id: "pb1", text: "Mapped Translink routes in Python." }] }],
  education: [{ id: "ed1", institution: "Queen's University Belfast", qualification: "BSc Mathematics", start: "2017", end: "2020", grade: "2:1" }],
  skills: [{ id: "s1", name: "SQL" }, { id: "s2", name: "Power BI" }, { id: "s3", name: "SQL" }],
  certifications: [{ id: "c1", name: "PL-300", issuer: "Microsoft", date: "2023" }],
  languages: [{ id: "l1", name: "Irish", level: "Conversational" }],
  facts: [{ id: "f1", text: "Asked about Tableau: some exposure at university" }],
  interests: "Hill walking",
});
const profile = ProfileSchema.parse({ fullName: "Aoife Kelly", email: "aoife@example.com", phone: "07700 900123", town: "Belfast", postcode: "BT7 1NN", linkedin: "linkedin.com/in/aoife" });

test("every statement quotes its own fact and passes the deterministic checks", () => {
  const doc = masterCv(cv, profile);
  const sources = sourceMap(cv);
  const statements = statementsOf(doc);
  assert.equal(statements.length, 4); // headline, summary, one non-empty bullet, one project bullet
  for (const s of statements) {
    assert.equal(s.origin, "source");
    assert.equal(s.sourceIds.length, 1);
    // sourceMap appends the role to a bullet, so the fact text must start with the statement.
    assert.ok(sources.get(s.sourceIds[0]!)?.startsWith(s.text), `${s.id} is not verbatim`);
    assert.deepEqual(checkStatement(s, sources, { allowJobTerms: false }), [], s.text);
  }
});

test("metadata comes straight from the fact base and profile", () => {
  const doc = masterCv(cv, profile);
  assert.deepEqual(doc.header, { name: "Aoife Kelly", email: "aoife@example.com", phone: "07700 900123", location: "Belfast, Northern Ireland", links: ["linkedin.com/in/aoife"] });
  assert.equal(doc.experience[0]!.employer, "Ulster Bank");
  assert.deepEqual(doc.skills, ["SQL", "Power BI"]);
  assert.equal(doc.education[0]!.grade, "2:1");
  assert.deepEqual(doc.certifications, [{ name: "PL-300", issuer: "Microsoft", date: "2023" }]);
});

test("private details and additional facts stay out of the output", () => {
  const doc = masterCv(cv, profile);
  for (const out of [renderHtml(doc), renderPlainText(doc)]) {
    assert.ok(!out.includes("BT7"), "postcode leaked");
    assert.ok(!out.includes("Tableau"), "additional fact leaked");
    assert.ok(out.includes("Hill walking"));
    assert.ok(out.includes("PL-300"));
    assert.ok(out.includes("Irish"));
  }
});

test("plain text skips empty lines and sections", () => {
  const sparse = CvSchema.parse({ summary: "Analyst.", skills: [{ id: "s1", name: "SQL" }] });
  const text = renderPlainText(masterCv(sparse, ProfileSchema.parse({ fullName: "Aoife Kelly", region: "" })));
  assert.equal(text, "Aoife Kelly\n\nPROFILE\nAnalyst.\n\nSKILLS\nSQL");
});

test("blocks until there are facts and a name", () => {
  assert.match(masterCvBlocker(CvSchema.parse({}), profile) ?? "", /CV facts/);
  assert.match(masterCvBlocker(cv, ProfileSchema.parse({})) ?? "", /name/);
  assert.equal(masterCvBlocker(cv, profile), null);
});

test("sections other than summary, roles, education and skills are enough to export", () => {
  const projectsOnly = CvSchema.parse({ projects: [{ id: "p1", name: "Bus tracker", bullets: [{ id: "pb1", text: "Mapped routes." }] }] });
  const certsOnly = CvSchema.parse({ certifications: [{ id: "c1", name: "PL-300" }] });
  const factsOnly = CvSchema.parse({ facts: [{ id: "f1", text: "Some exposure to Tableau" }], skills: [{ id: "s1", name: "  " }] });
  assert.equal(masterCvBlocker(projectsOnly, profile), null);
  assert.equal(masterCvBlocker(certsOnly, profile), null);
  assert.match(masterCvBlocker(factsOnly, profile) ?? "", /CV facts/); // additional facts aren't exported
});
