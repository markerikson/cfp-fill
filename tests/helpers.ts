import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadCfpData, type LoadedCfpData } from "../src/load";

export const FIXTURES = resolve(__dirname, "../fixtures");

export function readFixture(path: string): string {
  return readFileSync(resolve(FIXTURES, path), "utf8");
}

/** Loads a saved page into the test document. Page scripts are not run. */
export function loadPage(path: string): Document {
  const html = readFixture(path)
    .replace(/^<!doctype[^>]*>/i, "")
    .replace(/<link\b[^>]*>/gi, "")
    .replace(/<script\b[^>]*\bsrc=[^>]*>\s*<\/script>/gi, "");
  document.documentElement.innerHTML = html.replace(/^\s*<html[^>]*>|<\/html>\s*$/gi, "");
  return document;
}

export function fixtureData(): LoadedCfpData {
  const result = loadCfpData(JSON.parse(readFixture("cfp-data.json")));
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.data;
}
