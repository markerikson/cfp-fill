import { browser } from "wxt/browser";
import type { FillInstruction, FillResult } from "./fill/fill";
import "./pageApi";
import type { FrameScan } from "./scan/types";

export interface FrameScanResult extends FrameScan {
  frameId: number;
}

const CONTENT_SCRIPT = "/content-scripts/cfp.js";

export async function activeTab(): Promise<{ id: number; url?: string; title?: string } | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return undefined;
  return { id: tab.id, ...(tab.url ? { url: tab.url } : {}), ...(tab.title ? { title: tab.title } : {}) };
}

async function inject(tabId: number): Promise<void> {
  await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: [CONTENT_SCRIPT] });
}

export async function scanTab(tabId: number): Promise<FrameScanResult[]> {
  await inject(tabId);
  const results = await browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => globalThis.__cfpFill?.scan() ?? null,
  });
  const frames: FrameScanResult[] = [];
  for (const result of results) {
    const scan = result.result as FrameScan | null | undefined;
    if (scan) frames.push({ ...scan, frameId: result.frameId ?? 0 });
  }
  const scannedUrls = new Set(frames.map((frame) => frame.url));
  return frames.map((frame) => ({
    ...frame,
    unreachableFrames: frame.unreachableFrames.filter((url) => !scannedUrls.has(url)),
  }));
}

export async function fillTab(
  tabId: number,
  byFrame: Map<number, FillInstruction[]>,
): Promise<Map<number, FillResult[]>> {
  const output = new Map<number, FillResult[]>();
  for (const [frameId, instructions] of byFrame) {
    const [result] = await browser.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      func: (list: FillInstruction[]) => globalThis.__cfpFill?.fill(list) ?? null,
      args: [instructions],
    });
    const results = result?.result as FillResult[] | null | undefined;
    output.set(
      frameId,
      results ??
        instructions.map((i) => ({ ref: i.ref, ok: false, verified: false, message: "Page changed; scan again" })),
    );
  }
  return output;
}

export async function revealInTab(tabId: number, frameId: number, ref: string): Promise<void> {
  await browser.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: (r: string) => globalThis.__cfpFill?.reveal(r) ?? false,
    args: [ref],
  });
}

export async function clearTab(tabId: number): Promise<void> {
  await browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => globalThis.__cfpFill?.clear(),
  });
}
