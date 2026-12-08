import {
  findVariant,
  isComposite,
  parseAddress,
  resolveAddress,
  resolvePlainValue,
  resolveTextField,
  type Address,
  type DataContext,
} from "../address";
import type { FormField } from "../scan/types";
import { CHOICE_KINDS } from "../scan/types";
import { closestOption, isYesNo, matchRule, RULES, type Rule } from "./rules";
import { chooseVariant } from "./variants";

export interface ScannedField extends FormField {
  frameId: number;
}

export type RowSource = "rule" | "saved" | "manual" | "none";

export interface PlanRow {
  frameId: number;
  ref: string;
  /** Data address, with `#variant` for text fields. Absent for literal values and empty rows. */
  address?: Address;
  /** A fixed value typed or saved by the user. */
  literal?: string;
  /** The text that Fill will write (or the option it will pick). */
  value?: string;
  source: RowSource;
  ruleId?: string;
  reason?: string;
  flags: string[];
}

export interface SavedMapping {
  address?: Address;
  literal?: string;
}

/** Looks up a saved mapping for a field. */
export type MappingLookup = (field: FormField) => SavedMapping | undefined;

export function rowKey(row: { frameId: number; ref: string }): string {
  return `${row.frameId}:${row.ref}`;
}

function valueForChoice(field: FormField, raw: string): { value?: string; reason?: string; flags: string[] } {
  if (field.lazyOptions && !field.options?.length) {
    return { value: raw, reason: "closest option is picked when the dropdown opens", flags: [] };
  }
  const option = closestOption(raw, field.options ?? []);
  if (option) return { value: option, flags: [] };
  return { flags: [`No option matches "${raw}"`] };
}

/** Resolves an address (or literal) to the value for a field, choosing a variant when none is given. */
export function rowFor(
  field: ScannedField,
  target: { address?: Address; literal?: string },
  ctx: DataContext,
  source: RowSource,
  extra: { ruleId?: string } = {},
): PlanRow {
  const base: PlanRow = { frameId: field.frameId, ref: field.ref, source, flags: [], ...extra };
  if (target.literal !== undefined) {
    if (CHOICE_KINDS.has(field.kind)) {
      const choice = valueForChoice(field, target.literal);
      return { ...base, literal: target.literal, ...choice, flags: choice.flags };
    }
    return { ...base, literal: target.literal, value: target.literal };
  }
  const address = target.address;
  if (!address) return { ...base, source: "none" };

  if (isComposite(address)) {
    const resolved = resolveAddress(address, ctx);
    if (!resolved) return { ...base, address, flags: [`No data for ${address}`] };
    return withLengthCheck(field, { ...base, address, value: resolved.text, reason: "default variants, joined" });
  }

  const { base: path, variant: variantKey } = parseAddress(address);
  const textField = resolveTextField(path, ctx);
  if (textField) {
    if (variantKey !== undefined) {
      const variant = findVariant(textField, variantKey);
      if (!variant) return { ...base, address, flags: [`No variant "${variantKey}" in ${path}`] };
      return withLengthCheck(field, { ...base, address, value: variant.text, reason: "chosen variant" });
    }
    const choice = chooseVariant(field, textField);
    return withLengthCheck(field, {
      ...base,
      address: `${path}#${choice.variant.key}`,
      value: choice.variant.text,
      reason: choice.reason,
      flags: choice.flags,
    });
  }

  const plain = resolvePlainValue(path, ctx);
  if (plain === undefined || plain === "") return { ...base, address, flags: [`No data for ${path}`] };
  if (CHOICE_KINDS.has(field.kind)) {
    const choice = valueForChoice(field, plain);
    return { ...base, address, ...choice, flags: choice.flags };
  }
  return withLengthCheck(field, { ...base, address, value: plain });
}

function withLengthCheck(field: FormField, row: PlanRow): PlanRow {
  if (field.maxLength && row.value && row.value.length > field.maxLength) {
    const message = `${row.value.length} characters; the field allows ${field.maxLength}`;
    if (!row.flags.some((flag) => flag.includes(String(field.maxLength)))) {
      return { ...row, flags: [...row.flags, message] };
    }
  }
  return row;
}

export interface AttentionItem {
  frameId: number;
  ref: string;
  label: string;
  reason: string;
}

export interface Plan {
  rows: PlanRow[];
  attention: AttentionItem[];
}

