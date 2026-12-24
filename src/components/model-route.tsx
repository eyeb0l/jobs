"use client";

import { useContext, useState } from "react";
import { DOCUMENT_GENERATION_TASKS, MODELS, TASKS, fastModeCost, modelInfo, supportsFastMode, type Effort, type Task } from "@/lib/ai/models";
import { SaveCount } from "./forms";
import { Input, Select, cx } from "./ui";

export function ModelRoute({ task, model, effort, fast }: { task: Task; model: string; effort: Effort; fast: boolean }) {
  const known = MODELS.some(m => m.id === model);
  const [selection, setSelection] = useState(known ? model : "__custom");
  const [custom, setCustom] = useState(known ? "" : model);
  const [preferred, setPreferred] = useState(effort);
  const [wantsFast, setWantsFast] = useState(fast);
  const isCustom = selection === "__custom";
  const info = modelInfo(isCustom ? custom.trim() : selection);
  const supported = info.efforts.includes(preferred) ? preferred : "medium";
  const canUseFast = supportsFastMode(info.id, task);
  const usesFast = canUseFast && wantsFast;
  // Choices the current model can't use are remembered while comparing models and after a rejected save.
  // A successful save forgets them, or switching back later would bring back an option saved as off.
  const saves = useContext(SaveCount);
  const [seenSaves, setSeenSaves] = useState(saves);
  if (saves !== seenSaves) {
    setSeenSaves(saves);
    setPreferred(supported);
    setWantsFast(usesFast);
  }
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
      {DOCUMENT_GENERATION_TASKS.has(task) && (
        <label className={cx("flex min-w-0 items-start gap-2.5 text-[0.88rem] sm:col-span-2 sm:col-start-2", !canUseFast && "text-muted")}>
          <input type="checkbox" name={`fast_${task}`} checked={usesFast} onChange={e => setWantsFast(e.target.checked)}
            disabled={!canUseFast} className="mt-0.5 h-4 w-4" aria-label={`Fast mode for ${label}`} aria-describedby={`fast-hint-${task}`} />
          <span className="min-w-0 wrap-anywhere">
            <span className="font-medium">Fast mode</span>
            <span id={`fast-hint-${task}`} className="text-muted">
              {" · "}{canUseFast ? fastModeCost(info.id) : info.id ? `Not available for ${info.label}` : "Enter a model ID to check"}
            </span>
          </span>
        </label>
      )}
    </div>
  );
}
