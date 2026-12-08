import { loadCfpJson, type LoadResult } from "./load";
import { dataItem, settingsItem, type SourceKind, type StoredData } from "./storage";

export type SaveResult = LoadResult & { stored?: StoredData };

/** Validates JSON text and stores it if valid. Invalid data never replaces the stored copy. */
export async function saveDataText(json: string, source: SourceKind, sourceLabel?: string): Promise<SaveResult> {
  const result = loadCfpJson(json);
  if (!result.ok) return result;
  const stored: StoredData = {
    json,
    source,
    ...(sourceLabel ? { sourceLabel } : {}),
    loadedAt: new Date().toISOString(),
  };
  await dataItem.setValue(stored);
  await settingsItem.setValue({ ...(await settingsItem.getValue()), sourceKind: source });
  return { ...result, stored };
}

export async function fetchDataUrl(url: string): Promise<SaveResult> {
  let text: string;
  try {
    const response = await fetch(url, { cache: "no-store", credentials: "omit" });
    if (!response.ok) return { ok: false, errors: [`${url} returned ${response.status} ${response.statusText}`] };
    text = await response.text();
  } catch (error) {
    return { ok: false, errors: [`Could not fetch ${url}: ${(error as Error).message}`] };
  }
  const result = await saveDataText(text, "url", url);
  if (result.ok) await settingsItem.setValue({ ...(await settingsItem.getValue()), dataUrl: url });
  return result;
}

/** Sidebar "Reload": re-fetches a URL source; pasted and imported data is re-read from storage. */
export async function reloadData(): Promise<SaveResult> {
  const settings = await settingsItem.getValue();
  const stored = await dataItem.getValue();
  if (settings.sourceKind === "url") return fetchDataUrl(settings.dataUrl);
  if (!stored) return { ok: false, errors: ["No data loaded yet. Open the options page to paste or import it."] };
  return { ...loadCfpJson(stored.json), stored };
}

export async function readStoredData(): Promise<SaveResult | undefined> {
  const stored = await dataItem.getValue();
  if (!stored) return undefined;
  return { ...loadCfpJson(stored.json), stored };
}
