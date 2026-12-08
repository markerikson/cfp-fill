import { describe, expect, test } from "vitest";
import { buildPlan, validatePlan, type ScannedField } from "../src/match/plan";
import { closestOption, isYesNo, matchRule } from "../src/match/rules";
import { chooseVariant, parseLengthHint } from "../src/match/variants";
import { scanDocument } from "../src/scan";
import type { FieldKind } from "../src/scan/types";
import { fixtureData, loadPage } from "./helpers";

const target = (label: string, kind: FieldKind = "text", description?: string) =>
  matchRule({ label, kind, ...(description ? { description } : {}) })?.rule.target;

describe("rules", () => {
  test.each([
    ["Full Name", "profile.contact.name"],
    ["First name", "profile.contact.first_name"],
    ["Last name", "profile.contact.last_name"],
    ["Email", "profile.contact.email"],
    ["Company (Fill in 'N/A' if necessary)", "profile.contact.company"],
    ["Role at Company (Fill in 'N/A' if necessary)", "profile.contact.role"],
    ["Job title", "profile.contact.role"],
    ["Professional Title", "profile.contact.role"],
    ["LinkedIn/Twitter/Personal Website", "profile.links.blog"],
    ["Bluesky handle", "profile.links.bluesky"],
    ["GitHub", "profile.links.github"],
    ["Link to Headshot", "profile.headshots.default"],
    ["Talk Title", "talk.title"],
    ["Link to Video Summary (roughly 2 minutes)", "talk.meta.video"],
    ["Where else have you presented?", "profile.links.talks"],
    ["Links to previous talks", "profile.links.talks"],
    ["Describe your speaking experience", "profile.speaking_history"],
    ["First & Last Name", "profile.contact.name"],
    ["Preferred pronoun", "profile.contact.pronouns"],
    ["Gender (used for statistical purposes only)", "profile.contact.gender"],
    ["Whatsapp/Telegram Number", "profile.contact.phone"],
    ["Tell us about yourself", "profile.bio"],
    ["Who are you?", "profile.bio"],
  ])("%s -> %s", (label, expected) => {
    expect(target(label)).toBe(expected);
  });

  test.each([
    ["Short Bio (3 - 5 sentences, third person)", "profile.bio"],
    ["Talk Description (3 - 7 sentences)", "talk.abstract"],
    ["Abstract", "talk.abstract"],
    ["Talk Overview (Rough outline of your talk including key points and take aways)", "talk.outline+talk.takeaways"],
    ["Outline", "talk.outline"],
    ["Key takeaways", "talk.takeaways"],
    ["Why do you think this talk will be beneficial to React developers?", "talk.pitch"],
    ["Other talks you've given", "profile.links.talks"],
  ])("%s -> %s (textarea)", (label, expected) => {
    expect(target(label, "textarea")).toBe(expected);
  });

  test("value rules do not match choice questions", () => {
    expect(target("Are you based in the United States?", "radio")).toBeUndefined();
    expect(target("Audience level", "select")).toBe("talk.meta.level");
  });

  test("notes to the organizers match no rule, even with a talk-like description", () => {
    expect(
      target(
        "Details for the selection committee",
        "text",
        "What are the main takeaways you envision for attendees and viewers?",
      ),
    ).toBeUndefined();
    expect(target("Information for the organizer – for internal use only", "textarea")).toBeUndefined();
    expect(target("Anything else you'd like us to know?", "textarea")).toBeUndefined();
    expect(target("Topic Area", "textarea", "Tell us why you are qualified")).toBeUndefined();
  });

  test("falls back to label plus description", () => {
    expect(target("Tell us more", "textarea", "Your talk abstract")).toBe("talk.abstract");
  });

  test("closest option", () => {
    expect(closestOption("Intermediate", ["Beginner", "Intermediate", "Advanced"])).toBe("Intermediate");
    expect(closestOption("Intro", ["Beginner friendly", "Advanced"])).toBe("Beginner friendly");
    expect(closestOption("Deep dive", ["Level 1", "Advanced (300+)"])).toBe("Advanced (300+)");
    expect(closestOption("Elsewhere", ["Yes", "No"])).toBeUndefined();
    expect(closestOption("Talk", ["Lightning talk (12 min.)", "Workshop (3.5 h.)"])).toBeUndefined();
    expect(closestOption("Lightning talk", ["Talk", "Lightning talk (12 min.)"])).toBe("Lightning talk (12 min.)");
    expect(closestOption("United States", ["Uganda", "United Kingdom", "United States"])).toBe("United States");
  });

  test("closestOption maps none to no-restriction options", () => {
    expect(closestOption("None", ["Vegetarian", "Vegan", "No restrictions"])).toBe("No restrictions");
    expect(closestOption("none", ["Vegan", "N/A"])).toBe("N/A");
    expect(closestOption("None", ["Yes", "No"])).toBe("No");
    expect(closestOption("None", ["Vegetarian", "Vegan"])).toBeUndefined();
  });

  test("closestOption matches shirt sizes as whole words", () => {
    expect(closestOption("L", ["Small", "Medium", "Large", "Extra Large"])).toBe("Large");
    expect(closestOption("XL", ["Small", "Medium", "Large", "Extra Large"])).toBe("Extra Large");
    expect(closestOption("Large", ["S", "M", "L", "XL"])).toBe("L");
    expect(closestOption("M", ["Unisex S", "Unisex M", "Unisex L"])).toBe("Unisex M");
    expect(closestOption("Medium", ["S", "M", "L"])).toBe("M");
  });

  test("yes/no detection", () => {
    expect(isYesNo({ options: ["Yes", "No"] })).toBe(true);
    expect(isYesNo({ options: ["Beginner", "Advanced"] })).toBe(false);
  });
});

