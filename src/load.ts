import type { CfpData, Person, SourceInfo, Talk, TextField, Variant } from "./schema";

export interface TextStats {
  chars: number;
  words: number;
  sentences: number;
}

export interface LoadedVariant extends Variant {
  /** Address suffix: name lowercased, spaces replaced with `-`. */
  key: string;
  isDefault: boolean;
  stats: TextStats;
}

export interface LoadedTextField extends TextField {
  variants: LoadedVariant[];
}

export interface LoadedProfile {
  source?: SourceInfo;
  contact: Record<string, string>;
  headshots: Record<string, string>;
  links: Record<string, string>;
  fields: Record<string, LoadedTextField>;
}

export interface LoadedTalk extends Omit<Talk, "fields" | "status"> {
  status: "active" | "retired";
  fields: Record<string, LoadedTextField>;
}

export interface LoadedCfpData extends Omit<CfpData, "profile" | "talks"> {
  profile: LoadedProfile;
  talks: LoadedTalk[];
}

export type LoadResult =
  | { ok: true; data: LoadedCfpData; warnings: string[] }
  | { ok: false; errors: string[] };

export function variantKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
}

const ABBREVIATIONS = /\b(e\.g|i\.e|etc|vs|mr|mrs|ms|dr|jr|sr|st)\./gi;

