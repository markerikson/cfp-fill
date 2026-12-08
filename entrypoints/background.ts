import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

interface FirefoxSidebarApi {
  sidebarAction?: { toggle(): Promise<void> };
}

interface ChromeSidePanelApi {
  sidePanel?: { setPanelBehavior(options: { openPanelOnActionClick: boolean }): Promise<void> };
}

export default defineBackground(() => {
  const chromeApi = browser as unknown as ChromeSidePanelApi;
  if (chromeApi.sidePanel) {
    chromeApi.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    return;
  }
  const firefoxApi = browser as unknown as FirefoxSidebarApi;
  const action = browser.action ?? (browser as unknown as { browserAction: typeof browser.action }).browserAction;
  action?.onClicked.addListener(() => {
    firefoxApi.sidebarAction?.toggle().catch(() => {});
  });
});
