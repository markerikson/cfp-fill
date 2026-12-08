import { closestOption } from "../match/rules";
import { cleanText, labelFor } from "../scan/generic";
import { REF_ATTR, type FieldKind } from "../scan/types";
import { safeClick } from "./safeClick";

export interface FillInstruction {
  ref: string;
  kind: FieldKind;
  value: string;
  maxLength?: number;
}

export interface FillResult {
  ref: string;
  ok: boolean;
  /** Re-read after filling: does the page now hold the value? */
  verified: boolean;
  message?: string;
}

const HIGHLIGHT_ATTR = "data-cfp-filled";
const COUNTER_CLASS = "cfp-fill-counter";

function byRef(doc: Document, ref: string): Element[] {
  return Array.from(doc.querySelectorAll(`[${REF_ATTR}="${ref}"]`));
}

function nextFrame(doc: Document): Promise<void> {
  const view = doc.defaultView;
  return new Promise((resolve) => {
    if (view?.requestAnimationFrame) view.requestAnimationFrame(() => resolve());
    else resolve();
  });
}

/**
 * Sets the value through the prototype setter so React's value tracker sees
 * a change, then fires bubbling input and change events.
 */
export function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const view = element.ownerDocument.defaultView!;
  const proto =
    element.tagName === "TEXTAREA" ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(element, value);
  else element.value = value;
  element.dispatchEvent(new view.Event("input", { bubbles: true }));
  element.dispatchEvent(new view.Event("change", { bubbles: true }));
}

function fillText(element: Element, value: string): FillResult["verified"] {
  const input = element as HTMLInputElement | HTMLTextAreaElement;
  setNativeValue(input, value);
  return input.value === value;
}

function fillSelect(element: HTMLSelectElement, value: string): boolean {
  const option = Array.from(element.options).find(
    (o) => cleanText(o.textContent) === value || o.value === value,
  );
  if (!option) throw new Error(`No option "${value}"`);
  const view = element.ownerDocument.defaultView!;
  const setter = Object.getOwnPropertyDescriptor(view.HTMLSelectElement.prototype, "value")?.set;
  if (setter) setter.call(element, option.value);
  else element.value = option.value;
  element.dispatchEvent(new view.Event("input", { bubbles: true }));
  element.dispatchEvent(new view.Event("change", { bubbles: true }));
  return element.value === option.value;
}

function nativeOptionLabel(input: HTMLInputElement): string {
  return labelFor(input) || input.value;
}

function fillNativeChoices(elements: Element[], values: string[], kind: "radio" | "checkbox"): boolean {
  const inputs = elements.filter(
    (el): el is HTMLInputElement => el.tagName === "INPUT" && el.getAttribute("type") === kind,
  );
  for (const value of values) {
    const input = inputs.find((i) => nativeOptionLabel(i) === value || i.value === value);
    if (!input) throw new Error(`No option "${value}"`);
    if (!input.checked) safeClick(input);
  }
  return values.every((value) =>
    inputs.some((i) => (nativeOptionLabel(i) === value || i.value === value) && i.checked),
  );
}

function ariaOptionValue(option: Element): string {
  return (
    option.getAttribute("data-value") ??
    option.getAttribute("data-answer-value") ??
    (cleanText(option.getAttribute("aria-label")) || cleanText(option.textContent))
  );
}

function fillAriaChoices(container: Element, values: string[], role: "radio" | "checkbox"): boolean {
  const options = Array.from(container.querySelectorAll(`[role=${role}]`));
  for (const value of values) {
    const option = options.find((o) => ariaOptionValue(o) === value);
    if (!option) throw new Error(`No option "${value}"`);
    if (option.getAttribute("aria-checked") !== "true") safeClick(option);
  }
  return values.every((value) =>
    options.some((o) => ariaOptionValue(o) === value && o.getAttribute("aria-checked") === "true"),
  );
}

