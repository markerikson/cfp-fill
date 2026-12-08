import { defineContentScript } from "wxt/utils/define-content-script";
import { clearHighlights, fillAll } from "../src/fill/fill";
import type { CfpPageApi } from "../src/pageApi";
import { scanDocument } from "../src/scan";
import { REF_ATTR } from "../src/scan/types";

export default defineContentScript({
  registration: "runtime",
  main() {
    const api: CfpPageApi = {
      scan: () => scanDocument(document),
      fill: (instructions) => fillAll(document, instructions),
      clear: () => clearHighlights(document),
      reveal: (ref) => {
        const element = document.querySelector<HTMLElement>(`[${REF_ATTR}="${ref}"]`);
        if (!element) return false;
        element.scrollIntoView({ block: "center", behavior: "smooth" });
        return true;
      },
    };
    globalThis.__cfpFill = api;
  },
});
