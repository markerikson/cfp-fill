import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  buildCfpData,
  fieldKey,
  guessPerson,
  markdownToPlain,
  parseProfileNote,
  parseSections,
  parseTalkNote,
  type Issue,
  type SourceNote,
} from "./parse";

async function fixture(name: string, title = name): Promise<SourceNote> {
  const body = await Bun.file(resolve(import.meta.dir, "fixtures", `${name}.md`)).text();
  return { id: `id-${name}`, title, body, updated_time: Date.UTC(2026, 11, 1) };
}

const messages = (issues: Issue[], level: Issue["level"]) =>
  issues.filter((i) => i.level === level).map((i) => i.message);

describe("fieldKey", () => {
  test("lowercases and joins words with underscores", () => {
    expect(fieldKey("Speaking History")).toBe("speaking_history");
    expect(fieldKey("Notes for Organizers")).toBe("notes_for_organizers");
    expect(fieldKey("Fun Facts / Hobbies")).toBe("fun_facts_hobbies");
  });
});

describe("markdownToPlain", () => {
  test("removes emphasis markers", () => {
    expect(markdownToPlain("a **bold** and *italic* and _under_ and ~~gone~~ word")).toBe(
      "a bold and italic and under and gone word",
    );
  });

  test("leaves underscores inside words and URLs alone", () => {
    expect(markdownToPlain("use snake_case_names at https://x.com/a_b_c")).toBe(
      "use snake_case_names at https://x.com/a_b_c",
    );
  });

  test("turns links into text (url)", () => {
    expect(markdownToPlain("see [the docs](https://example.com/docs) now")).toBe(
      "see the docs (https://example.com/docs) now",
    );
    expect(markdownToPlain("[https://a.com](https://a.com)")).toBe("https://a.com");
    expect(markdownToPlain("<https://a.com/x_y_z>")).toBe("https://a.com/x_y_z");
  });

  test("strips inline code backticks without touching the code", () => {
    expect(markdownToPlain("call `__init__` or `a*b*c`")).toBe("call __init__ or a*b*c");
  });

  test("keeps lists as - lines", () => {
    expect(markdownToPlain("* one\n+ two\n- three\n  * nested")).toBe("- one\n- two\n- three\n  - nested");
  });

  test("keeps a list item's emphasis-free text intact", () => {
    expect(markdownToPlain("- **Bold** start")).toBe("- Bold start");
  });

  test("collapses extra blank lines and unescapes", () => {
    expect(markdownToPlain("a\n\n\n\nb \\*not emphasis\\*")).toBe("a\n\nb *not emphasis*");
  });
});

describe("guessPerson", () => {
  test("name followed by a verb is third person", () => {
    expect(guessPerson("Robin Example is a widget engineer.")).toBe("third");
  });
  test("pronouns", () => {
    expect(guessPerson("He builds widgets and his toolkit is popular.")).toBe("third");
    expect(guessPerson("I build widgets. My toolkit is popular.")).toBe("first");
  });
  test("no signal", () => {
    expect(guessPerson("Widgets everywhere.")).toBeUndefined();
  });
});

describe("parseSections", () => {
  test("H2 fields with H3 variants and default variants", () => {
    const { fields, issues } = parseSections("## A\n\ntext a\n\n## B\n\n### One (first person)\n\nx\n\n### Two\n\ny\n");
    expect(issues).toEqual([]);
    expect(fields.map((f) => f.key)).toEqual(["a", "b"]);
    expect(fields[0].variants).toEqual([{ name: "default", markdown: "text a" }]);
    expect(fields[1].variants).toEqual([
      { name: "One", person: "first", markdown: "x" },
      { name: "Two", markdown: "y" },
    ]);
  });

  test("headings and separators inside code fences are content", () => {
    const { fields, issues } = parseSections("## A\n\n```\n## not a field\n---\n```\n");
    expect(issues).toEqual([]);
    expect(fields).toHaveLength(1);
    expect(fields[0].variants[0].markdown).toBe("```\n## not a field\n---\n```");
  });

  test("H4 stays inside the variant text", () => {
    const { fields } = parseSections("## A\n\n#### Sub\n\nbody");
    expect(fields[0].variants[0].markdown).toBe("#### Sub\n\nbody");
  });

  test("CRLF line endings", () => {
    const { fields } = parseSections("## A\r\n\r\n### V\r\n\r\ntext\r\n");
    expect(fields[0].variants[0]).toEqual({ name: "V", markdown: "text" });
  });

  test("duplicate H2 is an error", () => {
    const { issues } = parseSections("## A\n\nx\n\n## A\n\ny");
    expect(messages(issues, "error")).toEqual(['Field "A" appears more than once']);
  });
});

