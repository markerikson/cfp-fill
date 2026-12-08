import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_JOPLIN_URL, JoplinClient, JoplinError } from "./joplin";
import { buildCfpData, type BuildResult, type Issue } from "./parse";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const DEFAULT_OUT = resolve(REPO_ROOT, "out/cfp-data.json");
const SERVE_PORT = 41190;

const USAGE = `Usage: bun examples/joplin-exporter/export.ts [--out path] [--check] [--serve]

  --out <path>  Where to write cfp-data.json (default: out/cfp-data.json)
  --check       Validate the notes and print the summary; write nothing
  --serve       Serve http://127.0.0.1:${SERVE_PORT}/cfp-data.json, re-exporting on each request
  --quiet       Print only issues

Reads JOPLIN_TOKEN (and optional JOPLIN_URL) from the environment or the repo's .env.`;

async function loadToken(): Promise<string> {
  if (process.env.JOPLIN_TOKEN) return process.env.JOPLIN_TOKEN;
  const envFile = Bun.file(resolve(REPO_ROOT, ".env"));
  if (await envFile.exists()) {
    for (const line of (await envFile.text()).split(/\r?\n/)) {
      const match = line.match(/^\s*JOPLIN_TOKEN\s*=\s*"?([^"\s]+)"?\s*$/);
      if (match) return match[1];
    }
  }
  throw new JoplinError(
    "JOPLIN_TOKEN is not set. Add it to .env in the repo root (Joplin Options → Web Clipper → Advanced options).",
  );
}

async function runExport(client: JoplinClient): Promise<BuildResult> {
  await client.ping();
  const [profiles, talks] = await Promise.all([
    client.notesByTag("cfp-profile"),
    client.notesByTag("cfp-talk"),
  ]);
  return buildCfpData({ profiles, talks });
}

function formatIssue(issue: Issue): string {
  const where = issue.note ? `[${issue.note}] ` : "";
  return `  ${issue.level === "error" ? "ERROR" : "warn "} ${where}${issue.message}`;
}

function printSummary(result: BuildResult, quiet: boolean): void {
  const { data, issues } = result;
  if (data && !quiet) {
    const { profile } = data;
    console.log(`Profile: ${profile.source?.title ?? "(untitled)"}`);
    console.log(
      `  contact: ${Object.keys(profile.contact).join(", ") || "-"} | links: ${Object.keys(profile.links).join(", ") || "-"} | headshots: ${Object.keys(profile.headshots).length}`,
    );
    for (const [key, field] of Object.entries(profile.fields)) {
      console.log(`  ${key}: ${field.variants.map((v) => `${v.name}${v.person ? ` (${v.person})` : ""} ${v.text.length}`).join(", ")}`);
    }
    console.log(`\nTalks: ${data.talks.length}`);
    for (const talk of data.talks) {
      console.log(`- ${talk.id}${talk.status === "retired" ? " (retired)" : ""}: ${talk.title}`);
      for (const [key, field] of Object.entries(talk.fields)) {
        console.log(`    ${key}: ${field.variants.map((v) => `${v.name} ${v.text.length}`).join(", ")}`);
      }
    }
  }
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  console.log(`\n${errors.length} error(s), ${warnings.length} warning(s)`);
  for (const issue of [...errors, ...warnings]) console.log(formatIssue(issue));
}

async function serve(client: JoplinClient): Promise<void> {
  let pending: Promise<BuildResult> | undefined;
  const exportOnce = () => (pending ??= runExport(client).finally(() => (pending = undefined)));

  Bun.serve({
    hostname: "127.0.0.1",
    port: SERVE_PORT,
    async fetch(req) {
      const url = new URL(req.url);
      const cors = { "Access-Control-Allow-Origin": "*" };
      if (url.pathname !== "/cfp-data.json") {
        return new Response("Not found. Try /cfp-data.json\n", { status: 404, headers: cors });
      }
      try {
        const result = await exportOnce();
        const errors = result.issues.filter((i) => i.level === "error").length;
        const warnings = result.issues.length - errors;
        console.log(`${new Date().toLocaleTimeString()} export: ${result.data?.talks.length ?? 0} talks, ${errors} error(s), ${warnings} warning(s)`);
        for (const issue of result.issues.filter((i) => i.level === "error")) console.log(formatIssue(issue));
        if (!result.data) {
          return new Response(result.issues.map(formatIssue).join("\n") + "\n", { status: 500, headers: cors });
        }
        return Response.json(result.data, {
          headers: { ...cors, "Cache-Control": "no-store", "X-Cfp-Errors": String(errors), "X-Cfp-Warnings": String(warnings) },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(message);
        return new Response(message + "\n", { status: 502, headers: cors });
      }
    },
  });
  console.log(`Serving http://127.0.0.1:${SERVE_PORT}/cfp-data.json (Ctrl+C to stop)`);
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      out: { type: "string" },
      check: { type: "boolean", default: false },
      serve: { type: "boolean", default: false },
      quiet: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  const client = new JoplinClient(await loadToken(), process.env.JOPLIN_URL ?? DEFAULT_JOPLIN_URL);

  if (values.serve) {
    try {
      printSummary(await runExport(client), values.quiet);
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
    }
    await serve(client);
    return -1;
  }

  const result = await runExport(client);
  printSummary(result, values.quiet);
  const hasErrors = result.issues.some((i) => i.level === "error");
  if (values.check) return hasErrors ? 1 : 0;

  if (!result.data) {
    console.error("\nNothing written: no usable profile note.");
    return 1;
  }
  const outPath = resolve(values.out ?? DEFAULT_OUT);
  await mkdir(dirname(outPath), { recursive: true });
  await Bun.write(outPath, JSON.stringify(result.data, null, 2) + "\n");
  console.log(`\nWrote ${outPath}${hasErrors ? " (talks with errors left out)" : ""}`);
  return hasErrors ? 1 : 0;
}

try {
  const code = await main();
  if (code >= 0) process.exit(code);
} catch (err) {
  if (err instanceof JoplinError) {
    console.error(err.message);
    process.exit(2);
  }
  throw err;
}
