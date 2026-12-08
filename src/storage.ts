import { storage } from "wxt/utils/storage";
import type { SavedMapping } from "./match/plan";

export type SourceKind = "paste" | "url" | "file";

export const DEFAULT_DATA_URL = "http://127.0.0.1:41190/cfp-data.json";

export interface StoredData {
  /** The JSON text as loaded; validated again on every read. */
  json: string;
  source: SourceKind;
  /** URL or file name, when there is one. */
  sourceLabel?: string;
  loadedAt: string;
}

export interface Settings {
  sourceKind: SourceKind;
  dataUrl: string;
}

export interface StoredMapping extends SavedMapping {
  /** The field label as shown on the page when it was saved. */
  label: string;
  savedAt: string;
}

/** Page key (origin + pathname) -> normalized label -> mapping. */
export type MappingStore = Record<string, Record<string, StoredMapping>>;

export const dataItem = storage.defineItem<StoredData | null>("local:cfpData", { fallback: null });

export const settingsItem = storage.defineItem<Settings>("local:settings", {
  fallback: { sourceKind: "paste", dataUrl: DEFAULT_DATA_URL },
});

export const lastTalkItem = storage.defineItem<string | null>("local:lastTalkId", { fallback: null });

export const showRetiredItem = storage.defineItem<boolean>("local:showRetired", { fallback: false });

export const mappingsItem = storage.defineItem<MappingStore>("local:mappings", { fallback: {} });
