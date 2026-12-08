import type { LoadedCfpData, LoadedTextField } from "./load";

export interface EspansoMatch {
  trigger: string;
  replace: string;
}

const LINK_TRIGGERS: Record<string, string> = {
  bluesky: "bsky",
  github: "gh",
};

const FIELD_TRIGGERS: Record<string, string> = {
  abstract: "abs",
};

function slug(key: string): string {
  return key.trim().toLowerCase().replace(/[\s_]+/g, "-");
}

function fieldMatches(prefix: string, field: LoadedTextField): EspansoMatch[] {
  if (field.variants.length === 1) {
    return [{ trigger: `:${prefix}`, replace: field.variants[0]!.text }];
  }
  return field.variants.map((variant) => ({
    trigger: `:${prefix}-${variant.key}`,
    replace: variant.text,
  }));
}

/**
 * One match per value. Text fields with one variant get `:<field>`; fields with
 * several get `:<field>-<variant>`. Talk triggers are prefixed with the talk id.
 * Retired talks are left out.
 */
export function buildEspansoMatches(data: LoadedCfpData): EspansoMatch[] {
  const matches: EspansoMatch[] = [];
  const { profile } = data;

  for (const [key, url] of Object.entries(profile.links)) {
    if (url) matches.push({ trigger: `:${LINK_TRIGGERS[key] ?? slug(key)}`, replace: url });
  }
  Object.values(profile.headshots).forEach((url, index) => {
    matches.push({ trigger: index === 0 ? ":headshot" : `:headshot${index + 1}`, replace: url });
  });
  for (const [key, field] of Object.entries(profile.fields)) {
    matches.push(...fieldMatches(FIELD_TRIGGERS[key] ?? slug(key), field));
  }

  for (const talk of data.talks) {
    if (talk.status === "retired") continue;
    const id = slug(talk.id);
    matches.push({ trigger: `:${id}-title`, replace: talk.title });
    for (const [key, field] of Object.entries(talk.fields)) {
      matches.push(...fieldMatches(`${id}-${FIELD_TRIGGERS[key] ?? slug(key)}`, field));
    }
    if (talk.meta.video) matches.push({ trigger: `:${id}-video`, replace: talk.meta.video });
  }
  return matches;
}

export function findDuplicateTriggers(matches: EspansoMatch[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const { trigger } of matches) {
    if (seen.has(trigger)) dupes.add(trigger);
    seen.add(trigger);
  }
  return [...dupes];
}

/** JSON strings are valid YAML double-quoted scalars, so every value is written with JSON.stringify. */
export function toEspansoYaml(matches: EspansoMatch[], header?: string): string {
  const lines: string[] = [];
  if (header) lines.push(...header.split("\n").map((line) => `# ${line}`));
  lines.push("matches:");
  for (const match of matches) {
    lines.push(`  - trigger: ${JSON.stringify(match.trigger)}`);
    lines.push(`    replace: ${JSON.stringify(match.replace)}`);
    lines.push("    force_clipboard: true");
  }
  return lines.join("\n") + "\n";
}
