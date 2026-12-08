import { cleanText, tidyLabel } from "./generic";
import type { ScanContext } from "./generic";
import { REF_ATTR, type FieldKind, type FormField } from "./types";

export interface GoogleQuestion {
  itemId: number;
  title: string;
  description?: string;
  typeCode: number;
  entryId?: number;
  options: string[];
  required: boolean;
  maxLength?: number;
}

export const GOOGLE_TYPE_KIND: Record<number, FieldKind | undefined> = {
  0: "text",
  1: "textarea",
  2: "radio",
  3: "select",
  4: "checkbox",
  9: "date",
  13: "file",
};

export function isGoogleForm(doc: Document): boolean {
  const url = doc.location?.href ?? "";
  if (/^https:\/\/docs\.google\.com\/forms\//.test(url)) return true;
  return findLoadDataText(doc) !== undefined;
}

function findLoadDataText(doc: Document): string | undefined {
  for (const script of Array.from(doc.querySelectorAll("script"))) {
    const text = script.textContent ?? "";
    if (text.includes("FB_PUBLIC_LOAD_DATA_")) return text;
  }
  return undefined;
}

export function extractLoadData(scriptText: string): unknown {
  const match = scriptText.match(/FB_PUBLIC_LOAD_DATA_\s*=\s*([\s\S]*?);?\s*$/);
  if (!match) return undefined;
  try {
    return JSON.parse(match[1]!.trim().replace(/;$/, ""));
  } catch {
    return undefined;
  }
}

/**
 * Character limits from "response validation". The slot layout is not
 * documented; a length rule has been seen as `[6, 202, ["500"]]`, where 202 is
 * "maximum character count". Anything unrecognized is ignored.
 */
function maxLengthFromValidation(slot: unknown): number | undefined {
  if (!Array.isArray(slot)) return undefined;
  for (const rule of slot) {
    if (Array.isArray(rule) && rule[0] === 6 && rule[1] === 202 && Array.isArray(rule[2])) {
      const limit = Number(rule[2][0]);
      if (Number.isFinite(limit) && limit > 0) return limit;
    }
  }
  return undefined;
}

/** `data[1][1]` is the question list: `[itemId, title, description, typeCode, [[entryId, options, required, ...]]]`. */
export function parseGoogleQuestions(data: unknown): GoogleQuestion[] {
  if (!Array.isArray(data) || !Array.isArray(data[1]) || !Array.isArray(data[1][1])) return [];
  const questions: GoogleQuestion[] = [];
  for (const raw of data[1][1] as unknown[]) {
    if (!Array.isArray(raw) || typeof raw[0] !== "number") continue;
    const entry = Array.isArray(raw[4]) && Array.isArray(raw[4][0]) ? (raw[4][0] as unknown[]) : [];
    const options = Array.isArray(entry[1])
      ? (entry[1] as unknown[])
          .map((option) => (Array.isArray(option) ? option[0] : undefined))
          .filter((label): label is string => typeof label === "string" && label !== "")
      : [];
    const maxLength = maxLengthFromValidation(entry[4]);
    questions.push({
      itemId: raw[0],
      title: typeof raw[1] === "string" ? raw[1] : "",
      ...(typeof raw[2] === "string" && raw[2] ? { description: raw[2] } : {}),
      typeCode: typeof raw[3] === "number" ? raw[3] : -1,
      ...(typeof entry[0] === "number" ? { entryId: entry[0] } : {}),
      options,
      required: entry[2] === 1 || entry[2] === true,
      ...(maxLength ? { maxLength } : {}),
    });
  }
  return questions;
}

export function readGoogleQuestions(doc: Document): GoogleQuestion[] {
  const text = findLoadDataText(doc);
  return text ? parseGoogleQuestions(extractLoadData(text)) : [];
}

function itemIdOf(listItem: Element): number | undefined {
  const params = listItem.querySelector("[data-params]")?.getAttribute("data-params");
  const match = params?.match(/^%\.@\.\[(\d+),/);
  return match ? Number(match[1]) : undefined;
}

function headingText(listItem: Element): string {
  const heading = listItem.querySelector("[role=heading]");
  if (!heading) return "";
  const title = heading.querySelector(".M7eMe");
  if (title) return cleanText(title.textContent);
  return cleanText(heading.textContent).replace(/\s*\*$/, "");
}

interface Control {
  element: Element;
  kind: FieldKind;
  options?: string[];
  currentValue?: string;
}

function findControl(listItem: Element): Control | undefined {
  const radioGroup = listItem.querySelector("[role=radiogroup]");
  if (radioGroup) {
    const radios = Array.from(radioGroup.querySelectorAll("[role=radio]"));
    const checked = radios.find((r) => r.getAttribute("aria-checked") === "true");
    return {
      element: radioGroup,
      kind: "radio",
      options: radios.map((r) => r.getAttribute("data-value") ?? cleanText(r.getAttribute("aria-label"))),
      ...(checked ? { currentValue: checked.getAttribute("data-value") ?? "" } : {}),
    };
  }
  const checkboxes = Array.from(listItem.querySelectorAll("[role=checkbox]"));
  if (checkboxes.length) {
    const group = checkboxes[0]!.closest("[role=list], [role=group]") ?? listItem;
    const checked = checkboxes.filter((c) => c.getAttribute("aria-checked") === "true");
    return {
      element: group === listItem ? checkboxes[0]!.parentElement ?? listItem : group,
      kind: "checkbox",
      options: checkboxes.map(
        (c) => c.getAttribute("data-answer-value") ?? cleanText(c.getAttribute("aria-label")),
      ),
      ...(checked.length
        ? { currentValue: checked.map((c) => c.getAttribute("data-answer-value") ?? "").join(", ") }
        : {}),
    };
  }
  const listbox = listItem.querySelector("[role=listbox]");
  if (listbox) {
    const options = Array.from(listbox.querySelectorAll("[role=option]"))
      .map((o) => o.getAttribute("data-value") ?? "")
      .filter((value) => value !== "");
    const selected = listbox.querySelector("[role=option][aria-selected=true]");
    const value = selected?.getAttribute("data-value");
    return {
      element: listbox,
      kind: "select",
      options,
      ...(value ? { currentValue: value } : {}),
    };
  }
  const textarea = listItem.querySelector("textarea");
  if (textarea) {
    return {
      element: textarea,
      kind: "textarea",
      ...(textarea.value ? { currentValue: textarea.value } : {}),
    };
  }
  const input = listItem.querySelector<HTMLInputElement>(
    "input:not([type=hidden]):not([type=submit]):not([type=button])",
  );
  if (input) {
    const type = (input.getAttribute("type") ?? "text").toLowerCase();
    const kind: FieldKind =
      type === "email" ? "email" : type === "url" ? "url" : type === "date" ? "date" : "text";
    return { element: input, kind, ...(input.value ? { currentValue: input.value } : {}) };
  }
  return undefined;
}

/** Scans a Google Forms page. Inputs in a saved copy are disabled until Google's script runs, so disabled is not skipped here. */
export function scanGoogleForm(doc: Document, ctx: ScanContext): FormField[] {
  const questions = new Map(readGoogleQuestions(doc).map((q) => [q.itemId, q]));
  const fields: FormField[] = [];
  for (const listItem of Array.from(doc.querySelectorAll("[role=list] > [role=listitem]"))) {
    const itemId = itemIdOf(listItem);
    const question = itemId !== undefined ? questions.get(itemId) : undefined;
    if (question?.typeCode === 8) continue;
    const [firstLine = "", ...moreLines] = (question?.title || headingText(listItem)).trim().split(/\n+/);
    const label = tidyLabel(cleanText(firstLine));
    if (!label) continue;
    const titleExtra = cleanText(moreLines.join(" "));
    const control = findControl(listItem);
    const kind = question ? GOOGLE_TYPE_KIND[question.typeCode] : control?.kind;

    if (!control) {
      if (kind !== "file") continue;
      const ref = ctx.nextRef();
      listItem.setAttribute(REF_ATTR, ref);
      fields.push({ ref, label, kind: "file", required: question?.required ?? false });
      continue;
    }

    const ref = ctx.nextRef();
    control.element.setAttribute(REF_ATTR, ref);
    const description =
      [
        titleExtra,
        question?.description ||
          cleanText(listItem.querySelector("[role=heading] + div, .gubaDc")?.textContent),
      ]
        .filter(Boolean)
        .join(" ") || undefined;
    const options = question?.options.length ? question.options : control.options;
    const field: FormField = {
      ref,
      label,
      kind: control.kind,
      required:
        question?.required ??
        (control.element.hasAttribute("required") ||
          control.element.getAttribute("aria-required") === "true" ||
          !!listItem.querySelector("[aria-label='Required question']")),
    };
    if (description) field.description = description;
    if (options?.length) field.options = options;
    if (question?.maxLength) field.maxLength = question.maxLength;
    if (control.currentValue) field.currentValue = control.currentValue;
    fields.push(field);
  }
  return fields;
}