export function buildPlan(
  fields: ScannedField[],
  ctx: DataContext,
  options: { lookup?: MappingLookup; rules?: Rule[] } = {},
): Plan {
  const rules = options.rules ?? RULES;
  const rows: PlanRow[] = [];
  const attention: AttentionItem[] = [];
  const attend = (field: ScannedField, reason: string) =>
    attention.push({ frameId: field.frameId, ref: field.ref, label: field.label, reason });

  const matches = fields.map((field) =>
    isYesNo(field) || field.kind === "file" ? undefined : matchRule(field, rules),
  );
  // A form with a separate surname field wants only the first name in its "Name" field.
  const surnameFrames = new Set(
    fields.filter((_, index) => matches[index]?.rule.id === "last-name").map((field) => field.frameId),
  );
  const firstName = rules.find((rule) => rule.id === "first-name");

  fields.forEach((field, index) => {
    const empty: PlanRow = { frameId: field.frameId, ref: field.ref, source: "none", flags: [] };
    if (field.kind === "file") {
      rows.push(empty);
      attend(field, "File upload; attach it yourself");
      return;
    }
    const saved = options.lookup?.(field);
    if (saved) {
      const row = rowFor(field, saved, ctx, "saved");
      rows.push(row);
      if (row.value === undefined) attend(field, row.flags[0] ?? "Saved mapping has no value");
      return;
    }
    let rule = matches[index]?.rule;
    if (rule?.id === "name" && firstName && surnameFrames.has(field.frameId)) rule = firstName;
    if (rule) {
      let row = rowFor(field, { address: rule.target }, ctx, "rule", { ruleId: rule.id });
      if (row.value === undefined && rule.fallback) {
        const fallback = rowFor(field, { address: rule.fallback }, ctx, "rule", { ruleId: rule.id });
        if (fallback.value !== undefined) row = fallback;
      }
      if (row.value === undefined) {
        rows.push({ ...empty, flags: row.flags });
        attend(field, row.flags[0] ?? `No data for ${rule.target}`);
      } else {
        rows.push(row);
        if (row.flags.length) attend(field, row.flags.join("; "));
      }
      return;
    }
    rows.push(empty);
    if (isYesNo(field)) attend(field, "Yes/No question; answer it yourself");
    else if (CHOICE_KINDS.has(field.kind) || field.kind === "date") attend(field, "No rule for this choice");
    else attend(field, "No rule matched; probably event-specific");
  });
  return { rows, attention };
}

export interface PlanProblem {
  frameId: number;
  ref: string;
  problem: string;
}

/**
 * Checks a plan before Fill: every row points at a scanned field, choice
 * values are real options, file inputs are never filled, and lengths fit.
 * Errors block a row; warnings are shown but allowed.
 */
export function validatePlan(
  rows: PlanRow[],
  fields: ScannedField[],
): { errors: PlanProblem[]; warnings: PlanProblem[] } {
  const byKey = new Map(fields.map((field) => [rowKey(field), field]));
  const errors: PlanProblem[] = [];
  const warnings: PlanProblem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.value === undefined) continue;
    const key = rowKey(row);
    const problem = (message: string) => ({ frameId: row.frameId, ref: row.ref, problem: message });
    if (seen.has(key)) {
      errors.push(problem("Two rows fill the same field"));
      continue;
    }
    seen.add(key);
    const field = byKey.get(key);
    if (!field) {
      errors.push(problem("No such field on the page"));
      continue;
    }
    if (field.kind === "file") {
      errors.push(problem("File inputs are never filled"));
      continue;
    }
    if (CHOICE_KINDS.has(field.kind) && field.kind !== "checkbox") {
      if (field.lazyOptions && !field.options?.length) continue;
      if (!(field.options ?? []).includes(row.value)) errors.push(problem(`"${row.value}" is not an option`));
      continue;
    }
    if (field.kind === "checkbox") {
      const wanted = row.value.split(/\s*,\s*/);
      const missing = wanted.filter((value) => !(field.options ?? []).includes(value));
      if (missing.length) errors.push(problem(`Not options: ${missing.join(", ")}`));
      continue;
    }
    if (field.maxLength && row.value.length > field.maxLength) {
      warnings.push(problem(`${row.value.length} characters; the field allows ${field.maxLength}`));
    }
  }
  return { errors, warnings };
}
