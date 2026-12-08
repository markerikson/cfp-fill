import { describe, expect, it } from "vitest";
import { buildEspansoMatches, findDuplicateTriggers, toEspansoYaml } from "../src/espanso";
import { fixtureData } from "./helpers";

describe("espanso export", () => {
  const matches = buildEspansoMatches(fixtureData());
  const triggers = matches.map((m) => m.trigger);

  it("creates link, headshot, bio, and active talk triggers", () => {
    expect(triggers).toEqual(
      expect.arrayContaining([
        ":bsky",
        ":gh",
        ":blog",
        ":headshot",
        ":bio-full",
        ":bio-medium",
        ":bio-short",
        ":debugging-renders-title",
        ":debugging-renders-abs-long",
        ":debugging-renders-abs-short",
        ":debugging-renders-outline",
        ":debugging-renders-takeaways",
        ":debugging-renders-pitch",
      ]),
    );
  });

  it("leaves out retired talks and has no duplicate triggers", () => {
    expect(triggers.some((t) => t.startsWith(":old-build-tools"))).toBe(false);
    expect(findDuplicateTriggers(matches)).toEqual([]);
  });

  it("writes YAML with escaped double-quoted strings and force_clipboard", () => {
    const yaml = toEspansoYaml([{ trigger: ":x", replace: 'line one\n"quoted" \\ two' }], "header");
    expect(yaml).toBe(
      [
        "# header",
        "matches:",
        '  - trigger: ":x"',
        '    replace: "line one\\n\\"quoted\\" \\\\ two"',
        "    force_clipboard: true",
        "",
      ].join("\n"),
    );
  });
});