describe("variant choice", () => {
  const data = fixtureData();
  const bio = data.profile.fields.bio!;
  const abstract = data.talks[0]!.fields.abstract!;
  const choose = (label: string, textField = bio, maxLength?: number) =>
    chooseVariant({ label, ...(maxLength ? { maxLength } : {}) }, textField).variant.key;

  test("maxLength picks the longest variant that fits", () => {
    expect(choose("Abstract", abstract, 300)).toBe("short");
    expect(choose("Abstract", abstract, 5000)).toBe("long");
  });

  test("nothing fits: shortest, flagged", () => {
    const choice = chooseVariant({ label: "Abstract", maxLength: 20 }, abstract);
    expect(choice.variant.key).toBe("short");
    expect(choice.flags.length).toBeGreaterThan(0);
  });

  test("short and brief pick the shortest", () => {
    expect(choose("Short bio")).toBe("short");
    expect(choose("Brief bio")).toBe("short");
  });

  test("sentence ranges prefer the default when it is in range", () => {
    expect(choose("Bio (3 - 5 sentences)")).toBe("medium");
    expect(choose("Bio (4 - 6 sentences)")).toBe("full");
  });

  test("one sentence picks a one-sentence variant", () => {
    expect(choose("Bio in one sentence")).toBe("short");
  });

  test("word and character limits pick the longest that fits", () => {
    expect(choose("Bio (max 40 words)")).toBe("medium");
    expect(choose("Bio (100 characters)")).toBe("short");
  });

  test("person filter", () => {
    expect(choose("Bio, in first person")).toBe("first-person");
    expect(choose("Short Bio (3 - 5 sentences, third person)")).toBe("medium");
  });

  test("otherwise the default", () => {
    expect(choose("Bio")).toBe("medium");
  });

  test("length hint parsing", () => {
    expect(parseLengthHint("3 - 7 sentences")).toEqual({ measure: "sentences", min: 3, max: 7 });
    expect(parseLengthHint("one to two sentences")).toEqual({ measure: "sentences", min: 1, max: 2 });
    expect(parseLengthHint("500 characters")).toEqual({ measure: "chars", max: 500 });
    expect(parseLengthHint("Tell us about you")).toBeUndefined();
  });
});

function scanFixture(page: string): ScannedField[] {
  return scanDocument(loadPage(page)).fields.map((f) => ({ ...f, frameId: 0 }));
}

