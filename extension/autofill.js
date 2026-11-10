// Finds and fills the fields of an application form. Both functions are injected into the page
// (and its frames) with chrome.scripting.executeScript({ func }), so each must be self-contained:
// no references to anything outside its own body. They run only when you use "Fill this application".

/**
 * Describes the form's fields (label, type, options) for Jobs to answer, and tags each one with a
 * data-jobs-fill key so fillForm can find it again. Reads no values except to say whether a field
 * already has one. Skips hidden, disabled and read-only fields, passwords, file inputs and search boxes.
 */
export function scanForm() {
  const MAX_FIELDS = 200;
  const ATTR = "data-jobs-fill";
  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const tidy = (s) => clean(s).replace(/\s*(\*|\(required\)|required)\s*$/i, "").slice(0, 1000);
  const textOf = (el) => {
    if (!el) return "";
    // Leave out nested controls (a label wrapping a select would otherwise include every option).
    if (el.querySelector?.("input, select, textarea, button")) {
      const copy = el.cloneNode(true);
      copy.querySelectorAll("input, select, textarea, button, [aria-hidden='true']").forEach((n) => n.remove());
      return clean(copy.textContent);
    }
    return clean(el.innerText ?? el.textContent);
  };
  const shown = (el) => {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none";
  };
  const byIds = (ids) =>
    clean(
      String(ids)
        .split(/\s+/)
        .map((id) => textOf(document.getElementById(id)))
        .join(" "),
    );
  /** The nearest text before `el`: its previous siblings, then its ancestors' previous siblings. */
  const textBefore = (el, levels = 4) => {
    let node = el;
    for (let d = 0; d < levels && node && node !== document.body; d++) {
      for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
        if (prev.matches("script, style, template") || prev.querySelector("input, select, textarea")) break;
        const t = textOf(prev);
        if (t) return t;
      }
      node = node.parentElement;
    }
    return "";
  };
  const labelOf = (el) => {
    const by = el.getAttribute("aria-labelledby");
    if (by && byIds(by)) return byIds(by);
    const labels = [...(el.labels ?? [])].map(textOf).filter(Boolean);
    if (labels.length) return labels.join(" ");
    if (el.getAttribute("aria-label")) return clean(el.getAttribute("aria-label"));
    return textBefore(el) || clean(el.getAttribute("title"));
  };
  const groupLabel = (members) => {
    let box = members[0].parentElement;
    while (box && !members.every((m) => box.contains(m))) box = box.parentElement;
    if (!box) return "";
    const fieldset = box.closest("fieldset");
    const legend = fieldset?.querySelector("legend");
    if (legend && textOf(legend)) return textOf(legend);
    const group = box.closest("[role='radiogroup'], [role='group']");
    if (group?.getAttribute("aria-labelledby") && byIds(group.getAttribute("aria-labelledby"))) return byIds(group.getAttribute("aria-labelledby"));
    if (group?.getAttribute("aria-label")) return clean(group.getAttribute("aria-label"));
    return textBefore(box);
  };
  /** The heading of the enclosing fieldset, e.g. "Emergency contact", which a plain "Email" label leaves out. */
  const sectionOf = (el) => {
    const legend = el.closest("fieldset")?.querySelector("legend");
    return legend ? textOf(legend).slice(0, 300) : "";
  };
  const skipType = /^(hidden|submit|button|reset|image|file|password|search|range|color)$/;
  const kindOf = (el) => {
    if (el instanceof HTMLTextAreaElement) return "textarea";
    if (el instanceof HTMLSelectElement) return "select";
    const t = (el.type || "text").toLowerCase();
    if (["email", "tel", "url", "number", "radio", "checkbox"].includes(t)) return t;
    if (["date", "month", "week", "datetime-local", "time"].includes(t)) return "date";
    return "text";
  };

  // Keys stay stable when you open the extension again on the same page.
  let seq = 0;
  for (const el of document.querySelectorAll(`[${ATTR}]`)) seq = Math.max(seq, Number(el.getAttribute(ATTR).slice(1)) || 0);
  const keyFor = (els) => {
    const existing = els.map((e) => e.getAttribute(ATTR)).find(Boolean);
    const key = existing || `f${++seq}`;
    for (const e of els) e.setAttribute(ATTR, key);
    return key;
  };

  const fields = [];
  const done = new Set();
  const controls = [...document.querySelectorAll("input, textarea, select")];
  for (const el of controls) {
    if (fields.length >= MAX_FIELDS) break;
    if (done.has(el)) continue;
    if (el.disabled || el.readOnly || (el.type && skipType.test(el.type.toLowerCase()))) continue;
    if (el.closest("[role='search'], footer, nav, [aria-hidden='true']")) continue;
    if (el.form?.querySelector("input[type='password']")) continue;
    const kind = kindOf(el);

    if (kind === "radio" || kind === "checkbox") {
      const scope = el.form ?? document;
      const members = el.name
        ? [...scope.querySelectorAll(`input[type='${kind}']`)].filter((m) => m.name === el.name && !m.disabled)
        : [el];
      members.forEach((m) => done.add(m));
      const optionLabel = (m) => [...(m.labels ?? [])].map(textOf).find(Boolean) || clean(m.getAttribute("aria-label")) || clean(m.value);
      if (!members.some((m) => shown(m) || [...(m.labels ?? [])].some(shown))) continue;
      const single = kind === "checkbox" && members.length === 1;
      const label = single ? optionLabel(el) || groupLabel(members) : groupLabel(members) || labelOf(el);
      fields.push({
        key: keyFor(members),
        kind,
        label: tidy(label),
        hints: clean(`${el.name} ${el.id}`).slice(0, 400),
        section: sectionOf(el),
        autocomplete: "",
        placeholder: "",
        required: members.some((m) => m.required || m.getAttribute("aria-required") === "true"),
        maxLength: null,
        options: members.map((m) => ({ value: String(m.value || "on").slice(0, 500), label: optionLabel(m).slice(0, 300) })),
        current: members
          .filter((m) => m.checked)
          .map(optionLabel)
          .join(", ")
          .slice(0, 300),
      });
      continue;
    }

    if (!shown(el)) continue;
    done.add(el);
    const options =
      kind === "select"
        ? [...el.options]
            .filter((o) => !o.disabled && o.value !== "" && !/^(-+|please (select|choose).*|select.*|choose.*|—.*)$/i.test(clean(o.label || o.text)))
            .slice(0, 300)
            .map((o) => ({ value: o.value.slice(0, 500), label: clean(o.label || o.text).slice(0, 300) }))
        : [];
    const selected = kind === "select" ? el.selectedOptions?.[0] : null;
    const current = kind === "select" ? (selected && options.some((o) => o.value === selected.value) ? clean(selected.label || selected.text) : "") : clean(el.value);
    const label = labelOf(el);
    fields.push({
      key: keyFor([el]),
      kind,
      label: tidy(label || el.placeholder),
      hints: clean(`${el.name} ${el.id}`).slice(0, 400),
      section: sectionOf(el),
      autocomplete: clean(el.getAttribute("autocomplete")).slice(0, 100),
      placeholder: clean(el.placeholder).slice(0, 300),
      required: el.required || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(label),
      maxLength: el.maxLength > 0 && el.maxLength < 1_000_000 ? el.maxLength : null,
      options,
      current: current.slice(0, 300),
    });
  }

  // Forms embedded from another site (Greenhouse, Workday and so on) may not be readable from here.
  const frames = [...document.querySelectorAll("iframe")]
    .filter((f) => {
      const r = f.getBoundingClientRect();
      return r.width > 200 && r.height > 150 && /^https?:/.test(f.src);
    })
    .map((f) => f.src)
    .slice(0, 5);
  return { url: location.href, top: window === window.top, fields, frames };
}

