import { useEffect, useMemo, useState } from "preact/hooks";
import { fetchDataUrl, readStoredData, saveDataText, type SaveResult } from "../dataSource";
import { DEFAULT_DATA_URL, mappingsItem, settingsItem, type MappingStore } from "../storage";

function Result({ result }: { result: SaveResult | undefined }) {
  if (!result) return null;
  if (!result.ok) return <pre class="box error">{result.errors.join("\n")}</pre>;
  return (
    <div class="box ok">
      Loaded {result.data.talks.length} talks.
      {result.warnings.length > 0 && (
        <ul class="plain warn">
          {result.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Options() {
  const [current, setCurrent] = useState<SaveResult | undefined>();
  const [pasted, setPasted] = useState("");
  const [url, setUrl] = useState(DEFAULT_DATA_URL);
  const [result, setResult] = useState<SaveResult | undefined>();
  const [mappings, setMappings] = useState<MappingStore>({});

  useEffect(() => {
    (async () => {
      const stored = await readStoredData();
      setCurrent(stored);
      setUrl((await settingsItem.getValue()).dataUrl);
      setMappings(await mappingsItem.getValue());
    })();
  }, []);

  const apply = (next: SaveResult) => {
    setResult(next);
    if (next.ok) setCurrent(next);
  };

  const onPaste = async () => apply(await saveDataText(pasted, "paste"));
  const onFetch = async () => apply(await fetchDataUrl(url));
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    apply(await saveDataText(await file.text(), "file", file.name));
  };

  const deleteMapping = async (page: string, label?: string) => {
    const next = { ...mappings };
    if (label === undefined) {
      delete next[page];
    } else {
      const entries = { ...next[page] };
      delete entries[label];
      if (Object.keys(entries).length) next[page] = entries;
      else delete next[page];
    }
    await mappingsItem.setValue(next);
    setMappings(next);
  };

  const exportHref = useMemo(
    () => `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(mappings, null, 2))}`,
    [mappings],
  );

  const importMappings = async (file: File | undefined) => {
    if (!file) return;
    const parsed = JSON.parse(await file.text()) as MappingStore;
    const next = { ...mappings, ...parsed };
    await mappingsItem.setValue(next);
    setMappings(next);
  };

  return (
    <div style={{ maxWidth: "760px" }}>
      <h1>CFP Fill options</h1>
      <h2>Current data</h2>
      {current?.ok ? (
        <p class="muted">
          {current.data.talks.length} talks, schema version {current.data.schemaVersion}, generated{" "}
          {current.data.generatedAt}. Loaded {current.stored ? new Date(current.stored.loadedAt).toLocaleString() : ""}
          {current.stored?.sourceLabel ? ` from ${current.stored.sourceLabel}` : ` (${current.stored?.source})`}.
        </p>
      ) : (
        <p class="warn">No valid data loaded.</p>
      )}
      <Result result={result} />

      <h2>Paste JSON</h2>
      <textarea class="data" value={pasted} onInput={(e) => setPasted(e.currentTarget.value)} />
      <div class="bar">
        <button onClick={onPaste} disabled={!pasted.trim()}>
          Validate and save
        </button>
      </div>

      <h2>Fetch from a URL</h2>
      <p class="muted">
        For a local server, e.g. <code>bunx serve -p 41190</code> in the folder holding cfp-data.json. The sidebar's
        Reload button fetches this URL again.
      </p>
      <div class="bar">
        <input style={{ flex: 1 }} value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
        <button onClick={onFetch}>Fetch</button>
      </div>

      <h2>Import a file</h2>
      <input type="file" accept=".json,application/json" onChange={(e) => onFile(e.currentTarget.files?.[0])} />

      <h2>Saved mappings</h2>
      <div class="bar">
        {Object.keys(mappings).length > 0 && (
          <a href={exportHref} download="cfp-fill-mappings.json">
            Export
          </a>
        )}
        <label>
          Import <input type="file" accept=".json" onChange={(e) => importMappings(e.currentTarget.files?.[0])} />
        </label>
      </div>
      {Object.keys(mappings).length === 0 && <p class="muted">None yet. Use "Remember changes" in the sidebar.</p>}
      {Object.entries(mappings).map(([page, entries]) => (
        <div key={page} class="box">
          <div class="bar">
            <strong style={{ wordBreak: "break-all" }}>{page}</strong>
            <button onClick={() => deleteMapping(page)}>Delete page</button>
          </div>
          <table class="mappings">
            <tbody>
              {Object.entries(entries).map(([label, mapping]) => (
                <tr key={label}>
                  <td>{mapping.label}</td>
                  <td>{mapping.address ?? `"${mapping.literal ?? ""}"`}</td>
                  <td>
                    <button onClick={() => deleteMapping(page, label)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
