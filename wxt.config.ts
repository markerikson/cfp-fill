import { defineConfig } from "wxt";
import preact from "@preact/preset-vite";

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