/**
 * Puts the values you approved into the fields scanForm tagged, firing the events sites listen to
 * (so React and similar forms register them). Never submits the form. Returns how many it filled.
 */
export function fillForm(items) {
  const ATTR = "data-jobs-fill";
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
  const flash = (el) => {
    try {
      el.animate([{ boxShadow: "0 0 0 3px rgba(109, 40, 217, 0.6)" }, { boxShadow: "0 0 0 3px rgba(109, 40, 217, 0)" }], { duration: 1800 });
    } catch {
      // purely cosmetic
    }
  };
  const setValue = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    el.focus({ preventScroll: true });
    // The prototype's setter, so frameworks that wrap `value` on the element still see a change.
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    fire(el, "input");
    fire(el, "change");
    el.blur();
  };
  let filled = 0;
  const missing = [];
  let first = null;
  for (const { key, kind, value } of items) {
    const els = [...document.querySelectorAll(`[${ATTR}="${CSS.escape(key)}"]`)];
    if (!els.length) {
      missing.push(key);
      continue;
    }
    let target = null;
    if (kind === "radio") {
      target = els.find((e) => e.value === value) ?? null;
      if (target && !target.checked) target.click();
    } else if (kind === "checkbox") {
      if (els.length === 1) {
        target = els[0];
        if (target.checked !== (value === "true")) target.click();
      } else {
        target = els.find((e) => e.value === value) ?? null;
        if (target && !target.checked) target.click();
      }
    } else if (kind === "select") {
      const el = els[0];
      if ([...el.options].some((o) => o.value === value)) {
        setValue(el, value);
        target = el;
      }
    } else {
      setValue(els[0], value);
      target = els[0];
    }
    if (!target) {
      missing.push(key);
      continue;
    }
    filled++;
    first ??= target;
    flash(target.type === "radio" || target.type === "checkbox" ? (target.labels?.[0] ?? target) : target);
  }
  first?.scrollIntoView({ block: "center", behavior: "smooth" });
  return { filled, missing };
}
