import { clearRefs, makeRefCounter, scanGeneric } from "./generic";
import { isGoogleForm, scanGoogleForm } from "./googleForms";
import type { FrameScan } from "./types";

function unreachableFrames(doc: Document): string[] {
  const result: string[] = [];
  for (const frame of Array.from(doc.querySelectorAll("iframe"))) {
    let readable = false;
    try {
      readable = !!frame.contentDocument;
    } catch {
      readable = false;
    }
    const src = frame.getAttribute("src") ?? "";
    if (!readable && src && !src.startsWith("about:") && !src.startsWith("javascript:")) {
      result.push(src);
    }
  }
  return result;
}

export function scanDocument(doc: Document): FrameScan {
  clearRefs(doc);
  const ctx = makeRefCounter();
  const google = isGoogleForm(doc);
  return {
    url: doc.location?.href ?? "",
    formType: google ? "google-forms" : "generic",
    title: doc.title,
    fields: google ? scanGoogleForm(doc, ctx) : scanGeneric(doc, ctx),
    unreachableFrames: unreachableFrames(doc),
  };
}
