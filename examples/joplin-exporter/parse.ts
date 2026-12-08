import type { CfpData, Person, Profile, SourceInfo, Talk, TextField, Variant } from "../../src/schema";

export interface SourceNote {
  id: string;
  title: string;
  body: string;
  updated_time?: number;
}

export type IssueLevel = "error" | "warning";

export interface Issue {
  level: IssueLevel;
  note?: string;
  message: string;
}

export interface RawVariant {
  name: string;
  person?: Person;
  markdown: string;
}

export interface RawField {
  key: string;
  label: string;
  /** Text between the H2 and the first H3 */
  intro: string;
  hasH3: boolean;
  variants: RawVariant[];
}

export const KEY_VALUE_FIELDS = new Set(["meta", "contact", "headshots", "links"]);
export const PRIVATE_FIELDS = new Set(["references", "private_notes"]);
export const KNOWN_CONTACT_KEYS = new Set(["name", "email", "company", "role", "location", "country", "pronouns", "gender", "phone", "diet", "tshirt"]);
export const MAX_VARIANT_CHARS = 5000;
export const DEFAULT_TALK_LEVEL = "Intermediate";
export const DEFAULT_TALK_FORMAT = "Talk";
export const DEFAULT_TALK_LANGUAGE = "English";

const TALK_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RULE_LINE = /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const FENCE_LINE = /^ {0,3}(```|~~~)/;
const PERSON_SUFFIX = /\s*\((first|third) person\)\s*$/i;

export function fieldKey(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function splitPersonSuffix(heading: string): { name: string; person?: Person } {
  const match = heading.match(PERSON_SUFFIX);
  if (!match) return { name: heading.trim() };
  return {
    name: heading.slice(0, match.index).trim(),
    person: match[1].toLowerCase() as Person,
  };
}

function trimBlankLines(lines: string[]): string {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") start++;
  while (end > start && lines[end - 1].trim() === "") end--;
  return lines.slice(start, end).join("\n");
}

/** Splits a note body into H2 fields and H3 variants. Reports layout errors. */
export function parseSections(body: string, note?: string): { fields: RawField[]; issues: Issue[] } {
  const issues: Issue[] = [];
  const fields: RawField[] = [];
  const lines = body.replace(/\r\n?/g, "\n").split("\n");

  let field: RawField | undefined;
  let buffer: string[] = [];
  let variantHeading: { name: string; person?: Person } | undefined;
  let preamble: string[] = [];
  let inFence = false;
  let inPrivateField = false;

  const flush = () => {
    if (!field) return;
    const text = trimBlankLines(buffer);
    if (variantHeading) {
      field.variants.push({ ...variantHeading, markdown: text });
    } else {
      field.intro = text;
    }
    buffer = [];
  };

  for (const line of lines) {
    if (FENCE_LINE.test(line)) inFence = !inFence;
    const heading = inFence ? null : line.match(/^(#{1,3})\s+(.*?)\s*#*\s*$/);

    if (heading && heading[1] === "##") {
      flush();
      const key = fieldKey(heading[2]);
      variantHeading = undefined;
      inPrivateField = PRIVATE_FIELDS.has(key);
      field = inPrivateField ? undefined : { key, label: heading[2], intro: "", hasH3: false, variants: [] };
      if (field) fields.push(field);
      continue;
    }
    if (inPrivateField) continue;
    if (heading && heading[1] === "###") {
      if (!field) {
        issues.push({ level: "error", note, message: `H3 "${heading[2]}" appears before any H2` });
        continue;
      }
      flush();
      field.hasH3 = true;
      variantHeading = splitPersonSuffix(heading[2]);
      continue;
    }
    if (heading && heading[1] === "#" && !field) continue;

    if (!inFence && RULE_LINE.test(line) && field) {
      issues.push({ level: "error", note, message: `"---" separator inside field "${field.label}"` });
      continue;
    }

    if (field) buffer.push(line);
    else preamble.push(line);
  }
  flush();

  if (trimBlankLines(preamble) !== "") {
    issues.push({ level: "warning", note, message: "Text before the first H2 is ignored" });
  }

  const seen = new Set<string>();
  for (const f of fields) {
    if (seen.has(f.key)) issues.push({ level: "error", note, message: `Field "${f.label}" appears more than once` });
    seen.add(f.key);
    if (f.hasH3 && f.intro !== "") {
      issues.push({ level: "error", note, message: `Field "${f.label}" has text before its first H3; that text would be lost` });
    }
    if (!f.hasH3) f.variants.push({ name: "default", markdown: f.intro });
  }

  return { fields, issues };
}

function cleanKvValue(value: string): string {
  const trimmed = value.trim();
  const autolink = trimmed.match(/^<([^>]+)>$/);
  if (autolink) return autolink[1];
  const link = trimmed.match(/^\[[^\]]*\]\(([^)\s]+)\)$/);
  if (link) return link[1];
  return trimmed;
}

/** Parses `- key: value` lines. Keys are lowercased. Empty values are dropped with a warning. */
export function parseKeyValues(field: RawField, note?: string): { values: Record<string, string>; issues: Issue[] } {
  const values: Record<string, string> = {};
  const issues: Issue[] = [];
  if (field.hasH3) {
    issues.push({ level: "error", note, message: `Key-value field "${field.label}" must not have H3 variants` });
  }
  const text = field.variants.map((v) => v.markdown).join("\n");
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const match = line.match(/^\s*[-*+]\s+([^:]+?)\s*:\s*(.*)$/);
    if (!match) {
      issues.push({ level: "warning", note, message: `${field.label}: ignored line "${line.trim()}"` });
      continue;
    }
    const key = match[1].trim().toLowerCase();
    const value = cleanKvValue(match[2]);
    if (value === "" || value === "...") {
      issues.push({ level: "warning", note, message: `${field.label}: "${key}" has no value` });
      continue;
    }
    if (key in values) {
      issues.push({ level: "warning", note, message: `${field.label}: "${key}" appears more than once; using the first` });
      continue;
    }
    values[key] = value;
  }
  return { values, issues };
}

function stripEmphasis(text: string): string {
  return text
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "$1")
    .replace(/(?<![\w\\])__(?=\S)(.+?)(?<=\S)__(?!\w)/g, "$1")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1")
    .replace(/(?<![\w*\\])\*(?=[^\s*])(.+?)(?<=[^\s*\\])\*(?![\w*])/g, "$1")
    .replace(/(?<![\w\\])_(?=[^\s_])(.+?)(?<=[^\s_\\])_(?!\w)/g, "$1");
}

/**
 * Markdown to the plain text that gets typed into a form: emphasis markers removed,
 * `[text](url)` as `text (url)`, inline code without backticks. List markers stay as `- `.
 */
export function markdownToPlain(markdown: string): string {
  const tokens: string[] = [];
  const hold = (value: string) => `\u0000${tokens.push(value) - 1}\u0000`;

  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let inFence = false;
  const out: string[] = [];

  for (const rawLine of lines) {
    if (FENCE_LINE.test(rawLine)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(hold(rawLine));
      continue;
    }

    let line = rawLine
      .replace(/^(\s*)[*+](\s+)/, "$1-$2")
      .replace(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/, "$1")
      .replace(/^\s{0,3}>\s?/, "");

    line = line
      .replace(/`([^`]+)`/g, (_, code: string) => hold(code))
      .replace(/!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, label: string, url: string) => {
        const text = stripEmphasis(label).trim();
        return hold(text === "" || text === url ? url : `${text} (${url})`);
      })
      .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, (_, url: string) => hold(url))
      .replace(/\bhttps?:\/\/[^\s<>()]+/g, (url) => hold(url));

    line = stripEmphasis(line).replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1");
    out.push(line);
  }

  return out
    .join("\n")
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => tokens[Number(index)])
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Guesses grammatical person. Returns undefined when the text gives no signal. */
export function guessPerson(text: string): Person | undefined {
  if (/^\s*[A-Z][\w.'-]*(?:\s+[A-Z][\w.'-]*)+\s+(?:is|was|has|works|builds|maintains)\b/.test(text)) {
    return "third";
  }
  const third = (text.match(/\b(?:he|his|him|she|her|hers)\b/gi) ?? []).length;
  const first = (text.match(/\b(?:I|I'm|I've|I'd|me|my|mine|we|our)\b/g) ?? []).length
    + (text.match(/\b(?:My|We|Our|Me)\b/g) ?? []).length;
  if (third === 0 && first === 0) return undefined;
  if (third === first) return undefined;
  return third > first ? "third" : "first";
}

function sourceInfo(note: SourceNote): SourceInfo {
  const info: SourceInfo = { id: note.id, title: note.title };
  if (note.updated_time !== undefined) info.updatedAt = new Date(note.updated_time).toISOString();
  return info;
}

function buildTextField(
  raw: RawField,
  note: string,
  options: { warnOnGuessedPerson: boolean },
): { field?: TextField; issues: Issue[] } {
  const issues: Issue[] = [];
  const variants: Variant[] = [];
  for (const rawVariant of raw.variants) {
    const where = raw.hasH3 ? `${raw.label} → ${rawVariant.name}` : raw.label;
    const text = markdownToPlain(rawVariant.markdown);
    if (text === "") {
      issues.push({ level: "warning", note, message: `${where}: empty variant, not exported` });
      continue;
    }
    if (text.length > MAX_VARIANT_CHARS) {
      issues.push({ level: "warning", note, message: `${where}: ${text.length} chars (over ${MAX_VARIANT_CHARS})` });
    }
    const variant: Variant = { name: rawVariant.name, text, markdown: rawVariant.markdown };
    if (rawVariant.person) {
      variant.person = rawVariant.person;
    } else {
      const guessed = guessPerson(text);
      if (guessed) variant.person = guessed;
      if (options.warnOnGuessedPerson) {
        issues.push({
          level: "warning",
          note,
          message: `${where}: person not declared${guessed ? `, guessed "${guessed}"` : " and could not be guessed"}`,
        });
      }
    }
    variants.push(variant);
  }
  if (variants.length === 0) return { issues };
  variants[0].isDefault = true;
  return { field: { label: raw.label, variants }, issues };
}

function singleLine(field: TextField | undefined): string {
  const text = field?.variants[0]?.text ?? "";
  return text.replace(/\s*\n\s*/g, " ").trim();
}

export function parseTalkNote(note: SourceNote): { talk?: Talk; issues: Issue[] } {
  const label = note.title;
  const { fields: rawFields, issues } = parseSections(note.body, label);
  const fields: Record<string, TextField> = {};
  let meta: Record<string, string> | undefined;

  for (const raw of rawFields) {
    if (PRIVATE_FIELDS.has(raw.key)) continue;
    if (raw.key === "meta") {
      const parsed = parseKeyValues(raw, label);
      issues.push(...parsed.issues);
      meta = parsed.values;
      continue;
    }
    const built = buildTextField(raw, label, { warnOnGuessedPerson: false });
    issues.push(...built.issues);
    if (built.field) fields[raw.key] = built.field;
  }

  if (!meta) issues.push({ level: "error", note: label, message: "Missing ## Meta" });
  const { id, status, ...restMeta } = meta ?? {};
  if (meta && !id) issues.push({ level: "error", note: label, message: "Meta has no id" });
  if (id && !TALK_ID_PATTERN.test(id)) {
    issues.push({ level: "error", note: label, message: `Meta id "${id}" is not kebab-case` });
  }
  if (status !== undefined && status !== "active" && status !== "retired") {
    issues.push({ level: "error", note: label, message: `Meta status "${status}" must be "active" or "retired"` });
  }

  const titleField = fields.title;
  delete fields.title;
  const title = singleLine(titleField);
  if (!title) issues.push({ level: "error", note: label, message: "Missing ## Title" });
  if (!fields.abstract) issues.push({ level: "error", note: label, message: "Missing ## Abstract" });

  if (issues.some((issue) => issue.level === "error")) return { issues };

  const talk: Talk = {
    source: sourceInfo(note),
    id: id!,
    status: (status as Talk["status"]) ?? "active",
    title,
    meta: { level: DEFAULT_TALK_LEVEL, format: DEFAULT_TALK_FORMAT, language: DEFAULT_TALK_LANGUAGE, ...restMeta },
    fields,
  };
  return { talk, issues };
}

export function parseProfileNote(note: SourceNote): { profile?: Profile; issues: Issue[] } {
  const label = note.title;
  const { fields: rawFields, issues } = parseSections(note.body, label);
  const profile: Profile = { source: sourceInfo(note), contact: {}, headshots: {}, links: {}, fields: {} };

  for (const raw of rawFields) {
    if (PRIVATE_FIELDS.has(raw.key)) continue;
    if (raw.key === "contact" || raw.key === "headshots" || raw.key === "links") {
      const parsed = parseKeyValues(raw, label);
      issues.push(...parsed.issues);
      profile[raw.key] = parsed.values;
      continue;
    }
    if (raw.key === "meta") {
      issues.push({ level: "warning", note: label, message: "## Meta is not used on the profile note" });
      continue;
    }
    const built = buildTextField(raw, label, { warnOnGuessedPerson: raw.key === "bio" });
    issues.push(...built.issues);
    if (built.field) profile.fields[raw.key] = built.field;
  }

  for (const key of Object.keys(profile.contact)) {
    if (!KNOWN_CONTACT_KEYS.has(key)) {
      issues.push({ level: "warning", note: label, message: `Contact: unknown key "${key}"` });
    }
  }
  if (!profile.fields.bio) issues.push({ level: "warning", note: label, message: "No ## Bio" });

  if (issues.some((issue) => issue.level === "error")) return { issues };
  return { profile, issues };
}

export interface BuildResult {
  /** Undefined when there is no usable profile note */
  data?: CfpData;
  issues: Issue[];
}

/**
 * Builds CfpData from tagged notes. Talks with errors are left out; the rest still export.
 * Duplicate talk ids keep the first note and report an error for the others.
 */
export function buildCfpData(
  input: { profiles: SourceNote[]; talks: SourceNote[] },
  now: Date = new Date(),
): BuildResult {
  const issues: Issue[] = [];
  let profile: Profile | undefined;

  if (input.profiles.length === 0) {
    issues.push({ level: "error", message: "No note tagged cfp-profile" });
  } else if (input.profiles.length > 1) {
    issues.push({
      level: "error",
      message: `${input.profiles.length} notes tagged cfp-profile: ${input.profiles.map((n) => `"${n.title}"`).join(", ")}`,
    });
  } else {
    const parsed = parseProfileNote(input.profiles[0]);
    issues.push(...parsed.issues);
    profile = parsed.profile;
  }

  const talks: Talk[] = [];
  const idOwners = new Map<string, string>();
  const sortedTalks = [...input.talks].sort((a, b) => a.title.localeCompare(b.title));
  for (const note of sortedTalks) {
    const parsed = parseTalkNote(note);
    issues.push(...parsed.issues);
    if (!parsed.talk) continue;
    const owner = idOwners.get(parsed.talk.id);
    if (owner !== undefined) {
      issues.push({ level: "error", note: note.title, message: `Duplicate talk id "${parsed.talk.id}" (also used by "${owner}")` });
      continue;
    }
    idOwners.set(parsed.talk.id, note.title);
    talks.push(parsed.talk);
  }

  if (!profile) return { issues };
  return {
    data: { schemaVersion: 1, generatedAt: now.toISOString(), profile, talks },
    issues,
  };
}
