import { useEffect, useMemo, useState } from "preact/hooks";
import { browser } from "wxt/browser";
import { listTargets, parseAddress, resolveTextField, type DataContext } from "../address";
import { reloadData, readStoredData, type SaveResult } from "../dataSource";
import type { FillInstruction, FillResult } from "../fill/fill";
import type { LoadedCfpData } from "../load";
import { makeLookup, saveMappings } from "../mappings";
import {
  buildPlan,
  rowFor,
  rowKey,
  validatePlan,
  type AttentionItem,
  type PlanRow,
  type ScannedField,
} from "../match/plan";
import { CHOICE_KINDS } from "../scan/types";
import { lastTalkItem, mappingsItem, showRetiredItem, type MappingStore } from "../storage";
import { activeTab, clearTab, fillTab, revealInTab, scanTab, type FrameScanResult } from "../tab";

interface ScanState {
  tabId: number;
  frames: FrameScanResult[];
  fields: ScannedField[];
}

type Rows = Record<string, PlanRow>;

function firstLine(text: string): string {
  return text.split("\n").find((line) => line.trim()) ?? "";
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function SidePanel() {
  const [loaded, setLoaded] = useState<SaveResult | undefined>();
  const [talkId, setTalkId] = useState<string | null>(null);
  const [showRetired, setShowRetired] = useState(false);
  const [scan, setScan] = useState<ScanState | undefined>();
  const [rows, setRows] = useState<Rows>({});
  const [attention, setAttention] = useState<AttentionItem[]>([]);
  const [fillResults, setFillResults] = useState<Record<string, FillResult>>({});
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "warn" | "error" } | undefined>();
  const [busy, setBusy] = useState(false);
  const [mappings, setMappings] = useState<MappingStore>({});

  const data: LoadedCfpData | undefined = loaded?.ok ? loaded.data : undefined;

  useEffect(() => {
    (async () => {
      setLoaded(await readStoredData());
      setTalkId(await lastTalkItem.getValue());
      setShowRetired(await showRetiredItem.getValue());
      setMappings(await mappingsItem.getValue());
    })();
  }, []);

  const talks = useMemo(
    () => (data?.talks ?? []).filter((talk) => showRetired || talk.status === "active" || talk.id === talkId),
    [data, showRetired, talkId],
  );
  const talk = data?.talks.find((t) => t.id === talkId) ?? talks[0];
  const ctx = useMemo<DataContext | undefined>(
    () => (data ? { data, ...(talk ? { talk } : {}) } : undefined),
    [data, talk],
  );
  const targets = useMemo(() => (ctx ? listTargets(ctx) : []), [ctx]);
  const fieldsByKey = useMemo(
    () => new Map((scan?.fields ?? []).map((field) => [rowKey(field), field])),
    [scan],
  );

  function plan(state: ScanState, context: DataContext, store: MappingStore) {
    const frameUrls = new Map(state.frames.map((frame) => [frame.frameId, frame.url]));
    const result = buildPlan(state.fields, context, { lookup: makeLookup(store, frameUrls) });
    setRows(Object.fromEntries(result.rows.map((row) => [rowKey(row), row])));
    setAttention(result.attention);
    setFillResults({});
  }

  useEffect(() => {
    if (scan && ctx) plan(scan, ctx, mappings);
  }, [ctx]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage(undefined);
    try {
      await task();
    } catch (error) {
      setMessage({ text: (error as Error).message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const onReload = () =>
    run(async () => {
      const result = await reloadData();
      if (result.ok) {
        setLoaded(result);
        setMessage({ text: "Data reloaded", tone: "ok" });
      } else {
        setMessage({ text: result.errors.join("\n"), tone: "error" });
      }
    });

  const onPickTalk = async (id: string) => {
    setTalkId(id);
    await lastTalkItem.setValue(id);
  };

  const onToggleRetired = async (value: boolean) => {
    setShowRetired(value);
    await showRetiredItem.setValue(value);
  };

  const onScan = () =>
    run(async () => {
      if (!ctx) throw new Error("Load your CFP data first (options page).");
      const tab = await activeTab();
      if (!tab) throw new Error("No active tab");
      const frames = await scanTab(tab.id);
      const fields = frames.flatMap((frame) => frame.fields.map((field) => ({ ...field, frameId: frame.frameId })));
      const state = { tabId: tab.id, frames, fields };
      setScan(state);
      const store = await mappingsItem.getValue();
      setMappings(store);
      plan(state, ctx, store);
      setMessage({ text: `Found ${plural(fields.length, "field")}`, tone: fields.length ? "ok" : "warn" });
    });

  const validation = useMemo(
    () => validatePlan(Object.values(rows), scan?.fields ?? []),
    [rows, scan],
  );
  const problemsFor = (key: string) => ({
    errors: validation.errors.filter((p) => rowKey(p) === key).map((p) => p.problem),
    warnings: validation.warnings.filter((p) => rowKey(p) === key).map((p) => p.problem),
  });

  const onFill = () =>
    run(async () => {
      if (!scan) return;
      const blocked = new Set(validation.errors.map(rowKey));
      const byFrame = new Map<number, FillInstruction[]>();
      for (const row of Object.values(rows)) {
        const field = fieldsByKey.get(rowKey(row));
        if (row.value === undefined || !field || blocked.has(rowKey(row))) continue;
        const instruction: FillInstruction = { ref: row.ref, kind: field.kind, value: row.value };
        if (field.maxLength) instruction.maxLength = field.maxLength;
        const list = byFrame.get(row.frameId) ?? [];
        list.push(instruction);
        byFrame.set(row.frameId, list);
      }
      const results = await fillTab(scan.tabId, byFrame);
      const next: Record<string, FillResult> = {};
      let failed = 0;
      for (const [frameId, list] of results) {
        for (const result of list) {
          next[rowKey({ frameId, ref: result.ref })] = result;
          if (!result.ok || !result.verified) failed++;
        }
      }
      setFillResults(next);
      const total = Object.keys(next).length;
      setMessage({
        text: `Filled ${total - failed} of ${plural(total, "field")}. Review the page, then submit it yourself.`,
        tone: failed ? "warn" : "ok",
      });
    });

  const onClear = () => run(async () => scan && clearTab(scan.tabId));

  const reveal = (item: { frameId: number; ref: string }) => {
    if (scan) revealInTab(scan.tabId, item.frameId, item.ref).catch(() => {});
  };

  const updateRow = (field: ScannedField, target: { address?: string; literal?: string } | undefined) => {
    if (!ctx) return;
    const row = target
      ? rowFor(field, target, ctx, "manual")
      : { frameId: field.frameId, ref: field.ref, source: "manual" as const, flags: [] };
    setRows((current) => ({ ...current, [rowKey(field)]: row }));
  };

  const onSaveMappings = () =>
    run(async () => {
      if (!scan) return;
      const frameUrls = new Map(scan.frames.map((frame) => [frame.frameId, frame.url]));
      const byUrl = new Map<string, { label: string; mapping: { address?: string; literal?: string } | undefined }[]>();
      for (const row of Object.values(rows)) {
        if (row.source !== "manual") continue;
        const field = fieldsByKey.get(rowKey(row));
        const url = frameUrls.get(row.frameId);
        if (!field || !url) continue;
        const mapping =
          row.literal !== undefined ? { literal: row.literal } : row.address ? { address: row.address } : undefined;
        const list = byUrl.get(url) ?? [];
        list.push({ label: field.label, mapping });
        byUrl.set(url, list);
      }
      let store = mappings;
      let count = 0;
      for (const [url, entries] of byUrl) {
        store = await saveMappings(url, entries);
        count += entries.length;
      }
      setMappings(store);
      setMessage({ text: count ? `Saved ${plural(count, "mapping")} for this page` : "No manual changes to save", tone: "ok" });
    });

  const manualCount = Object.values(rows).filter((row) => row.source === "manual").length;
  const fillCount = Object.values(rows).filter((row) => row.value !== undefined).length;

  return (
    <div>
      <h1>CFP Fill</h1>
      <div class="bar">
        <button onClick={onReload} disabled={busy}>
          Reload data
        </button>
        <button class="link" onClick={() => browser.runtime.openOptionsPage()}>
          Options
        </button>
      </div>
      <DataStatus loaded={loaded} />

      {data && (
        <div class="bar">
          <label>
            Talk{" "}
            <select value={talk?.id ?? ""} onChange={(e) => onPickTalk(e.currentTarget.value)}>
              {talks.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.title}
                  {t.status === "retired" ? " (retired)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={showRetired}
              onChange={(e) => onToggleRetired(e.currentTarget.checked)}
            />{" "}
            Show retired
          </label>
        </div>
      )}

      <div class="bar">
        <button onClick={onScan} disabled={busy || !data}>
          Scan page
        </button>
        <button onClick={onFill} disabled={busy || !scan || !fillCount}>
          Fill {fillCount ? plural(fillCount, "field") : ""}
        </button>
        <button onClick={onClear} disabled={busy || !scan}>
          Clear highlights
        </button>
        <button onClick={onSaveMappings} disabled={busy || !manualCount}>
          Remember changes for this page
        </button>
      </div>
      <p class="muted">Fill never submits. Check the page and press its submit button yourself.</p>

      {message && <div class={`box ${message.tone}`} style={{ whiteSpace: "pre-wrap" }}>{message.text}</div>}

      {scan && (
        <div>
          {scan.frames.map((frame) => (
            <div class="muted" key={frame.frameId}>
              {frame.formType === "google-forms" ? "Google Form" : "Form"}: {frame.title || frame.url} (
              {plural(frame.fields.length, "field")})
              {frame.unreachableFrames.map((url) => (
                <div class="warn" key={url}>
                  Cannot read embedded frame {url}; open it in its own tab.
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {attention.length > 0 && (
        <div class="box">
          <strong>Needs attention</strong>
          <ul class="plain">
            {attention.map((item) => (
              <li key={rowKey(item)}>
                <button class="link" onClick={() => reveal(item)}>
                  {item.label || "(no label)"}
                </button>
                : <span class="warn">{item.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {scan && ctx && (
        <div>
          <h2>Review</h2>
          {scan.fields.map((field) => {
            const key = rowKey(field);
            const row = rows[key] ?? { frameId: field.frameId, ref: field.ref, source: "none" as const, flags: [] };
            return (
              <ReviewRow
                key={key}
                field={field}
                row={row}
                ctx={ctx}
                targets={targets}
                result={fillResults[key]}
                problems={problemsFor(key)}
                onChange={(target) => updateRow(field, target)}
                onReveal={() => reveal(field)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function DataStatus({ loaded }: { loaded: SaveResult | undefined }) {
  if (!loaded) return <p class="warn">No data loaded. Open Options to paste, import, or fetch your CFP data.</p>;
  if (!loaded.ok) return <pre class="error">{loaded.errors.join("\n")}</pre>;
  const when = loaded.stored ? new Date(loaded.stored.loadedAt).toLocaleString() : "";
  return (
    <div class="muted">
      {plural(loaded.data.talks.length, "talk")}, loaded {when}
      {loaded.stored?.sourceLabel ? ` from ${loaded.stored.sourceLabel}` : ""}
      {loaded.warnings.length > 0 && (
        <details>
          <summary class="warn">{plural(loaded.warnings.length, "warning")}</summary>
          <ul class="plain">
            {loaded.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

interface ReviewRowProps {
  field: ScannedField;
  row: PlanRow;
  ctx: DataContext;
  targets: ReturnType<typeof listTargets>;
  result: FillResult | undefined;
  problems: { errors: string[]; warnings: string[] };
  onChange(target: { address?: string; literal?: string } | undefined): void;
  onReveal(): void;
}

function selectionFor(field: ScannedField, row: PlanRow): string {
  if (row.literal !== undefined) {
    return CHOICE_KINDS.has(field.kind) && field.options?.includes(row.literal)
      ? `option:${row.literal}`
      : "literal";
  }
  if (row.address) return `addr:${parseAddress(row.address).base}`;
  return "";
}

function ReviewRow({ field, row, ctx, targets, result, problems, onChange, onReveal }: ReviewRowProps) {
  const [copied, setCopied] = useState(false);
  const selection = selectionFor(field, row);
  const parsed = row.address ? parseAddress(row.address) : undefined;
  const textField = parsed && !row.address?.includes("+") ? resolveTextField(parsed.base, ctx) : undefined;
  const isChoice = CHOICE_KINDS.has(field.kind);
  const length = row.value?.length ?? 0;

  const onSelect = (value: string) => {
    if (value === "") onChange(undefined);
    else if (value === "literal") onChange({ literal: row.value ?? "" });
    else if (value.startsWith("option:")) onChange({ literal: value.slice("option:".length) });
    else onChange({ address: value.slice("addr:".length) });
  };

  const onCopy = async () => {
    if (row.value === undefined) return;
    await navigator.clipboard.writeText(row.value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div class="row">
      <button class="link label" onClick={onReveal} title="Scroll to this field">
        {field.label || "(no label)"}
        {field.required ? " *" : ""}
      </button>{" "}
      <span class="muted">
        {field.kind}
        {field.maxLength ? `, max ${field.maxLength}` : ""}
      </span>
      {field.description && <div class="muted">{field.description}</div>}
      <div class="controls">
        <select value={selection} onChange={(e) => onSelect(e.currentTarget.value)}>
          <option value="">Leave empty</option>
          {isChoice && (
            <optgroup label="Options">
              {(field.options ?? []).map((option) => (
                <option value={`option:${option}`} key={option}>
                  {option}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Your data">
            {targets.map((target) => (
              <option value={`addr:${target.address}`} key={target.address}>
                {target.label}
              </option>
            ))}
          </optgroup>
          {!isChoice && <option value="literal">Custom text…</option>}
        </select>
        {textField && textField.variants.length > 1 && (
          <select
            value={parsed?.variant ?? ""}
            onChange={(e) => onChange({ address: `${parsed!.base}#${e.currentTarget.value}` })}
          >
            {textField.variants.map((variant) => (
              <option value={variant.key} key={variant.key}>
                {variant.name} ({variant.stats.chars} chars, {variant.stats.sentences} sent.
                {variant.person ? `, ${variant.person}` : ""})
              </option>
            ))}
          </select>
        )}
        <button onClick={onCopy} disabled={row.value === undefined} title="Copy this value">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {selection === "literal" && (
        <textarea
          rows={2}
          style={{ width: "100%", boxSizing: "border-box" }}
          value={row.literal ?? ""}
          onInput={(e) => onChange({ literal: e.currentTarget.value })}
        />
      )}
      {row.value !== undefined && selection !== "literal" && (
        <div class="preview muted" title={row.value}>
          {firstLine(row.value)}
        </div>
      )}
      {row.value !== undefined && (
        <div class={field.maxLength && length > field.maxLength ? "error" : "muted"}>
          {length} chars{field.maxLength ? ` / ${field.maxLength}` : ""}
          {row.reason ? ` · ${row.reason}` : ""}
          {row.source !== "none" ? ` · ${row.source}` : ""}
        </div>
      )}
      {[...new Set([...row.flags, ...problems.warnings])].map((flag) => (
        <div class="warn" key={flag}>
          {flag}
        </div>
      ))}
      {problems.errors.map((error) => (
        <div class="error" key={error}>
          Will not fill: {error}
        </div>
      ))}
      {result && (
        <div class={result.ok && result.verified && !result.message ? "ok" : "warn"}>
          {result.ok ? (result.verified ? "Filled" : "Filled, not verified") : "Failed"}
          {result.message ? `: ${result.message}` : ""}
        </div>
      )}
    </div>
  );
}