export function textStats(text: string): TextStats {
  const trimmed = text.trim();
  if (!trimmed) return { chars: 0, words: 0, sentences: 0 };
  const words = trimmed.split(/\s+/).length;
  const withoutAbbrev = trimmed.replace(ABBREVIATIONS, "$1");
  // A sentence ends at . ! or ? followed by the end of the text or by a word
  // that starts with a capital or digit, so "Example Inc. on tools" is one sentence.
  const enders =
    withoutAbbrev.match(/[.!?]+["')\]]*(?=\s+["'(\[]?[\p{Lu}\d]|\s*$)/gu)?.length ?? 0;
  const endsWithPunctuation = /[.!?]["')\]]*\s*$/.test(withoutAbbrev);
  return {
    chars: text.length,
    words,
    sentences: enders + (endsWithPunctuation ? 0 : 1),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringRecord(
  value: unknown,
  path: string,
  errors: string[],
  warnings: string[],
): Record<string, string> {
  if (value === undefined) return {};
  if (!isRecord(value)) {
    errors.push(`${path} must be an object of strings`);
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") result[key] = entry;
    else if (typeof entry === "number" || typeof entry === "boolean") result[key] = String(entry);
    else warnings.push(`${path}.${key} is not a string; skipped`);
  }
  return result;
}

function sourceInfo(value: unknown): SourceInfo | undefined {
  if (!isRecord(value)) return undefined;
  const info: SourceInfo = {};
  if (typeof value.id === "string") info.id = value.id;
  if (typeof value.title === "string") info.title = value.title;
  if (typeof value.updatedAt === "string") info.updatedAt = value.updatedAt;
  return info;
}

function loadTextField(
  value: unknown,
  path: string,
  errors: string[],
  warnings: string[],
): LoadedTextField | undefined {
  if (!isRecord(value) || !Array.isArray(value.variants)) {
    errors.push(`${path} must be an object with a variants array`);
    return undefined;
  }
  const variants: LoadedVariant[] = [];
  value.variants.forEach((raw, index) => {
    const variantPath = `${path}.variants[${index}]`;
    if (!isRecord(raw) || typeof raw.text !== "string") {
      errors.push(`${variantPath} must have a text string`);
      return;
    }
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name : "default";
    const person: Person | undefined =
      raw.person === "first" || raw.person === "third" ? raw.person : undefined;
    if (raw.person !== undefined && person === undefined) {
      warnings.push(`${variantPath}.person must be "first" or "third"; ignored`);
    }
    variants.push({
      name,
      key: variantKey(name),
      isDefault: raw.isDefault === true,
      ...(person ? { person } : {}),
      text: raw.text,
      ...(typeof raw.markdown === "string" ? { markdown: raw.markdown } : {}),
      stats: textStats(raw.text),
    });
  });
  if (variants.length === 0) {
    warnings.push(`${path} has no variants`);
    return undefined;
  }
  const defaults = variants.filter((v) => v.isDefault);
  if (defaults.length === 0) variants[0]!.isDefault = true;
  if (defaults.length > 1) {
    warnings.push(`${path} has several default variants; using the first`);
    defaults.slice(1).forEach((v) => (v.isDefault = false));
  }
  const keys = new Set<string>();
  for (const variant of variants) {
    if (keys.has(variant.key)) warnings.push(`${path} has two variants named "${variant.key}"`);
    keys.add(variant.key);
  }
  return {
    ...(typeof value.label === "string" ? { label: value.label } : {}),
    variants,
  };
}

function loadTextFields(
  value: unknown,
  path: string,
  errors: string[],
  warnings: string[],
): Record<string, LoadedTextField> {
  if (value === undefined) return {};
  if (!isRecord(value)) {
    errors.push(`${path} must be an object`);
    return {};
  }
  const result: Record<string, LoadedTextField> = {};
  for (const [key, entry] of Object.entries(value)) {
    const field = loadTextField(entry, `${path}.${key}`, errors, warnings);
    if (field) result[key] = field;
  }
  return result;
}

export function loadCfpData(input: unknown): LoadResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Data must be a JSON object"] };
  if (input.schemaVersion !== 1) {
    return {
      ok: false,
      errors: [`Unsupported schemaVersion ${JSON.stringify(input.schemaVersion)}; expected 1`],
    };
  }
  if (!isRecord(input.profile)) errors.push("profile must be an object");
  if (!Array.isArray(input.talks)) errors.push("talks must be an array");
  if (errors.length) return { ok: false, errors };

  const rawProfile = input.profile as Record<string, unknown>;
  const profileSource = sourceInfo(rawProfile.source);
  const profile: LoadedProfile = {
    ...(profileSource ? { source: profileSource } : {}),
    contact: stringRecord(rawProfile.contact, "profile.contact", errors, warnings),
    headshots: stringRecord(rawProfile.headshots, "profile.headshots", errors, warnings),
    links: stringRecord(rawProfile.links, "profile.links", errors, warnings),
    fields: loadTextFields(rawProfile.fields, "profile.fields", errors, warnings),
  };

  const talks: LoadedTalk[] = [];
  const ids = new Set<string>();
  (input.talks as unknown[]).forEach((raw, index) => {
    const path = `talks[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${path} must be an object`);
      return;
    }
    if (typeof raw.id !== "string" || !raw.id) {
      errors.push(`${path}.id must be a non-empty string`);
      return;
    }
    if (ids.has(raw.id)) errors.push(`${path}.id "${raw.id}" is used twice`);
    ids.add(raw.id);
    if (typeof raw.title !== "string") errors.push(`${path}.title must be a string`);
    let status: "active" | "retired" = "active";
    if (raw.status === "retired") status = "retired";
    else if (raw.status !== undefined && raw.status !== "active") {
      warnings.push(`${path}.status must be "active" or "retired"; using active`);
    }
    const source = sourceInfo(raw.source);
    talks.push({
      ...(source ? { source } : {}),
      id: raw.id,
      status,
      title: typeof raw.title === "string" ? raw.title : "",
      meta: stringRecord(raw.meta, `${path}.meta`, errors, warnings),
      fields: loadTextFields(raw.fields, `${path}.fields`, errors, warnings),
    });
  });

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    warnings,
    data: {
      schemaVersion: 1,
      generatedAt: typeof input.generatedAt === "string" ? input.generatedAt : "",
      profile,
      talks,
    },
  };
}

export function loadCfpJson(text: string): LoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, errors: [`Invalid JSON: ${(error as Error).message}`] };
  }
  return loadCfpData(parsed);
}
