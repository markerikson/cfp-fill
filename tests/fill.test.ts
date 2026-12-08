import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fillAll, type FillInstruction } from "../src/fill/fill";
import { safeClick, UnsafeClickError } from "../src/fill/safeClick";
import { buildPlan } from "../src/match/plan";
import { scanDocument } from "../src/scan";
import { fixtureData, loadPage } from "./helpers";

interface Watch {
  submits: number;
  clicked: Element[];
  enterKeys: number;
  formSubmitCalls: number;
}

let watch: Watch;
const cleanups: (() => void)[] = [];

beforeEach(() => {
  watch = { submits: 0, clicked: [], enterKeys: 0, formSubmitCalls: 0 };
  const onSubmit = (event: Event) => {
    watch.submits++;
    event.preventDefault();
  };
  const onClick = (event: Event) => watch.clicked.push(event.target as Element);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter") watch.enterKeys++;
  };
  document.addEventListener("submit", onSubmit, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKey, true);
  const submit = vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(() => {
    watch.formSubmitCalls++;
  });
  const requestSubmit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {
    watch.formSubmitCalls++;
  });
  cleanups.push(() => {
    document.removeEventListener("submit", onSubmit, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
    submit.mockRestore();
    requestSubmit.mockRestore();
  });
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function isButtonLike(element: Element): boolean {
  return (
    element.closest("button, a, [role=button], [role=link]") !== null ||
    (element.tagName === "INPUT" && /^(submit|button|image|reset)$/i.test(element.getAttribute("type") ?? ""))
  );
}

function expectNoSubmitPath() {
  expect(watch.submits).toBe(0);
  expect(watch.formSubmitCalls).toBe(0);
  expect(watch.enterKeys).toBe(0);
  expect(watch.clicked.filter(isButtonLike)).toEqual([]);
}

/** Builds Fill instructions for every planned row, plus "Yes" for every Yes/No question. */
function instructionsFor(page: string): { doc: Document; instructions: FillInstruction[] } {
  const doc = loadPage(page);
  const data = fixtureData();
  const fields = scanDocument(doc).fields.map((f) => ({ ...f, frameId: 0 }));
  const plan = buildPlan(fields, { data, talk: data.talks[0]! });
  const instructions: FillInstruction[] = [];
  fields.forEach((field, index) => {
    const value = plan.rows[index]!.value ?? (field.options?.includes("Yes") ? "Yes" : undefined);
    if (value === undefined || field.kind === "file") return;
    instructions.push({ ref: field.ref, kind: field.kind, value, ...(field.maxLength ? { maxLength: field.maxLength } : {}) });
  });
  return { doc, instructions };
}

describe("Fill never submits", () => {
  test.each([
    "forms/plain-form.html",
    "forms/react-miami-2027.html",
    "forms/jsnation-2027.html",
  ])("%s", async (page) => {
    const { doc, instructions } = instructionsFor(page);
    expect(instructions.length).toBeGreaterThan(5);
    const results = await fillAll(doc, instructions);
    expectNoSubmitPath();
    const failed = results.filter((r) => !r.ok);
    // Google's ARIA radios only change state when Google's own scripts run, which they don't here.
    expect(failed).toEqual([]);
  });

  test("a file instruction is refused", async () => {
    const doc = loadPage("forms/plain-form.html");
    const fields = scanDocument(doc).fields;
    const file = fields.find((f) => f.kind === "file")!;
    const [result] = await fillAll(doc, [{ ref: file.ref, kind: "file", value: "x" }]);
    expect(result).toMatchObject({ ok: false, message: "File inputs are never filled" });
  });

  test("safeClick refuses buttons, links, and anything inside them", () => {
    const doc = loadPage("forms/plain-form.html");
    const refused = [
      doc.querySelector("#send")!,
      doc.querySelector("#preview")!,
      doc.querySelector("input[type=submit]")!,
      doc.querySelector("a")!,
      doc.querySelector("form")!,
    ];
    for (const element of refused) expect(() => safeClick(element)).toThrow(UnsafeClickError);
    const span = doc.createElement("span");
    span.setAttribute("role", "radio");
    doc.querySelector("#send")!.appendChild(span);
    expect(() => safeClick(span)).toThrow(UnsafeClickError);
    expectNoSubmitPath();
  });
});

describe("plain form values", () => {
  test("text, select, radio, checkbox", async () => {
    const doc = loadPage("forms/plain-form.html");
    const fields = scanDocument(doc).fields;
    const ref = (label: string) => fields.find((f) => f.label === label)!.ref;
    const results = await fillAll(doc, [
      { ref: ref("Your name"), kind: "text", value: "Alex Example" },
      { ref: ref("Audience level"), kind: "select", value: "Advanced" },
      { ref: ref("Have you spoken at a conference before?"), kind: "radio", value: "No" },
      { ref: ref("Which formats are you open to?"), kind: "checkbox", value: "Talk, Workshop" },
      { ref: ref("Talk title"), kind: "text", value: "Short title", maxLength: 80 },
    ]);
    expect(results.every((r) => r.ok && r.verified)).toBe(true);
    const form = doc.querySelector("form")!;
    const values = new FormData(form);
    expect(values.get("name")).toBe("Alex Example");
    expect(values.get("level")).toBe("adv");
    expect(values.get("spoken")).toBe("no");
    expect(values.getAll("format")).toEqual(["talk", "workshop"]);
    expect(doc.querySelector(".cfp-fill-counter")?.textContent).toBe("11 / 80");
    expectNoSubmitPath();
  });
});

describe("React-controlled form", () => {
  test("native setter updates React state", async () => {
    const seen: string[] = [];
    function Form() {
      const [title, setTitle] = useState("");
      const [abstract, setAbstract] = useState("");
      seen.push(`${title}|${abstract}`);
      return createElement(
        "form",
        { onSubmit: (event: Event) => event.preventDefault() },
        createElement("label", { htmlFor: "t" }, "Talk title"),
        createElement("input", { id: "t", value: title, onChange: (e: { target: HTMLInputElement }) => setTitle(e.target.value) }),
        createElement("label", { htmlFor: "a" }, "Abstract"),
        createElement("textarea", {
          id: "a",
          value: abstract,
          onChange: (e: { target: HTMLTextAreaElement }) => setAbstract(e.target.value),
        }),
        createElement("button", { type: "submit" }, "Submit"),
      );
    }

    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = "<div id=root></div>";
    const root = createRoot(document.getElementById("root")!);
    await act(async () => root.render(createElement(Form)));

    const fields = scanDocument(document).fields;
    expect(fields.map((f) => f.label)).toEqual(["Talk title", "Abstract"]);
    await act(async () => {
      await fillAll(document, [
        { ref: fields[0]!.ref, kind: "text", value: "Why Did That Render?" },
        { ref: fields[1]!.ref, kind: "textarea", value: "A field guide." },
      ]);
    });
    expect(seen.at(-1)).toBe("Why Did That Render?|A field guide.");
    expect((document.getElementById("t") as HTMLInputElement).value).toBe("Why Did That Render?");
    expectNoSubmitPath();
    await act(async () => root.unmount());
  });
});
