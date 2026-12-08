import { REF_ATTR, type FieldKind, type FormField } from "./types";

const SKIPPED_INPUT_TYPES = new Set([
  "hidden",
  "submit",
  "button",
  "image",
  "reset",
  "password",
  "search",
]);
const CONTROL_SELECTOR = "input, select, textarea, [contenteditable=''], [contenteditable='true']";
const MAX_LABEL_LENGTH = 300;

export function cleanText(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function textWithoutControls(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll("input, select, textarea, script, style").forEach((el) => el.remove());
  return cleanText(clone.textContent);
}

function textOfIds(doc: Document, ids: string | null): string {
  if (!ids) return "";
  return cleanText(
    ids
      .split(/\s+/)
      .map((id) => (id ? doc.getElementById(id)?.textContent ?? "" : ""))
      .join(" "),
  );
}

export function isHidden(element: Element): boolean {
  if (element.closest("[hidden], [aria-hidden='true']")) return true;
  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  for (let el: Element | null = element; el; el = el.parentElement) {
    const style = view.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return true;
  }
  return false;
}

function labelForId(doc: Document, id: string): HTMLLabelElement | undefined {
  if (!id) return undefined;
  return Array.from(doc.querySelectorAll("label")).find((label) => label.htmlFor === id);
}

function controlsIn(element: Element): number {
  return element.querySelectorAll("input:not([type=hidden]), select, textarea").length;
}

/** Nearest text before the element: preceding siblings, then the parents' preceding siblings. */
function precedingText(element: Element): string {
  let node: Element | null = element;
  for (let depth = 0; node && depth < 6; depth++) {
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (controlsIn(sib) > 0 || sib.matches(CONTROL_SELECTOR)) break;
      const text = cleanText(sib.textContent);
      if (text) return text;
    }
    let textNode = node.previousSibling;
    while (textNode) {
      if (textNode.nodeType === 3) {
        const text = cleanText(textNode.textContent);
        if (text) return text;
      }
      textNode = textNode.previousSibling;
    }
    node = node.parentElement;
    if (node && (node.tagName === "FORM" || node.tagName === "BODY")) break;
  }
  return "";
}

/**
 * Label sources in order: label[for], wrapping label, aria-labelledby,
 * aria-label, fieldset legend, placeholder, nearest preceding text.
 */
export function labelFor(element: Element, { isGroup = false } = {}): string {
  const doc = element.ownerDocument;
  const candidates: Array<() => string> = [];
  if (!isGroup) {
    candidates.push(() => textWithoutControls(labelForId(doc, element.id) ?? doc.createElement("x")));
    candidates.push(() => {
      const wrapping = element.closest("label");
      return wrapping ? textWithoutControls(wrapping) : "";
    });
  }
  candidates.push(() => textOfIds(doc, element.getAttribute("aria-labelledby")));
  candidates.push(() => cleanText(element.getAttribute("aria-label")));
  candidates.push(() => {
    const fieldset = element.closest("fieldset");
    if (!fieldset) return "";
    if (!isGroup && controlsIn(fieldset) > 1) return "";
    return cleanText(fieldset.querySelector("legend")?.textContent);
  });
  candidates.push(() => cleanText(element.getAttribute("placeholder")));
  candidates.push(() => precedingText(element));
  for (const candidate of candidates) {
    const text = candidate();
    if (text) return text.slice(0, MAX_LABEL_LENGTH);
  }
  return "";
}

function kindOf(element: Element): FieldKind | undefined {
  if (element.tagName === "TEXTAREA") return "textarea";
  if (element.tagName === "SELECT") return "select";
  if (element.tagName === "INPUT") {
    const type = (element.getAttribute("type") ?? "text").toLowerCase();
    if (SKIPPED_INPUT_TYPES.has(type)) return undefined;
    switch (type) {
      case "email":
        return "email";
      case "url":
        return "url";
      case "radio":
        return "radio";
      case "checkbox":
        return "checkbox";
      case "date":
      case "datetime-local":
      case "month":
        return "date";
      case "file":
        return "file";
      default:
        return "text";
    }
  }
  if (element.getAttribute("contenteditable") !== null) return "contenteditable";
  return undefined;
}

function optionLabel(input: HTMLInputElement): string {
  return labelFor(input) || input.value;
}

export interface ScanContext {
  nextRef: () => string;
}

export function makeRefCounter(): ScanContext {
  let count = 0;
  return { nextRef: () => `f${++count}` };
}

export function clearRefs(doc: Document): void {
  doc.querySelectorAll(`[${REF_ATTR}]`).forEach((el) => el.removeAttribute(REF_ATTR));
}

export function scanGeneric(doc: Document, ctx: ScanContext = makeRefCounter()): FormField[] {
  const fields: FormField[] = [];
  const seenGroups = new Set<string>();
  const elements = Array.from(doc.querySelectorAll(CONTROL_SELECTOR));

  for (const element of elements) {
    if (element.parentElement?.closest("[contenteditable='true'], [contenteditable='']")) continue;
    const kind = kindOf(element);
    if (!kind) continue;
    if ((element as HTMLInputElement).disabled || isHidden(element)) continue;

    if (kind === "radio" || kind === "checkbox") {
      const input = element as HTMLInputElement;
      const name = input.name;
      const scope = input.form ?? doc;
      const group = name
        ? Array.from(scope.querySelectorAll<HTMLInputElement>(`input[type=${kind}]`)).filter(
            (other) => other.name === name && !other.disabled,
          )
        : [input];
      if (name) {
        const groupKey = `${kind}:${name}`;
        if (seenGroups.has(groupKey)) continue;
        seenGroups.add(groupKey);
      }

      const ref = ctx.nextRef();
      group.forEach((member) => member.setAttribute(REF_ATTR, ref));
      const single = group.length === 1 && kind === "checkbox";
      const container = input.closest("fieldset, [role=radiogroup], [role=group]");
      const label = single
        ? optionLabel(input)
        : (container ? labelFor(container, { isGroup: true }) : "") ||
          labelFor(input, { isGroup: true }) ||
          name;
      const checked = group.filter((member) => member.checked).map(optionLabel);
      fields.push({
        ref,
        label,
        kind,
        options: group.map(optionLabel),
        required: group.some((member) => member.required),
        ...(checked.length ? { currentValue: checked.join(", ") } : {}),
      });
      continue;
    }

    const ref = ctx.nextRef();
    element.setAttribute(REF_ATTR, ref);
    const describedBy = textOfIds(doc, element.getAttribute("aria-describedby"));
    const field: FormField = {
      ref,
      label: labelFor(element),
      kind,
      required:
        (element as HTMLInputElement).required || element.getAttribute("aria-required") === "true",
    };
    if (describedBy) field.description = describedBy;
    if (kind === "select") {
      const select = element as HTMLSelectElement;
      field.options = Array.from(select.options)
        .filter((option) => option.value !== "" || cleanText(option.textContent) !== "")
        .map((option) => cleanText(option.textContent) || option.value);
      const selected = select.selectedOptions[0];
      if (selected && selected.value) field.currentValue = cleanText(selected.textContent);
    } else if (kind === "contenteditable") {
      const text = cleanText(element.textContent);
      if (text) field.currentValue = text;
    } else {
      const input = element as HTMLInputElement | HTMLTextAreaElement;
      if (input.maxLength > 0) field.maxLength = input.maxLength;
      if (kind !== "file" && input.value) field.currentValue = input.value;
    }
    fields.push(field);
  }
  return fields;
}
