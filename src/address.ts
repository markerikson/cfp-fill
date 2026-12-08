import type { LoadedCfpData, LoadedTalk, LoadedTextField, LoadedVariant } from "./load";

/**
 * Target addresses:
 * - `profile.contact.<key>`, `profile.links.<key>`, `profile.headshots.<key>`
 *   (`profile.headshots.default` falls back to the first headshot)
 * - `profile.<field>` / `profile.<field>#<variant>` for profile text fields
 * - `talk.title`, `talk.meta.<key>`, `talk.<field>` / `talk.<field>#<variant>`
 * - `a+b` joins several text targets with a blank line, each using its default variant
 */
export type Address = string;

export interface ParsedAddress {
  base: string;
  variant?: string;
}

export function parseAddress(address: Address): ParsedAddress {
  const hash = address.indexOf("#");
  if (hash === -1) return { base: address };
  return { base: address.slice(0, hash), variant: address.slice(hash + 1) };
}

export interface DataContext {
  data: LoadedCfpData;
  talk?: LoadedTalk;
}

const DERIVED_CONTACT: Record<string, (contact: Record<string, string>) => string | undefined> = {
  first_name: (contact) => contact.name?.trim().split(/\s+/)[0],
  last_name: (contact) => {
    const parts = contact.name?.trim().split(/\s+/) ?? [];
    return parts.length > 1 ? parts.slice(1).join(" ") : undefined;
  },
};

export function resolveTextField(base: string, ctx: DataContext): LoadedTextField | undefined {
  const [scope, key, extra] = base.split(".");
  if (!key || extra !== undefined) return undefined;
  if (scope === "profile") return ctx.data.profile.fields[key];
  if (scope === "talk") return ctx.talk?.fields[key];
  return undefined;
}

/** Plain string values: contact, links, headshots, talk title and meta. */
const LINK_NAMES: Record<string, string> = {
  bluesky: "Bluesky",
  twitter: "X / Twitter",
  github: "GitHub",
  blog: "Website",
  linkedin: "LinkedIn",
  talks: "Past talks",
};

/** Every link as "Name: url", one per line. */
function allLinks(links: Record<string, string>): string | undefined {
  const lines = Object.entries(links)
    .filter(([, url]) => url)
    .map(([key, url]) => `${LINK_NAMES[key] ?? key}: ${url}`);
  return lines.length ? lines.join("\n") : undefined;
}

export function resolvePlainValue(base: string, ctx: DataContext): string | undefined {
  const parts = base.split(".");
  const { profile } = ctx.data;
  if (parts[0] === "profile") {
    if (parts.length === 2 && parts[1] === "links") return allLinks(profile.links);
    if (parts.length !== 3) return undefined;
    const key = parts[2]!;
    switch (parts[1]) {
      case "contact":
        return profile.contact[key] ?? DERIVED_CONTACT[key]?.(profile.contact);
      case "links":
        return profile.links[key];
      case "headshots":
        return (
          profile.headshots[key] ??
          (key === "default" ? Object.values(profile.headshots)[0] : undefined)
        );
      default:
        return undefined;
    }
  }
  if (parts[0] === "talk" && ctx.talk) {
    if (parts.length === 2 && parts[1] === "title") return ctx.talk.title;
    if (parts.length === 3 && parts[1] === "meta") return ctx.talk.meta[parts[2]!];
  }
  return undefined;
}

export function defaultVariant(field: LoadedTextField): LoadedVariant {
  return field.variants.find((v) => v.isDefault) ?? field.variants[0]!;
}

export function findVariant(field: LoadedTextField, key: string | undefined): LoadedVariant | undefined {
  if (key === undefined) return defaultVariant(field);
  return field.variants.find((v) => v.key === key);
}

export interface ResolvedValue {
  text: string;
  /** Set when the address points at a text field. */
  field?: LoadedTextField;
  variant?: LoadedVariant;
}

export function isComposite(address: Address): boolean {
  return address.includes("+");
}

export function resolveAddress(address: Address, ctx: DataContext): ResolvedValue | undefined {
  if (isComposite(address)) {
    const resolved = address
      .split("+")
      .map((part) => resolveAddress(part, ctx))
      .filter((part): part is ResolvedValue => !!part?.text);
    if (!resolved.length) return undefined;
    const separator = resolved.some((part) => part.field) ? "\n\n" : ", ";
    return { text: resolved.map((part) => part.text).join(separator) };
  }
  const { base, variant } = parseAddress(address);
  const field = resolveTextField(base, ctx);
  if (field) {
    const chosen = findVariant(field, variant);
    return chosen ? { text: chosen.text, field, variant: chosen } : undefined;
  }
  const value = resolvePlainValue(base, ctx);
  return value !== undefined && value !== "" ? { text: value } : undefined;
}

export function hasTarget(address: Address, ctx: DataContext): boolean {
  return resolveAddress(address, ctx) !== undefined;
}

export interface TargetOption {
  /** Address without a variant. */
  address: Address;
  label: string;
  field?: LoadedTextField;
}

/** Every address the data can fill, for the review table's target dropdown. */
export function listTargets(ctx: DataContext): TargetOption[] {
  const { profile } = ctx.data;
  const options: TargetOption[] = [];
  for (const key of Object.keys(profile.contact)) {
    options.push({ address: `profile.contact.${key}`, label: `Contact: ${key}` });
  }
  if (profile.contact.name) {
    options.push({ address: "profile.contact.first_name", label: "Contact: first name" });
    options.push({ address: "profile.contact.last_name", label: "Contact: last name" });
  }
  for (const key of Object.keys(profile.links)) {
    options.push({ address: `profile.links.${key}`, label: `Link: ${key}` });
  }
  if (Object.keys(profile.links).length) {
    options.push({ address: "profile.links", label: "Links: all, one per line" });
  }
  const headshotKeys = Object.keys(profile.headshots);
  if (headshotKeys.length && !headshotKeys.includes("default")) {
    options.push({ address: "profile.headshots.default", label: "Headshot: default" });
  }
  for (const key of headshotKeys) {
    options.push({ address: `profile.headshots.${key}`, label: `Headshot: ${key}` });
  }
  for (const [key, field] of Object.entries(profile.fields)) {
    options.push({ address: `profile.${key}`, label: `Profile: ${field.label ?? key}`, field });
  }
  if (ctx.talk) {
    options.push({ address: "talk.title", label: "Talk: title" });
    for (const [key, field] of Object.entries(ctx.talk.fields)) {
      options.push({ address: `talk.${key}`, label: `Talk: ${field.label ?? key}`, field });
    }
    if (ctx.talk.fields.outline && ctx.talk.fields.takeaways) {
      options.push({ address: "talk.outline+talk.takeaways", label: "Talk: outline + takeaways" });
    }
    for (const key of Object.keys(ctx.talk.meta)) {
      options.push({ address: `talk.meta.${key}`, label: `Talk meta: ${key}` });
    }
  }
  return options;
}
