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
const CONTROL_SELECTOR =
  "input, select, textarea, [contenteditable=''], [contenteditable='true'], [role=combobox]:not(input):not(textarea)";
const MAX_LABEL_LENGTH = 300;

export function cleanText(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/** Drops required-field asterisks and "(optional)" markers from the end of a label. */
export function tidyLabel(text: string): string {
  return text.replace(/(\s*(\*+|[[(]\s*optional\s*[\])]))+$/i, "").trim();
}

function textWithoutControls(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  clone
    .querySelectorAll("input, select, textarea, script, style, [aria-hidden='true']")
    .forEach((el) => el.remove());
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

export interface NearbyLabel {
  label: string;
  /** Text between the label and the control, such as a `<small>` hint. */
  hint: string;
}

/**
 * A `<label>` placed before the control in the same container but not tied to it,
 * as in `<label for="name">` above `<input name="name">` with no id.
 */
export function nearbyLabel(element: Element): NearbyLabel | undefined {
  const doc = element.ownerDocument;
  let node: Element | null = element;
  for (let depth = 0; node && depth < 4; depth++) {
    const between: string[] = [];
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (sib.tagName === "LABEL") {
        const target = (sib as HTMLLabelElement).htmlFor;
        const owner = target ? doc.getElementById(target) : null;
        if (controlsIn(sib) > 0 || (owner && owner !== element)) break;
        const label = textWithoutControls(sib);
        if (!label) break;
        return { label, hint: cleanText(between.reverse().join(" ")) };
      }
      if (controlsIn(sib) > 0 || sib.matches(CONTROL_SELECTOR)) break;
      between.push(cleanText(sib.textContent));
    }
    node = node.parentElement;
    if (!node || node.tagName === "FORM" || node.tagName === "BODY") break;
  }
  return undefined;
}

/**
 * Label sources in order: label[for], wrapping label, aria-labelledby,
 * aria-label, fieldset legend, nearby unassociated label, placeholder,
 * nearest preceding text.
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
  candidates.push(() => nearbyLabel(element)?.label ?? "");
  candidates.push(() => cleanText(element.getAttribute("placeholder")));
  candidates.push(() => precedingText(element));
  for (const candidate of candidates) {
    const text = tidyLabel(candidate());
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
  if (element.getAttribute("role") === "combobox") return "select";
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

/** Radios without a name: the nearest ancestor holding more than one of them. */
function unnamedRadioContainer(input: HTMLInputElement): Element | undefined {
  let node = input.parentElement;
  for (let depth = 0; node && depth < 4; depth++) {
    if (node.tagName === "FORM" || node.tagName === "BODY") return undefined;
    if (node.querySelectorAll("input[type=radio]:not([name]), input[type=radio][name='']").length > 1) {
      return node;
    }
    node = node.parentElement;
  }
  return undefined;
}

/** Custom-styled radios and checkboxes hide the input and show its label instead. */
function isHiddenControl(element: Element, kind: FieldKind): boolean {
  if (!isHidden(element)) return false;
  if (kind !== "radio" && kind !== "checkbox") return true;
  const label = element.closest("label") ?? labelForId(element.ownerDocument, element.id);
  return !label || isHidden(label);
}

/** Required via the attribute, aria-required, or a `required` class on the field wrapper. */
function isRequired(element: Element): boolean {
  if ((element as HTMLInputElement).required || element.getAttribute("aria-required") === "true") {
    return true;
  }
  let node = element.parentElement;
  for (let depth = 0; node && depth < 4; depth++) {
    if (node.tagName === "FORM" || node.tagName === "BODY") return false;
    if (node.classList.contains("required")) return true;
    node = node.parentElement;
  }
  return false;
}

function isSiteSearch(element: Element, kind: FieldKind): boolean {
  if (kind !== "text") return false;
  if (element.closest("[role=search]")) return true;
  const placeholder = element.getAttribute("placeholder") ?? "";
  return /^search\b/i.test(placeholder) && labelFor(element) === cleanText(placeholder);
}

export function scanGeneric(doc: Document, ctx: ScanContext = makeRefCounter()): FormField[] {
  const fields: FormField[] = [];
  const seenGroups = new Set<string>();
  const grouped = new Set<Element>();
  const elements = Array.from(doc.querySelectorAll(CONTROL_SELECTOR));

  for (const element of elements) {
    if (element.parentElement?.closest("[contenteditable='true'], [contenteditable='']")) continue;
    const kind = kindOf(element);
    if (!kind) continue;
    if ((element as HTMLInputElement).disabled || element.getAttribute("aria-disabled") === "true") continue;
    if (isHiddenControl(element, kind)) continue;
    if (isSiteSearch(element, kind)) continue;

    if (kind === "radio" || kind === "checkbox") {
      if (grouped.has(element)) continue;
      const input = element as HTMLInputElement;
      const name = input.name;
      const scope = input.form ?? doc;
      const unnamedContainer = !name && kind === "radio" ? unnamedRadioContainer(input) : undefined;
      const group = name
        ? Array.from(scope.querySelectorAll<HTMLInputElement>(`input[type=${kind}]`)).filter(
            (other) => other.name === name && !other.disabled,
          )
        : unnamedContainer
          ? Array.from(unnamedContainer.querySelectorAll<HTMLInputElement>("input[type=radio]")).filter(
              (other) => !other.name && !other.disabled,
            )
          : [input];
      if (name) {
        const groupKey = `${kind}:${name}`;
        if (seenGroups.has(groupKey)) continue;
        seenGroups.add(groupKey);
      }
      group.forEach((member) => grouped.add(member));

      const ref = ctx.nextRef();
      group.forEach((member) => member.setAttribute(REF_ATTR, ref));
      const single = group.length === 1 && kind === "checkbox";
      const container =
        input.closest("fieldset, [role=radiogroup], [role=group]") ?? unnamedContainer ?? null;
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
        required: group.some(isRequired),
        ...(checked.length ? { currentValue: checked.join(", ") } : {}),
      });
      continue;
    }

    const ref = ctx.nextRef();
    element.setAttribute(REF_ATTR, ref);
    const hint = textOfIds(doc, element.getAttribute("aria-describedby")) || nearbyLabel(element)?.hint || "";
    const counter = COUNTER.test(hint) ? "" : counterNear(element);
    const describedBy = cleanText(`${hint} ${counter}`);
    const field: FormField = {
      ref,
      label: labelFor(element),
      kind,
      required: isRequired(element),
    };
    if (describedBy) field.description = describedBy;
    if (kind === "select" && element.tagName !== "SELECT") {
      Object.assign(field, comboboxDetails(element));
    } else if (kind === "select") {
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
    if (!field.maxLength && kind !== "select") {
      const counted = counterMax(describedBy);
      if (counted) field.maxLength = counted;
    }
    fields.push(field);
  }
  return fields;
}