async function fillListbox(listbox: Element, value: string): Promise<boolean> {
  const doc = listbox.ownerDocument;
  safeClick(listbox);
  await nextFrame(doc);
  const candidates = [
    ...Array.from(listbox.querySelectorAll("[role=option]")),
    ...Array.from(doc.querySelectorAll("[role=presentation] [role=option], [role=listbox] [role=option]")),
  ];
  const option = candidates.find(
    (o) => ariaOptionValue(o) === value && (o as HTMLElement).offsetParent !== null,
  ) ?? candidates.find((o) => ariaOptionValue(o) === value);
  if (!option) throw new Error(`No option "${value}"`);
  safeClick(option);
  await nextFrame(doc);
  const selected = listbox.querySelector("[role=option][aria-selected=true]");
  return selected ? ariaOptionValue(selected) === value : true;
}

function wait(doc: Document, ms: number): Promise<void> {
  const view = doc.defaultView;
  return new Promise((resolve) => (view ? view.setTimeout(resolve, ms) : resolve()));
}

const POLL_MS = 50;
const POLL_TRIES = 30;

/** The open listbox for a combobox: its aria-controls target, else the last visible listbox on the page. */
function openOptions(combobox: Element): Element[] {
  const doc = combobox.ownerDocument;
  const controls = combobox.getAttribute("aria-controls");
  const controlled = controls ? doc.getElementById(controls) : null;
  const listboxes = controlled
    ? [controlled]
    : Array.from(doc.querySelectorAll("[role=listbox]")).filter(
        (listbox) => !listbox.contains(combobox) && !listbox.closest("[aria-hidden='true']"),
      );
  const listbox = listboxes[listboxes.length - 1];
  return listbox ? Array.from(listbox.querySelectorAll("[role=option]")) : [];
}

async function waitForOptions(combobox: Element): Promise<Element[]> {
  const doc = combobox.ownerDocument;
  for (let tries = 0; tries < POLL_TRIES; tries++) {
    const options = openOptions(combobox);
    if (options.length) return options;
    await wait(doc, POLL_MS);
  }
  return [];
}

function optionText(option: Element): string {
  return cleanText(option.getAttribute("aria-label")) || cleanText(option.textContent);
}

/** Clicks the option closest to `value` among the open options. Returns the picked label. */
function pickClosest(options: Element[], value: string): string | undefined {
  const labels = options.map(optionText);
  const picked = closestOption(value, labels);
  if (picked === undefined) return undefined;
  safeClick(options[labels.indexOf(picked)]!);
  return picked;
}

/** A custom dropdown: open it, wait for its options, click the closest one. */
async function fillCombobox(combobox: Element, value: string): Promise<{ verified: boolean; message?: string }> {
  const doc = combobox.ownerDocument;
  if (combobox.getAttribute("aria-expanded") !== "true") safeClick(combobox);
  const options = await waitForOptions(combobox);
  if (!options.length) throw new Error("The dropdown showed no options; pick one yourself");
  const picked = pickClosest(options, value);
  if (picked === undefined) {
    throw new Error(`No option close to "${value}"; pick one yourself`);
  }
  await wait(doc, POLL_MS);
  const verified = cleanText(combobox.textContent).includes(picked);
  return { verified, ...(picked !== value ? { message: `Picked "${picked}"` } : {}) };
}

/** A text input with a suggestion list: type the value, then click the closest suggestion. */
async function fillTypeahead(input: HTMLInputElement, value: string): Promise<{ verified: boolean; message: string }> {
  setNativeValue(input, value);
  const options = await waitForOptions(input);
  const picked = options.length ? pickClosest(options, value) : undefined;
  if (picked === undefined) {
    return { verified: false, message: "Typed the value; pick a suggestion yourself" };
  }
  return { verified: true, message: `Picked suggestion "${picked}"` };
}

function isTypeahead(element: Element): element is HTMLInputElement {
  return element.tagName === "INPUT" && element.getAttribute("role") === "combobox";
}

