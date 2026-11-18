"use client";

import { useState } from "react";
import { Field, Select, Textarea } from "./ui";

export function SubmissionPicker({ kind, recorded, options }: {
  kind: "cv" | "cover_letter"; recorded: boolean; options: { value: string; label: string }[];
}) {
  const [choice, setChoice] = useState("");
  const field = `submitted_${kind}`;
  return (
    <Field className="mb-3" label={kind === "cv" ? "Submitted CV" : "Submitted cover letter"} htmlFor={field}>
      <Select id={field} name={field} value={choice} onChange={e => setChoice(e.target.value)}>
        <option value="">{recorded ? "Keep recorded copy" : "No copy recorded"}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        <option value="paste">Paste the wording I sent</option>
        {recorded && <option value="remove">Remove recorded copy</option>}
      </Select>
      {choice === "paste" && <Textarea className="mt-2" name={field + "_text"} aria-label={kind === "cv" ? "Submitted CV text" : "Submitted cover letter text"}
        placeholder="Paste the document body, leaving out contact details." rows={5} required maxLength={60000} />}
    </Field>
  );
}