describe("parseTalkNote", () => {
  test("well-formed talk", async () => {
    const { talk, issues } = parseTalkNote(await fixture("talk-widgets", "Talk Proposal - Widgets"));
    expect(issues).toEqual([]);
    expect(talk).toBeDefined();
    if (!talk) return;
    expect(talk.id).toBe("widgets-at-scale");
    expect(talk.status).toBe("active");
    expect(talk.title).toBe("Widgets at Scale");
    expect(talk.meta).toEqual({
      level: "intermediate",
      format: "Workshop",
      language: "English",
      video: "https://example.com/widgets.mp4",
    });
    expect(talk.source).toEqual({
      id: "id-talk-widgets",
      title: "Talk Proposal - Widgets",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(Object.keys(talk.fields)).toEqual(["abstract", "outline", "takeaways", "pitch", "notes_for_organizers"]);

    const abstract = talk.fields.abstract;
    expect(abstract.label).toBe("Abstract");
    expect(abstract.variants.map((v) => v.name)).toEqual(["Long", "Short"]);
    expect(abstract.variants[0].isDefault).toBe(true);
    expect(abstract.variants[1].isDefault).toBeUndefined();
    expect(abstract.variants[0].text).toBe(
      "Widgets are everywhere. This talk covers how to build them, test them, and ship them\nwithout breaking production.",
    );
    expect(abstract.variants[0].markdown).toContain("**everywhere**");

    expect(talk.fields.outline.variants[0].text).toBe(
      "- Why widgets matter\n  - History\n- Building widgets\n- Shipping widgets",
    );
    expect(talk.fields.takeaways.variants).toHaveLength(1);
    expect(talk.fields.takeaways.variants[0].name).toBe("default");
    expect(talk.fields.pitch.variants[0].person).toBe("first");
    expect(talk.fields.references).toBeUndefined();
  });

  test("retired talk with a single abstract", async () => {
    const { talk, issues } = parseTalkNote(await fixture("talk-retired"));
    expect(issues).toEqual([]);
    expect(talk?.status).toBe("retired");
    expect(talk?.meta).toEqual({ level: "Intermediate", format: "Talk", language: "English" });
    expect(talk?.fields.abstract.variants[0].name).toBe("default");
  });

  test("broken talk reports every layout error and is not exported", async () => {
    const { talk, issues } = parseTalkNote(await fixture("talk-broken"));
    expect(talk).toBeUndefined();
    expect(messages(issues, "error").sort()).toEqual(
      [
        'H3 "Stray variant" appears before any H2',
        '"---" separator inside field "Abstract"',
        'Field "Outline" has text before its first H3; that text would be lost',
        "Meta has no id",
        "Missing ## Title",
      ].sort(),
    );
    expect(messages(issues, "warning")).toEqual(["Text before the first H2 is ignored"]);
  });

  test("bad id and status", () => {
    const { issues } = parseTalkNote({
      id: "n",
      title: "t",
      body: "## Meta\n\n- id: Not Kebab\n- status: maybe\n\n## Title\n\nT\n\n## Abstract\n\nA",
    });
    expect(messages(issues, "error")).toEqual([
      'Meta id "Not Kebab" is not kebab-case',
      'Meta status "maybe" must be "active" or "retired"',
    ]);
  });

  test("missing Meta and Abstract", () => {
    const { issues } = parseTalkNote({ id: "n", title: "t", body: "## Title\n\nT" });
    expect(messages(issues, "error")).toEqual(["Missing ## Meta", "Missing ## Abstract"]);
  });

  test("long variants warn", () => {
    const body = `## Meta\n\n- id: x\n\n## Title\n\nT\n\n## Abstract\n\n${"a".repeat(5001)}`;
    const { talk, issues } = parseTalkNote({ id: "n", title: "t", body });
    expect(talk).toBeDefined();
    expect(messages(issues, "warning")).toEqual(["Abstract: 5001 chars (over 5000)"]);
  });
});

describe("parseProfileNote", () => {
  test("profile fixture", async () => {
    const { profile, issues } = parseProfileNote(await fixture("profile", "Bio"));
    expect(messages(issues, "error")).toEqual([]);
    expect(messages(issues, "warning")).toEqual([
      'Bio → Guessed: person not declared, guessed "third"',
      "Credentials → Short: empty variant, not exported",
      'Headshots: "alt3" has no value',
      'Contact: unknown key "phone"',
    ]);
    expect(profile).toBeDefined();
    if (!profile) return;

    expect(profile.contact.name).toBe("Robin Example");
    expect(profile.contact.pronouns).toBe("they/them");
    expect(profile.headshots).toEqual({
      default: "https://example.com/headshot.jpg",
      alt2: "https://example.com/headshot2.jpg",
    });
    expect(Object.keys(profile.headshots)[0]).toBe("default");
    expect(profile.links).toEqual({
      bluesky: "https://bsky.app/profile/robin.example",
      github: "https://github.com/robin-example",
    });

    expect(Object.keys(profile.fields)).toEqual(["bio", "speaking_history", "credentials", "fun_facts"]);
    const bio = profile.fields.bio.variants;
    expect(bio.map((v) => [v.name, v.person])).toEqual([
      ["Full", "third"],
      ["Short", "first"],
      ["Guessed", "third"],
    ]);
    expect(bio[0].text).toBe(
      "Robin Example is a Staff Widget Engineer at Example Corp (https://example.com). They maintain the widget toolkit and write at https://blog.example.com/some_long_post.",
    );
    expect(bio[1].text).toBe("I build widgets and I write about use_widget hooks.");
    expect(profile.fields.speaking_history.label).toBe("Speaking History");
    expect(profile.fields.speaking_history.variants[0].text).toBe(
      "I've spoken at:\n\n- WidgetConf 2025\n- Example Summit 2026",
    );
    expect(profile.fields.credentials.variants.map((v) => v.name)).toEqual(["Long"]);
    expect(profile.fields.fun_facts.variants[0].text).toBe("I collect stamps vintage keyboards.");
    expect(profile.fields.private_notes).toBeUndefined();
  });
});

describe("buildCfpData", () => {
  const now = new Date("2026-12-07T12:00:00Z");

  test("full export from fixtures", async () => {
    const result = buildCfpData(
      {
        profiles: [await fixture("profile")],
        talks: [await fixture("talk-widgets"), await fixture("talk-retired"), await fixture("talk-broken")],
      },
      now,
    );
    expect(result.data?.schemaVersion).toBe(1);
    expect(result.data?.generatedAt).toBe("2026-12-07T12:00:00.000Z");
    expect(result.data?.talks.map((t) => t.id)).toEqual(["old-gadgets", "widgets-at-scale"]);
    expect(result.issues.some((i) => i.level === "error" && i.note === "talk-broken")).toBe(true);
  });

  test("no profile note", () => {
    const result = buildCfpData({ profiles: [], talks: [] }, now);
    expect(result.data).toBeUndefined();
    expect(messages(result.issues, "error")).toEqual(["No note tagged cfp-profile"]);
  });

  test("two profile notes", async () => {
    const p = await fixture("profile");
    const result = buildCfpData({ profiles: [p, { ...p, title: "Other" }], talks: [] }, now);
    expect(result.data).toBeUndefined();
    expect(messages(result.issues, "error")).toEqual(['2 notes tagged cfp-profile: "profile", "Other"']);
  });

  test("duplicate talk ids keep the first by title", async () => {
    const talk = await fixture("talk-retired");
    const result = buildCfpData(
      { profiles: [await fixture("profile")], talks: [{ ...talk, title: "B copy" }, { ...talk, title: "A original" }] },
      now,
    );
    expect(result.data?.talks.map((t) => t.source?.title)).toEqual(["A original"]);
    expect(messages(result.issues, "error")).toEqual(['Duplicate talk id "old-gadgets" (also used by "A original")']);
  });
});
