import { videoIdFromPageUrl } from "@/lib/captions/urls";
import { onMessage, sendMessage } from "@/lib/messaging";
import type { PanelApi, PanelStore } from "@/lib/panel/store";
import {
  describeModeItem,
  getDescribeMode,
  getNarrationSettings,
  narrationItem,
  updateNarrationSettings,
} from "@/lib/settings";

const ALL_URLS = { origins: ["<all_urls>"] };
const PLAYBACK_POLL_MS = 400;
const STATUS_POLL_MS = 3000;
const BUDGET_POLL_MS = 30_000;
/** At most one budget refresh this often after describe results. */
const BUDGET_MIN_GAP_MS = 5000;

/** The panel's side effects, through the extension APIs. */
export function createBrowserApi(store: () => PanelStore): PanelApi {
  return {
    saveSettings: (patch) => updateNarrationSettings(patch),
    saveMode: (mode) => describeModeItem.setValue(mode),
    async seek(time) {
      const tabId = store().getState().tabId;
      if (tabId === null) return false;
      return sendMessage("seekTo", { time }, tabId);
    },
    requestCapturePermission: () => browser.permissions.request(ALL_URLS),
    openShortcutSettings() {
      // chrome:// links can't be followed from an extension page; tabs.create can open them.
      void browser.tabs.create({ url: "chrome://extensions/shortcuts" });
    },
    async refreshBudget() {
      const outcome = await sendMessage("getBudget", undefined).catch((error: unknown) => ({
        ok: false as const,
        error: { message: error instanceof Error ? error.message : String(error) },
      }));
      if (outcome.ok) store().getState().setBudget(outcome.budget);
      else store().getState().setBudget(null, outcome.error.message);
    },
    download(filename, text, type) {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  };
}

/**
 * Follows the active tab of the panel's window and keeps the store in sync with its content
 * script (state pushes plus a light poll for playback position), storage and Chrome settings.
 */
export async function connectPanel(store: PanelStore, api: PanelApi): Promise<() => void> {
  const s = () => store.getState();
  const cleanups: Array<() => void> = [];
  const windowId = (await browser.windows.getCurrent()).id;
  // `sidepanel.html?tabId=123` follows one tab from any window (automated checks, or a detached
  // panel); the side panel itself follows its window's active tab.
  const pinned = Number(new URLSearchParams(location.search).get("tabId"));
  const pinnedTabId = Number.isInteger(pinned) && pinned > 0 ? pinned : null;
  let generation = 0;

  const isCurrent = (tabId: number | undefined) => tabId !== undefined && tabId === s().tabId;

  async function follow(tab: Browser.tabs.Tab | undefined) {
    const tabId = tab?.id ?? null;
    const onVideoPage = !!tab?.url && videoIdFromPageUrl(tab.url) !== null;
    s().setTab(tabId, onVideoPage);
    const gen = ++generation;
    if (tabId === null || !onVideoPage) return;
    const ask = <T>(promise: Promise<T>) =>
      promise.then(
        (value) => ({ ok: true as const, value }),
        () => ({ ok: false as const }),
      );
    const [caption, description, narration, frame] = await Promise.all([
      ask(sendMessage("getCaptionState", undefined, tabId)),
      ask(sendMessage("getDescriptionState", undefined, tabId)),
      ask(sendMessage("getNarrationState", undefined, tabId)),
      ask(sendMessage("getFrameStatus", undefined, tabId)),
    ]);
    if (gen !== generation) return;
    s().setTabReady(caption.ok);
    if (caption.ok) s().setCaption(caption.value);
    if (description.ok) s().setDescription(description.value);
    if (narration.ok) s().setNarration(narration.value);
    if (frame.ok) s().setFrame(frame.value);
  }

  const followActive = async () => {
    if (pinnedTabId !== null) {
      await follow(await browser.tabs.get(pinnedTabId).catch(() => undefined));
      return;
    }
    const [tab] = await browser.tabs.query({ active: true, windowId });
    await follow(tab);
  };

  // Pushed by the content script; only the followed tab counts.
  const pushed = <T>(apply: (data: T) => void) => {
    return ({ data, sender }: { data: T; sender: Browser.runtime.MessageSender }) => {
      if (!isCurrent(sender.tab?.id)) return;
      if (s().tabReady !== true) s().setTabReady(true);
      apply(data);
    };
  };
  let lastBudgetRefresh = 0;
  cleanups.push(
    onMessage(
      "captionStateChanged",
      pushed((state) => s().setCaption(state)),
    ),
    onMessage(
      "descriptionStateChanged",
      pushed((state) => s().setDescription(state)),
    ),
    onMessage(
      "narrationStateChanged",
      pushed((state) => s().setNarration(state)),
    ),
    onMessage(
      "describeResult",
      pushed((result) => {
        s().addResult(result);
        if (Date.now() - lastBudgetRefresh > BUDGET_MIN_GAP_MS) {
          lastBudgetRefresh = Date.now();
          void api.refreshBudget();
        }
      }),
    ),
  );

  const onActivated = (info: Browser.tabs.OnActivatedInfo) => {
    if (pinnedTabId === null && info.windowId === windowId) {
      void browser.tabs.get(info.tabId).then(follow);
    }
  };
  const onUpdated = (tabId: number, change: Browser.tabs.OnUpdatedInfo, tab: Browser.tabs.Tab) => {
    const followed =
      pinnedTabId !== null ? tabId === pinnedTabId : tab.windowId === windowId && tab.active;
    if (followed && (change.url || change.status === "complete")) void follow(tab);
  };
  browser.tabs.onActivated.addListener(onActivated);
  browser.tabs.onUpdated.addListener(onUpdated);
  cleanups.push(
    () => browser.tabs.onActivated.removeListener(onActivated),
    () => browser.tabs.onUpdated.removeListener(onUpdated),
  );

  const visible = () => document.visibilityState === "visible";
  const every = (ms: number, run: () => void) => {
    const id = setInterval(() => {
      if (visible()) run();
    }, ms);
    cleanups.push(() => clearInterval(id));
  };
  every(PLAYBACK_POLL_MS, () => {
    const tabId = s().tabId;
    if (tabId === null || !s().onVideoPage) return;
    sendMessage("getPlayback", undefined, tabId).then(
      (playback) => {
        if (isCurrent(tabId)) s().setPlayback(playback);
      },
      () => {},
    );
  });
  const pollStatus = () => {
    const tabId = s().tabId;
    sendMessage("getApiStatus", undefined).then(
      (status) => s().setApiStatus(status),
      () => {},
    );
    if (tabId === null || !s().onVideoPage) return;
    sendMessage("getFrameStatus", undefined, tabId).then(
      (frame) => {
        if (isCurrent(tabId)) s().setFrame(frame);
      },
      () => {},
    );
    // A tab opened before install has no content script until it is reloaded.
    if (s().tabReady !== true) void followActive();
  };
  every(STATUS_POLL_MS, pollStatus);
  const refreshBudget = () => {
    lastBudgetRefresh = Date.now();
    void api.refreshBudget();
  };
  every(BUDGET_POLL_MS, refreshBudget);

  s().setSettings(await getNarrationSettings());
  s().setMode(await getDescribeMode());
  cleanups.push(
    narrationItem.watch((value) => s().setSettings(value)),
    describeModeItem.watch(() => void getDescribeMode().then((mode) => s().setMode(mode))),
  );

  const loadVoices = async () => {
    const voices = await sendMessage("getVoices", undefined).catch(() => []);
    s().setVoices(voices);
    return voices.length;
  };
  // Chrome can list voices late on first use.
  if ((await loadVoices()) === 0) setTimeout(loadVoices, 1500);

  const loadShortcuts = async () => {
    const commands = await browser.commands.getAll();
    s().setShortcuts(
      commands
        .filter((c) => c.name && !c.name.startsWith("_"))
        .map((c) => ({
          name: c.name ?? "",
          description: c.description ?? "",
          shortcut: c.shortcut ?? "",
        })),
    );
  };
  const checkPermission = async () => s().setAllUrls(await browser.permissions.contains(ALL_URLS));
  // The user may rebind shortcuts or change permissions in another tab and come back.
  const onVisible = () => {
    if (!visible()) return;
    void loadShortcuts();
    void checkPermission();
    refreshBudget();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  browser.permissions.onAdded.addListener(checkPermission);
  browser.permissions.onRemoved.addListener(checkPermission);
  cleanups.push(
    () => document.removeEventListener("visibilitychange", onVisible),
    () => window.removeEventListener("focus", onVisible),
    () => browser.permissions.onAdded.removeListener(checkPermission),
    () => browser.permissions.onRemoved.removeListener(checkPermission),
  );

  await Promise.all([followActive(), loadShortcuts(), checkPermission()]);
  pollStatus();
  refreshBudget();

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
