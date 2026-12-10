import { defineConfig } from "wxt";
import preact from "@preact/preset-vite";

// Node 25+ defines a `localStorage` global whose getter throws unless Node was
// started with `--localstorage-file`. WXT copies every global when it imports
// entrypoints, which trips that getter and fails `wxt prepare` / `wxt build`.
try {
  void globalThis.localStorage;
} catch {
  delete (globalThis as { localStorage?: unknown }).localStorage;
}

export default defineConfig({
  srcDir: ".",
  entrypointsDir: "entrypoints",
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: ({ browser }) => ({
    name: "CFP Fill",
    description:
      "Fills conference CFP forms from your own CfpData JSON file. Never submits.",
    permissions: ["storage", "scripting", "activeTab", "tabs"],
    host_permissions: ["<all_urls>"],
    action: { default_title: "CFP Fill" },
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: "cfp-fill@example.invalid",
              strict_min_version: "128.0",
              data_collection_permissions: { required: ["none"] },
            },
          },
        }
      : {}),
  }),
});