function fillContentEditable(element: HTMLElement, value: string): boolean {
  const doc = element.ownerDocument;
  element.focus();
  const selection = doc.getSelection();
  if (selection) {
    const range = doc.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  const inserted = typeof doc.execCommand === "function" && doc.execCommand("insertText", false, value);
  if (!inserted) element.textContent = value;
  return cleanText(element.textContent) === cleanText(value);
}

export function highlight(element: Element, instruction: FillInstruction, ok: boolean): void {
  const target = element as HTMLElement;
  target.setAttribute(HIGHLIGHT_ATTR, ok ? "ok" : "check");
  target.style.outline = ok ? "2px solid #2e8b57" : "2px solid #d97706";
  target.style.outlineOffset = "2px";
  if (!instruction.maxLength) return;
  const doc = element.ownerDocument;
  const counter = doc.createElement("div");
  counter.className = COUNTER_CLASS;
  counter.setAttribute(REF_ATTR + "-counter", instruction.ref);
  const length = instruction.value.length;
  counter.textContent = `${length} / ${instruction.maxLength}`;
  const rect = target.getBoundingClientRect();
  const view = doc.defaultView;
  Object.assign(counter.style, {
    position: "absolute",
    top: `${rect.bottom + (view?.scrollY ?? 0) + 2}px`,
    left: `${rect.right + (view?.scrollX ?? 0) - 90}px`,
    width: "88px",
    textAlign: "right",
    font: "12px sans-serif",
    color: length > instruction.maxLength ? "#b91c1c" : "#2e8b57",
    pointerEvents: "none",
    zIndex: "2147483647",
  });
  doc.body.appendChild(counter);
}

export function clearHighlights(doc: Document): void {
  doc.querySelectorAll(`[${HIGHLIGHT_ATTR}]`).forEach((el) => {
    el.removeAttribute(HIGHLIGHT_ATTR);
    (el as HTMLElement).style.outline = "";
    (el as HTMLElement).style.outlineOffset = "";
  });
  doc.querySelectorAll(`.${COUNTER_CLASS}`).forEach((el) => el.remove());
}

export async function fillOne(doc: Document, instruction: FillInstruction): Promise<FillResult> {
  const { ref, kind, value } = instruction;
  const elements = byRef(doc, ref);
  const element = elements[0];
  if (!element) return { ref, ok: false, verified: false, message: "Field is gone; scan again" };
  try {
    let verified: boolean;
    let message: string | undefined;
    switch (kind) {
      case "text":
      case "textarea":
      case "email":
      case "url":
        if (isTypeahead(element)) {
          ({ verified, message } = await fillTypeahead(element, value));
        } else {
          verified = fillText(element, value);
        }
        break;
      case "date":
        if (element.tagName === "INPUT" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
          throw new Error("Dates must be YYYY-MM-DD");
        }
        verified = fillText(element, value);
        break;
      case "select":
        if (element.tagName === "SELECT") verified = fillSelect(element as HTMLSelectElement, value);
        else if (element.getAttribute("role") === "combobox") ({ verified, message } = await fillCombobox(element, value));
        else verified = await fillListbox(element, value);
        break;
      case "radio":
      case "checkbox": {
        const values = kind === "radio" ? [value] : value.split(/\s*,\s*/).filter(Boolean);
        verified =
          element.tagName === "INPUT"
            ? fillNativeChoices(elements, values, kind)
            : fillAriaChoices(element, values, kind);
        break;
      }
      case "contenteditable":
        verified = fillContentEditable(element as HTMLElement, value);
        message = "Rich text editor; check the formatting";
        break;
      case "file":
        throw new Error("File inputs are never filled");
    }
    const ok = verified;
    highlight(element, instruction, ok && !message);
    return {
      ref,
      ok: true,
      verified,
      ...(message ? { message } : verified ? {} : { message: "Value did not stick; check this field" }),
    };
  } catch (error) {
    highlight(element, instruction, false);
    return { ref, ok: false, verified: false, message: (error as Error).message };
  }
}

export async function fillAll(doc: Document, instructions: FillInstruction[]): Promise<FillResult[]> {
  clearHighlights(doc);
  const results: FillResult[] = [];
  for (const instruction of instructions) results.push(await fillOne(doc, instruction));
  return results;
}
