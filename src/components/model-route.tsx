"use client";

import { useState } from "react";
import { MODELS, TASKS, modelInfo, type Effort, type Task } from "@/lib/ai/models";
import { Input, Select } from "./ui";

export function ModelRoute({ task, model, effort }: { task: Task; model: string; effort: Effort }) {
  const known = MODELS.some(m => m.id === model);
  const [selection, setSelection] = useState(known ? model : "__custom");
  const [custom, setCustom] = useState(known ? "" : model);
  const [preferred, setPreferred] = useState(effort);
  const isCustom = selection === "__custom";
  const info = modelInfo(isCustom ? custom.trim() : selection);
  const supported = info.efforts.includes(preferred) ? preferred : "medium";
  const label = TASKS[task].label;

  return (
    <div className="grid min-w-0 gap-3 p-4 sm:grid-cols-[1fr_14rem_9rem] sm:items-center">
      <label htmlFor={`model_${task}`} className="text-[0.94rem] font-medium">{label}</label>
      <Select id={`model_${task}`} name={`model_${task}`} value={selection}
        onChange={e => setSelection(e.target.value)} aria-label={`Model for ${label}`}>
        {MODELS.map(m => (
          <option key={m.id} value={m.id}>{m.label} · ${m.inputPerM}/${m.outputPerM}</option>
        ))}
        <option value="__custom">Other model ID…</option>
      </Select>
      <Select name={`effort_${task}`} value={supported} onChange={e => setPreferred(e.target.value as Effort)}
        disabled={!info.efforts.length} aria-label={`Reasoning effort for ${label}`}>
        {info.efforts.map(e => (
          <option key={e} value={e}>{e === "none" ? "No reasoning" : `${e} effort`}</option>
        ))}
      </Select>
      {isCustom && (
        <div className="grid gap-1 sm:col-span-2 sm:col-start-2">
          <Input name={`custom_${task}`} placeholder="Custom model ID" required pattern=".*\S.*" spellCheck={false}
            value={custom} onChange={e => setCustom(e.target.value)} aria-label={`Custom model ID for ${label}`}
            aria-describedby={`custom-hint-${task}`} aria-invalid={!info.efforts.length} />
          <p id={`custom-hint-${task}`} className="text-[0.84rem] text-muted">
            {!info.efforts.length ? "This model only supports Decisions. Choose a writing model."
              : custom.trim() ? `Uses your ${info.provider === "anthropic" ? "Anthropic" : "OpenAI"} key.` : "Enter the model ID from your provider."}
          </p>
        </div>
      )}
    </div>
  );
}
