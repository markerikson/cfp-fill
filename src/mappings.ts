import type { MappingLookup, SavedMapping } from "./match/plan";
import type { FormField } from "./scan/types";
import { mappingsItem, type MappingStore, type StoredMapping } from "./storage";

/** Saved mappings are keyed by origin + pathname, so query strings and hashes do not matter. */
export function pageKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url;
  }
}

export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/\*/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function makeLookup(store: MappingStore, frameUrls: Map<number, string>): MappingLookup {
  return (field: FormField & { frameId?: number }) => {
    const url = frameUrls.get(field.frameId ?? 0);
    if (!url) return undefined;
    const mapping = store[pageKey(url)]?.[normalizeLabel(field.label)];
    if (!mapping) return undefined;
    const saved: SavedMapping = {};
    if (mapping.address !== undefined) saved.address = mapping.address;
    if (mapping.literal !== undefined) saved.literal = mapping.literal;
    return saved;
  };
}

export function withMapping(
  store: MappingStore,
  url: string,
  label: string,
  mapping: SavedMapping | undefined,
): MappingStore {
  const key = pageKey(url);
  const page = { ...(store[key] ?? {}) };
  const labelKey = normalizeLabel(label);
  if (mapping && (mapping.address !== undefined || mapping.literal !== undefined)) {
    const stored: StoredMapping = { label, savedAt: new Date().toISOString() };
    if (mapping.address !== undefined) stored.address = mapping.address;
    if (mapping.literal !== undefined) stored.literal = mapping.literal;
    page[labelKey] = stored;
  } else {
    delete page[labelKey];
  }
  const next = { ...store };
  if (Object.keys(page).length) next[key] = page;
  else delete next[key];
  return next;
}

export async function saveMappings(
  url: string,
  entries: { label: string; mapping: SavedMapping | undefined }[],
): Promise<MappingStore> {
  let store = await mappingsItem.getValue();
  for (const entry of entries) store = withMapping(store, url, entry.label, entry.mapping);
  await mappingsItem.setValue(store);
  return store;
}
