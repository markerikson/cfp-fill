import type { FillInstruction, FillResult } from "./fill/fill";
import type { FrameScan } from "./scan/types";

/**
 * Installed on the content script's global by `entrypoints/cfp.content.ts`.
 * The sidebar calls it through `scripting.executeScript({ func })`, which
 * runs in the same isolated world and returns one result per frame.
 */
export interface CfpPageApi {
  scan(): FrameScan;
  fill(instructions: FillInstruction[]): Promise<FillResult[]>;
  clear(): void;
  reveal(ref: string): boolean;
}

declare global {
  var __cfpFill: CfpPageApi | undefined;
}