const COUNTER = /\b\d+\s*\/\s*(\d+)\s*(chars?|characters|words?)\b/i;

/** "37 / 200 chars": a live character counter shown under the field. */
export function counterMax(text: string): number | undefined {
  const match = COUNTER.exec(text);
  return match && match[2]!.toLowerCase().startsWith("char") ? Number(match[1]) : undefined;
}

/** A "0 / 200 words" counter elsewhere in the field's own wrapper, such as below a rich text editor. */
function counterNear(element: Element): string {
  let node = element.parentElement;
  for (let depth = 0; node && depth < 4; depth++) {
    if (node.tagName === "FORM" || node.tagName === "BODY") return "";
    if (node.querySelectorAll(CONTROL_SELECTOR).length > 1) return "";
    const match = COUNTER.exec(cleanText(node.textContent));
    if (match) return match[0];
    node = node.parentElement;
  }
  return "";
}

/**
 * A custom dropdown (`role=combobox` on a non-input). Its options usually
 * exist only while it is open, so they are read now if present and otherwise
 * picked at fill time.
 */
function comboboxDetails(element: Element): Pick<FormField, "options" | "lazyOptions" | "currentValue"> {
  const doc = element.ownerDocument;
  const controls = element.getAttribute("aria-controls");
  const listbox = controls ? doc.getElementById(controls) : null;
  const options = listbox
    ? Array.from(listbox.querySelectorAll("[role=option]"))
        .map((option) => cleanText(option.getAttribute("aria-label")) || cleanText(option.textContent))
        .filter(Boolean)
    : [];
  const text = cleanText(element.textContent);
  const isPlaceholder =
    !text ||
    text === cleanText(element.getAttribute("aria-label")) ||
    /placeholder/i.test(element.className) ||
    /^(select|choose|pick)\b/i.test(text);
  return {
    ...(options.length ? { options } : { lazyOptions: true }),
    ...(isPlaceholder ? {} : { currentValue: text }),
  };
}