describe("plan", () => {
  const data = fixtureData();
  const ctx = { data, talk: data.talks[0]! };

  test("React Miami: every text field except event-specific ones maps by rules", () => {
    const fields = scanFixture("forms/react-miami-2027.html");
    const plan = buildPlan(fields, ctx);
    const unmatched = fields
      .filter((f) => f.kind === "text" || f.kind === "textarea" || f.kind === "email")
      .filter((f) => plan.rows.find((r) => r.ref === f.ref)?.value === undefined)
      .map((f) => f.label);
    expect(unmatched).toEqual([
      "Is there anything else you'd like to share with us to help us understand your proposal as best as possible?",
    ]);
    const reasons = plan.attention.map((a) => a.reason);
    expect(reasons.filter((r) => r.startsWith("Yes/No"))).toHaveLength(4);
  });

  test("JSNation: rules by label", () => {
    const fields = scanFixture("forms/jsnation-2027.html");
    const plan = buildPlan(fields, ctx);
    const rule = (label: string) => plan.rows[fields.findIndex((f) => f.label === label)]?.ruleId;
    expect(rule("Talk/Workshop title")).toBe("talk-title");
    expect(rule("Your talk/workshop is addressed to")).toBe("level");
    expect(rule("Country and city where you live")).toBe("location");
    expect(rule("Company name and work title")).toBe("company-and-role");
    expect(rule("Previous talks")).toBe("past-talks");
    expect(rule("My company/employer could be interested in sponsoring the event")).toBeUndefined();
    expect(rule("Do you have any diet/allergy?")).toBe("diet");
    expect(rule("What is your t-shirt size?")).toBe("tshirt");
    const level = plan.rows[fields.findIndex((f) => f.label === "Your talk/workshop is addressed to")];
    expect(level?.value).toBe("Intermediate developer");
    const value = (label: string) => plan.rows[fields.findIndex((f) => f.label === label)]?.value;
    expect(rule("Please let us know what you're submitting?")).toBe("format");
    expect(value("Please let us know what you're submitting?")).toBe("Talk");
    expect(rule("Talk type")).toBe("talk-type");
    expect(value("Talk type")).toBe("Deep dive");
  });

  test("format rule matches common wordings", () => {
    const rule = (label: string) => matchRule({ label, kind: "radio" })?.rule.id;
    expect(rule("Talk or workshop?")).toBe("format");
    expect(rule("Session format")).toBe("format");
    expect(rule("Submission type")).toBe("format");
    expect(rule("Type of talk")).toBe("talk-type");
    expect(matchRule({ label: "Session format", kind: "textarea" })).toBeUndefined();
  });

  test("t-shirt size as a dropdown picks the matching option", () => {
    const field: ScannedField = {
      ref: "f1",
      frameId: 0,
      label: "T-shirt size",
      kind: "select",
      options: ["S", "M", "L", "XL"],
      required: false,
    };
    expect(buildPlan([field], ctx).rows[0]).toMatchObject({ ruleId: "tshirt", value: "L" });
  });

  test("a composite of plain values joins with a comma", () => {
    const field = { ref: "f1", frameId: 0, label: "Company name and work title", kind: "text", required: false } as const;
    const row = buildPlan([field], ctx).rows[0]!;
    const { company, role } = data.profile.contact;
    expect(row.value).toBe(`${company}, ${role}`);
  });

  const field = (label: string, kind: FieldKind, extra: Partial<ScannedField> = {}): ScannedField => ({
    ref: label,
    frameId: 0,
    label,
    kind,
    required: false,
    ...extra,
  });

  test("a Name field next to a Surname field gets the first name", () => {
    const rows = buildPlan([field("Name", "text"), field("Surname", "text")], ctx).rows;
    const [first, ...rest] = data.profile.contact.name!.split(" ");
    expect(rows.map((r) => r.value)).toEqual([first, rest.join(" ")]);
    expect(buildPlan([field("Name", "text")], ctx).rows[0]?.value).toBe(data.profile.contact.name);
    expect(buildPlan([field("First & Last Name", "text")], ctx).rows[0]?.value).toBe(data.profile.contact.name);
  });

  test("Yes/No questions are never matched by rules, even through the description", () => {
    const flight = field("My company / employer can cover my flight expenses", "radio", {
      options: ["Yes", "No"],
      description: "If so, we can provide a Bronze level of Sponsorship.",
    });
    const plan = buildPlan([flight], ctx);
    expect(plan.rows[0]?.value).toBeUndefined();
    expect(plan.attention[0]?.reason).toMatch(/^Yes\/No/);
  });

  test("talk type options with lengths: picks the type, never a lightning talk for a talk", () => {
    const options = [
      "Introduction / Overview (35 min.)",
      "In depth (35 min.)",
      "Case study (35 min.)",
      "Lightning talk (12 min.)",
      "Workshop (3.5 h.)",
    ];
    const row = buildPlan([field("Talk type", "select", { options })], ctx).rows[0];
    expect(row).toMatchObject({ ruleId: "format", value: "In depth (35 min.)" });
    const noType = { data, talk: { ...ctx.talk, meta: { format: "Talk" } } };
    expect(buildPlan([field("Talk type", "select", { options })], noType).rows[0]?.value).toBeUndefined();
    const workshop = { data, talk: { ...ctx.talk, meta: { format: "Workshop" } } };
    expect(buildPlan([field("Talk type", "select", { options })], workshop).rows[0]?.value).toBe(
      "Workshop (3.5 h.)",
    );
  });

  test("a Links textarea gets every link, one per line", () => {
    const row = buildPlan([field("Links", "textarea")], ctx).rows[0]!;
    expect(row.value?.split("\n")).toHaveLength(Object.keys(data.profile.links).length);
    expect(row.value).toContain(`GitHub: ${data.profile.links.github}`);
    expect(buildPlan([field("Links", "text")], ctx).rows[0]?.value).toBeUndefined();
  });

  test("overview field joins outline and takeaways", () => {
    const fields = scanFixture("forms/react-miami-2027.html");
    const overview = fields.find((f) => f.label.startsWith("Talk Overview"))!;
    const row = buildPlan([overview], ctx).rows[0]!;
    expect(row.value).toContain("1. How the framework decides");
    expect(row.value).toContain("\n\n- Understand when and why");
  });

  test("saved mappings win over rules", () => {
    const fields = scanFixture("forms/plain-form.html");
    const plan = buildPlan(fields, ctx, {
      lookup: (field) =>
        field.label === "Travel notes for the organizers"
          ? { literal: "Flying in from Springfield" }
          : field.label === "Abstract"
            ? { address: "talk.pitch" }
            : undefined,
    });
    const byLabel = (label: string) => plan.rows[fields.findIndex((f) => f.label === label)]!;
    expect(byLabel("Travel notes for the organizers")).toMatchObject({ source: "saved", value: "Flying in from Springfield" });
    expect(byLabel("Abstract").address).toBe("talk.pitch#default");
  });

  test("choice targets resolve to real options", () => {
    const fields = scanFixture("forms/plain-form.html");
    const plan = buildPlan(fields, ctx);
    const level = plan.rows[fields.findIndex((f) => f.label === "Audience level")]!;
    expect(level.value).toBe("Intermediate");
  });

  test("Devoxx-style dropdowns: values pass through to be picked at fill time", () => {
    const fields = scanFixture("forms/devoxx-2027.html");
    const plan = buildPlan(fields, ctx);
    const row = (label: string) => plan.rows[fields.findIndex((f) => f.label === label)]!;
    expect(row("Session Type")).toMatchObject({ ruleId: "format", value: "Talk" });
    expect(row("Audience Level")).toMatchObject({ ruleId: "level", value: "Intermediate" });
    expect(row("Language")).toMatchObject({ ruleId: "language", value: "English" });
    expect(row("Track").value).toBeUndefined();
    expect(row("Title")).toMatchObject({ ruleId: "talk-title" });
    expect(row("Elevator Pitch")).toMatchObject({ ruleId: "pitch" });
    expect(validatePlan(plan.rows, fields).errors).toEqual([]);
  });

  test("ConfTool: a 'Talk Type' offering formats fills the format", () => {
    const fields = scanFixture("forms/conftool-2027.html");
    const plan = buildPlan(fields, ctx);
    const row = (label: string) => plan.rows[fields.findIndex((f) => f.label === label)]!;
    expect(row("Talk Type")).toMatchObject({ ruleId: "format", value: "Session" });
    expect(row("Language")).toMatchObject({ ruleId: "language", value: "english" });
    expect(row("Information for the organizer – for internal use only").value).toBeUndefined();
  });

  test("a 'Talk type' offering styles stays on talk.meta.type", () => {
    const options = ["Case study", "Deep dive", "Inspirational"];
    expect(matchRule({ label: "Talk type", kind: "select", options })?.rule.id).toBe("talk-type");
    expect(
      matchRule({ label: "Talk type", kind: "select", options: ["Keynote", "Workshop", "Session"] })?.rule.id,
    ).toBe("format");
  });

  test("country names match common abbreviations", () => {
    expect(closestOption("USA", ["Canada", "United States of America"])).toBe("United States of America");
    expect(closestOption("United States", ["UK", "US"])).toBe("US");
    expect(closestOption("Talk", ["Keynote", "Workshop", "Session"])).toBe("Session");
  });

  test("validatePlan blocks bad rows", () => {
    const fields = scanFixture("forms/plain-form.html");
    const ref = (label: string) => fields.find((f) => f.label === label)!.ref;
    const row = (label: string, value: string) => ({ frameId: 0, ref: ref(label), value, source: "manual" as const, flags: [] });
    const { errors, warnings } = validatePlan(
      [
        row("Audience level", "Expert"),
        row("Slides (PDF)", "C:/slides.pdf"),
        row("Which formats are you open to?", "Talk, Keynote"),
        row("Talk title", "x".repeat(100)),
        { frameId: 0, ref: "f999", value: "x", source: "manual", flags: [] },
        row("Your name", "A"),
        row("Your name", "B"),
      ],
      fields,
    );
    expect(errors.map((e) => e.problem)).toEqual([
      '"Expert" is not an option',
      "File inputs are never filled",
      "Not options: Keynote",
      "No such field on the page",
      "Two rows fill the same field",
    ]);
    expect(warnings.map((w) => w.problem)).toEqual(["100 characters; the field allows 80"]);
  });
});
