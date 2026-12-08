import { describe, expect, test } from "vitest";
import { scanDocument } from "../src/scan";
import { tidyLabel } from "../src/scan/generic";
import { extractLoadData, parseGoogleQuestions } from "../src/scan/googleForms";
import { REF_ATTR } from "../src/scan/types";
import { loadPage, readFixture } from "./helpers";

describe("generic scan", () => {
  test("finds labels from every label source", () => {
    const scan = scanDocument(loadPage("forms/plain-form.html"));
    expect(scan.formType).toBe("generic");
    expect(scan.fields.map((f) => [f.label, f.kind])).toEqual([
      ["Your name", "text"], // label[for]
      ["Email address", "email"], // wrapping label
      ["Company / organization", "text"], // aria-label
      ["Job title", "text"], // aria-labelledby
      ["GitHub profile URL", "url"], // placeholder
      ["Twitter handle", "text"], // preceding text
      ["Talk title", "text"],
      ["Abstract", "textarea"],
      ["Speaker bio (2-3 sentences, third person)", "textarea"],
      ["Audience level", "select"],
      ["Have you spoken at a conference before?", "radio"], // legend
      ["Which formats are you open to?", "checkbox"],
      ["Travel notes for the organizers", "textarea"],
      ["Slides (PDF)", "file"],
    ]);
  });

  test("skips hidden, disabled, and button-like inputs", () => {
    const labels = scanDocument(loadPage("forms/plain-form.html")).fields.map((f) => f.label);
    expect(labels).not.toContain("Hidden field");
    expect(labels).not.toContain("Legacy field");
    expect(labels.some((l) => /submit|preview/i.test(l))).toBe(false);
  });

  test("reads required, maxLength, description, and options", () => {
    const fields = scanDocument(loadPage("forms/plain-form.html")).fields;
    const byLabel = (label: string) => fields.find((f) => f.label === label)!;
    expect(byLabel("Your name").required).toBe(true);
    expect(byLabel("Abstract")).toMatchObject({ maxLength: 300, description: "Keep it under 300 characters." });
    expect(byLabel("Have you spoken at a conference before?").options).toEqual(["Yes", "No"]);
    expect(byLabel("Audience level").options).toContain("Intermediate");
  });

  test("tags elements with refs, and a rescan replaces them", () => {
    const doc = loadPage("forms/plain-form.html");
    scanDocument(doc);
    scanDocument(doc);
    expect(doc.querySelectorAll(`[${REF_ATTR}="f1"]`)).toHaveLength(1);
    expect(doc.querySelectorAll(`[${REF_ATTR}="f11"]`)).toHaveLength(2); // both radios in the group
  });
});

test("tidyLabel drops asterisks and optional markers", () => {
  expect(tidyLabel("Links  [Optional]")).toBe("Links");
  expect(tidyLabel("Notes (optional) *")).toBe("Notes");
  expect(tidyLabel("Title*")).toBe("Title");
  expect(tidyLabel("Optional extras")).toBe("Optional extras");
});

describe("JSNation (labels not tied to their inputs)", () => {
  const scan = () => scanDocument(loadPage("forms/jsnation-2027.html"));

  test("uses the label before the input, and the hint after it as the description", () => {
    const name = scan().fields.find((f) => f.label === "Full name");
    expect(name).toMatchObject({ kind: "text", required: true });
    expect(name?.description).toMatch(/^Please submit only your own talk/);
  });

  test("groups unnamed, CSS-hidden radios under the question", () => {
    const radio = scan().fields.find((f) => f.kind === "radio");
    expect(radio).toMatchObject({
      label: "Please let us know what you're submitting?",
      options: ["Talk", "Workshop"],
      required: true,
    });
  });

  test("skips the site search box and reads the required class", () => {
    const fields = scan().fields;
    expect(fields.some((f) => /search/i.test(f.label))).toBe(false);
    expect(fields.find((f) => f.label === "Previous talks")?.required).toBe(false);
    expect(fields).toHaveLength(24);
    expect(fields.find((f) => f.kind === "file")?.label).toBe("A picture of you");
  });
});

describe("custom dropdowns and counters (Devoxx-style page)", () => {
  const scan = () => scanDocument(loadPage("forms/devoxx-2027.html")).fields;

  test("scans role=combobox dropdowns whose options load on open", () => {
    const track = scan().find((f) => f.label === "Track");
    expect(track).toMatchObject({ kind: "select", required: true, lazyOptions: true });
    expect(track?.options).toBeUndefined();
    expect(track?.currentValue).toBeUndefined();
  });

  test("labels drop aria-hidden required markers", () => {
    expect(scan().map((f) => f.label)).toEqual([
      "Title",
      "Description",
      "Speakers",
      "Track",
      "Session Type",
      "Audience Level",
      "Language",
      "Elevator Pitch",
      "Notes",
      "Slide deck URL",
      "Video URL",
    ]);
  });

  test("reads max length from an 'N / M chars' counter", () => {
    const fields = scan();
    const max = (label: string) => fields.find((f) => f.label === label)?.maxLength;
    expect(max("Title")).toBe(200);
    expect(max("Description")).toBe(1500);
    expect(max("Elevator Pitch")).toBe(1000);
    expect(max("Notes")).toBeUndefined();
  });
});

describe("ConfTool-style page", () => {
  test("strips trailing '*' and reads a word counter below a rich text editor", () => {
    const fields = scanDocument(loadPage("forms/conftool-2027.html")).fields;
    expect(fields.map((f) => f.label)).toEqual([
      "Talk Title",
      "Abstract",
      "Talk Type",
      "Language",
      "Information for the organizer – for internal use only",
      "Editions",
    ]);
    const abstract = fields[1]!;
    expect(abstract).toMatchObject({ kind: "contenteditable", description: "0 / 200 words" });
    expect(abstract.maxLength).toBeUndefined();
  });
});

describe("Google Forms", () => {
  test("parses FB_PUBLIC_LOAD_DATA_", () => {
    const html = readFixture("forms/react-miami-2027.html");
    const script = /(FB_PUBLIC_LOAD_DATA_[\s\S]*?)<\/script>/.exec(html)![1]!;
    const questions = parseGoogleQuestions(extractLoadData(script));
    expect(questions).toHaveLength(17);
    expect(questions[0]).toMatchObject({ title: "Full Name", typeCode: 0, required: true });
    const bio = questions.find((q) => q.title.startsWith("Short Bio"))!;
    expect(bio.typeCode).toBe(1);
    const local = questions.find((q) => q.title.includes("South Florida"))!;
    expect(local).toMatchObject({ typeCode: 2, options: ["Yes", "No"] });
  });

  test("scans the React Miami form", () => {
    const scan = scanDocument(loadPage("forms/react-miami-2027.html"));
    expect(scan.formType).toBe("google-forms");
    expect(scan.title).toBe("React Miami Speaker Application");
    expect(scan.fields).toHaveLength(18); // 17 questions + the collected email
    expect(scan.fields[0]).toMatchObject({ label: "Email", kind: "email", required: true });
    const kinds = scan.fields.map((f) => f.kind);
    expect(kinds.filter((k) => k === "radio")).toHaveLength(4);
    expect(kinds.filter((k) => k === "textarea")).toHaveLength(5);
  });
});
