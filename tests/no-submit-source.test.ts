import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, test } from "vitest";

const ROOT = resolve(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const files = [...sourceFiles(join(ROOT, "src")), ...sourceFiles(join(ROOT, "entrypoints"))];

/**
 * The extension must have no code path that submits a form. These patterns
 * would be one; the only allowed `.click()` is inside safeClick, which refuses
 * buttons and links.
 */
const FORBIDDEN: [RegExp, string][] = [
  [/requestSubmit/, "requestSubmit"],
  [/\.submit\s*\(/, "form.submit()"],
  [/["']Enter["']/, "Enter key events"],
  [/new\s+(?:\w+\.)?KeyboardEvent/, "synthetic keyboard events"],
  [/new\s+(?:\w+\.)?(?:Mouse|Pointer)Event/, "synthetic mouse events"],
  [/new\s+(?:\w+\.)?SubmitEvent/, "submit events"],
  [/Event\s*\(\s*["']submit["']/, "submit events"],
];

test("no submit code path in the extension source", () => {
  const problems: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const name = relative(ROOT, file).replace(/\\/g, "/");
    for (const [pattern, what] of FORBIDDEN) {
      if (pattern.test(text)) problems.push(`${name}: ${what}`);
    }
    if (name !== "src/fill/safeClick.ts" && /\.click\s*\(/.test(text)) problems.push(`${name}: .click()`);
  }
  expect(problems).toEqual([]);
});
