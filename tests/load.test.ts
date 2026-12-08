import { describe, expect, test } from "vitest";
import { loadCfpData, loadCfpJson, textStats, variantKey } from "../src/load";
import { fixtureData, readFixture } from "./helpers";

describe("loadCfpData", () => {
  test("loads the fixture and fills defaults", () => {
    const data = fixtureData();
    expect(data.talks.map((t) => [t.id, t.status])).toEqual([
      ["debugging-renders", "active"],
      ["state-patterns", "active"],
      ["old-build-tools", "retired"],
    ]);
    const bio = data.profile.fields.bio!;
    expect(bio.variants.map((v) => [v.key, v.isDefault])).toEqual([
      ["full", false],
      ["medium", true],
      ["short", false],
      ["first-person", false],
    ]);
    const statePatterns = data.talks[1]!.fields.abstract!;
    expect(statePatterns.variants[0]!.isDefault).toBe(true);
    const unnamed = data.profile.fields.speaking_history!.variants[0]!;
    expect(unnamed.key).toBe("default");
    expect(unnamed.isDefault).toBe(true);
  });

  test("computes text stats per variant", () => {
    expect(textStats("One sentence. Two sentences! Three?")).toEqual({ chars: 35, words: 5, sentences: 3 });
    expect(textStats("Dr. Smith works at Example Inc. on tools.").sentences).toBe(1);
    expect(fixtureData().profile.fields.bio!.variants[2]!.stats.sentences).toBe(1);
  });

  test("rejects a wrong schema version", () => {
    const raw = JSON.parse(readFixture("cfp-data.json"));
    raw.schemaVersion = 2;
    const result = loadCfpData(raw);
    expect(result.ok).toBe(false);
  });

  test("rejects duplicate talk ids", () => {
    const raw = JSON.parse(readFixture("cfp-data.json"));
    raw.talks[1].id = raw.talks[0].id;
    const result = loadCfpData(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toMatch(/debugging-renders/);
  });

  test("rejects malformed JSON without throwing", () => {
    expect(loadCfpJson("{ nope").ok).toBe(false);
  });

  test("variant keys", () => {
    expect(variantKey("First Person")).toBe("first-person");
    expect(variantKey("Long")).toBe("long");
    expect(variantKey("Why does this matter?")).toBe("why-does-this-matter");
    expect(variantKey("Q&A (short)")).toBe("qa-short");
  });
});
