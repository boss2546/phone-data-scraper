import test from "node:test";
import assert from "node:assert/strict";
import {
  STORAGE_KEYS,
  KEEPALIVE_ALARM_NAME,
  MAX_LOGS,
  createDefaultScrapeConfig,
  isFacebookUrl,
  createServiceWorkerHandlers,
} from "../../extension/background/service-worker.js";
import { createMemoryMediaStore } from "../../extension/lib/idb-store.js";

function createEventEmitter() {
  const listeners = [];
  return {
    listeners,
    addListener(fn) {
      listeners.push(fn);
    },
    removeListener(fn) {
      const idx = listeners.indexOf(fn);
      if (idx !== -1) listeners.splice(idx, 1);
    },
    emit(...args) {
      return listeners.map((fn) => fn(...args));
    },
  };
}

function createMockChrome({ tabsList = [], pingOk = false, executeScriptFails = false } = {}) {
  const storageData = {};
  const sentTabMessages = [];
  const runtimeMessages = [];
  const executeScriptCalls = [];
  const createdAlarms = [];
  const clearedAlarms = [];
  const badges = [];
  const panelBehaviors = [];

  const onInstalled = createEventEmitter();
  const onStartup = createEventEmitter();
  const onMessage = createEventEmitter();
  const onConnect = createEventEmitter();
  const onAlarm = createEventEmitter();
  const onRemoved = createEventEmitter();

  const tabsMap = new Map(tabsList.map((t) => [t.id, { ...t }]));

  return {
    _storageData: storageData,
    _sentTabMessages: sentTabMessages,
    _runtimeMessages: runtimeMessages,
    _executeScriptCalls: executeScriptCalls,
    _createdAlarms: createdAlarms,
    _clearedAlarms: clearedAlarms,
    _badges: badges,
    _panelBehaviors: panelBehaviors,
    _tabsMap: tabsMap,
    storage: {
      local: {
        async get(keys) {
          if (typeof keys === "string") {
            return { [keys]: storageData[keys] };
          }
          const out = {};
          const list = Array.isArray(keys) ? keys : Object.keys(storageData);
          for (const k of list) {
            if (k in storageData) out[k] = structuredClone(storageData[k]);
          }
          return out;
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) {
            storageData[k] = structuredClone(v);
          }
        },
      },
    },
    sidePanel: {
      async setPanelBehavior(cfg) {
        panelBehaviors.push(cfg);
      },
    },
    action: {
      async setBadgeText({ text }) {
        badges.push({ text });
      },
      async setBadgeBackgroundColor({ color }) {
        badges.push({ color });
      },
    },
    alarms: {
      onAlarm,
      async create(name, info) {
        createdAlarms.push({ name, info });
      },
      async clear(name) {
        clearedAlarms.push(name);
      },
    },
    tabs: {
      onRemoved,
      async query(queryInfo) {
        return Array.from(tabsMap.values()).filter((t) =>
          queryInfo.active ? Boolean(t.active) : true
        );
      },
      async get(tabId) {
        const tab = tabsMap.get(tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}`);
        return { ...tab };
      },
      async sendMessage(tabId, msg) {
        sentTabMessages.push({ tabId, msg });
        if (msg.type === "PING") {
          if (pingOk) return { ok: true };
          throw new Error("Could not establish connection. Receiving end does not exist.");
        }
        if (!tabsMap.has(tabId)) {
          throw new Error("Tab closed");
        }
        return { ok: true };
      },
    },
    scripting: {
      async executeScript(spec) {
        executeScriptCalls.push(spec);
        if (executeScriptFails) {
          throw new Error("Could not load javascript 'content/main-hook.js' for script.");
        }
        return [{ result: true }];
      },
    },
    runtime: {
      onInstalled,
      onStartup,
      onMessage,
      onConnect,
      async sendMessage(msg) {
        runtimeMessages.push(msg);
      },
    },
  };
}

test("isFacebookUrl validates strict HTTPS Facebook hostnames", () => {
  assert.equal(isFacebookUrl("https://www.facebook.com/groups/123"), true);
  assert.equal(isFacebookUrl("https://m.facebook.com/page"), true);
  assert.equal(isFacebookUrl("https://facebook.com/profile.php?id=1"), true);
  assert.equal(isFacebookUrl("http://www.facebook.com/groups/123"), false);
  assert.equal(isFacebookUrl("https://notfacebook.com/groups/123"), false);
  assert.equal(isFacebookUrl("chrome://extensions"), false);
});

test("registerListeners wires synchronous top-level listeners and openPanelOnActionClick", async () => {
  const chromeApi = createMockChrome();
  const idbStore = createMemoryMediaStore();
  const handlers = createServiceWorkerHandlers({ chromeApi, idbStore });
  handlers.registerListeners();

  assert.deepEqual(chromeApi._panelBehaviors, [{ openPanelOnActionClick: true }]);
  assert.equal(chromeApi.runtime.onInstalled.listeners.length, 1);
  assert.equal(chromeApi.runtime.onStartup.listeners.length, 1);
  assert.equal(chromeApi.runtime.onMessage.listeners.length, 1);
  assert.equal(chromeApi.runtime.onConnect.listeners.length, 1);
  assert.equal(chromeApi.alarms.onAlarm.listeners.length, 1);
  assert.equal(chromeApi.tabs.onRemoved.listeners.length, 1);

  // Verify onMessage returns true synchronously and sends async response
  const responsePromise = new Promise((resolve) => {
    const keepOpen = chromeApi.runtime.onMessage.listeners[0](
      { type: "GET_STATE" },
      {},
      resolve
    );
    assert.equal(keepOpen, true);
  });
  const res = await responsePromise;
  assert.equal(res.ok, true);
  assert.equal(res.sessionState.status, "idle");
});

test("START_SCRAPE rejects non-Facebook tabs, injects MAIN+ISOLATED when PING fails, and skips injection when PING succeeds", async () => {
  const nonFbChrome = createMockChrome({
    tabsList: [{ id: 1, active: true, url: "https://example.com/", title: "Example" }],
  });
  const nonFbHandlers = createServiceWorkerHandlers({
    chromeApi: nonFbChrome,
    idbStore: createMemoryMediaStore(),
  });
  const nonFbRes = await nonFbHandlers.handleMessage({ type: "START_SCRAPE" }, {});
  assert.equal(nonFbRes.ok, false);
  assert.match(nonFbRes.error, /Facebook/);

  // Injects MAIN then ISOLATED when PING fails
  const fbChrome = createMockChrome({
    tabsList: [{ id: 7, active: true, url: "https://www.facebook.com/groups/dev", title: "Dev Group" }],
    pingOk: false,
  });
  const fbHandlers = createServiceWorkerHandlers({
    chromeApi: fbChrome,
    idbStore: createMemoryMediaStore(),
  });
  const startRes = await fbHandlers.handleMessage({ type: "START_SCRAPE" }, {});
  assert.equal(startRes.ok, true);
  assert.equal(startRes.sessionState.status, "running");
  assert.equal(fbChrome._executeScriptCalls.length, 2);
  assert.equal(fbChrome._executeScriptCalls[0].world, "MAIN");
  assert.equal(fbChrome._executeScriptCalls[1].world, "ISOLATED");
  assert.equal(fbChrome._createdAlarms[0].name, KEEPALIVE_ALARM_NAME);
  assert.equal(fbChrome._sentTabMessages.some((m) => m.msg.type === "CMD_START"), true);

  // Skips executeScript when PING succeeds
  const pingChrome = createMockChrome({
    tabsList: [{ id: 9, active: true, url: "https://www.facebook.com/page", title: "Page" }],
    pingOk: true,
  });
  const pingHandlers = createServiceWorkerHandlers({
    chromeApi: pingChrome,
    idbStore: createMemoryMediaStore(),
  });
  const pingStart = await pingHandlers.handleMessage({ type: "START_SCRAPE" }, {});
  assert.equal(pingStart.ok, true);
  assert.equal(pingChrome._executeScriptCalls.length, 0);

  // Handles missing M3 files cleanly during M1
  const missingM3Chrome = createMockChrome({
    tabsList: [{ id: 11, active: true, url: "https://www.facebook.com/page", title: "Page" }],
    pingOk: false,
    executeScriptFails: true,
  });
  const missingHandlers = createServiceWorkerHandlers({
    chromeApi: missingM3Chrome,
    idbStore: createMemoryMediaStore(),
  });
  const missingRes = await missingHandlers.handleMessage({ type: "START_SCRAPE" }, {});
  assert.equal(missingRes.ok, false);
  assert.equal(missingM3Chrome._storageData[STORAGE_KEYS.SESSION].status, "error");
});

test("POST_EXTRACTED, SCRAPE_PROGRESS, PAUSE/RESUME/STOP/CLEAR, FETCH_MEDIA_ITEM, and tab removal work end-to-end", async () => {
  const chromeApi = createMockChrome({
    tabsList: [{ id: 42, active: true, url: "https://www.facebook.com/groups/thai", title: "Thai Group" }],
    pingOk: true,
  });
  const idbStore = createMemoryMediaStore();
  const fakeBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const handlers = createServiceWorkerHandlers({
    chromeApi,
    idbStore,
    mediaFetcher: {
      async fetchMediaItem(item) {
        return {
          mediaItem: {
            ...item,
            download_status: "downloaded",
            mime_type: "image/jpeg",
            byte_size: fakeBytes.length,
            detected_ext: "jpg",
            error_or_reason: null,
          },
          blob: new Blob([fakeBytes], { type: "image/jpeg" }),
        };
      },
    },
  });

  await handlers.handleMessage({ type: "UPDATE_CONFIG", config: { targetCount: 25 } }, {});
  await handlers.handleMessage({ type: "START_SCRAPE", tabId: 42 }, {});

  // FETCH_MEDIA_ITEM stores Blob in IndexedDB, returns metadata only
  const fetchRes = await handlers.handleMessage(
    {
      type: "FETCH_MEDIA_ITEM",
      mediaItem: {
        media_id: "p001_img01",
        media_type: "image",
        post_id: "1015982736412",
        post_index: 1,
        source_url: "https://scontent.fbcdn.net/a.jpg",
      },
    },
    {}
  );
  assert.equal(fetchRes.ok, true);
  assert.equal(fetchRes.mediaItem.download_status, "downloaded");
  assert.equal("blob" in fetchRes, false);
  assert.equal(await idbStore.hasMedia("p001_img01"), true);

  // POST_EXTRACTED appends & deduplicates
  const postRecord = {
    post_id: "1015982736412",
    post_url: "https://www.facebook.com/groups/thai/posts/1015982736412",
    context_type: "group",
    text: "สวัสดีครับ",
    links: [{ url: "https://example.com", text: "example" }],
    media: {
      images: [fetchRes.mediaItem],
      videos: [],
    },
    comments: [{ comment_id: "c1", text: "คอมเมนต์" }],
  };
  const p1 = await handlers.handleMessage({ type: "POST_EXTRACTED", postRecord }, {});
  const pDup = await handlers.handleMessage({ type: "POST_EXTRACTED", postRecord }, {});
  assert.equal(p1.deduplicated, false);
  assert.equal(p1.postsCount, 1);
  assert.equal(pDup.deduplicated, true);
  assert.equal(pDup.postsCount, 1);

  // Ensure chrome.storage.local never holds Blob objects
  const storedJson = JSON.stringify(chromeApi._storageData[STORAGE_KEYS.POSTS]);
  assert.equal(storedJson.includes("p001_img01"), true);

  // Log capping
  for (let i = 0; i < MAX_LOGS + 10; i++) {
    await handlers.handleMessage({ type: "SCRAPE_PROGRESS", logEntry: `log-${i}` }, {});
  }
  const state = await handlers.handleMessage({ type: "GET_STATE" }, {});
  assert.equal(state.sessionState.logs.length, MAX_LOGS);
  assert.equal(state.sessionState.stats.postsExtracted, 1);
  assert.equal(state.sessionState.stats.commentsExtracted, 1);

  // Pause & Resume
  assert.equal((await handlers.handleMessage({ type: "PAUSE_SCRAPE" }, {})).sessionState.status, "paused");
  assert.equal((await handlers.handleMessage({ type: "RESUME_SCRAPE" }, {})).sessionState.status, "running");

  // Tab removed mid-scrape marks session error and clears alarm
  await handlers.handleTabRemoved(42);
  const afterClose = await handlers.handleMessage({ type: "GET_STATE" }, {});
  assert.equal(afterClose.sessionState.status, "error");
  assert.equal(afterClose.sessionState.stopReason, "tab_closed");
  assert.ok(chromeApi._clearedAlarms.includes(KEEPALIVE_ALARM_NAME));

  // Clear session wipes posts & IDB
  await handlers.handleMessage({ type: "CLEAR_SESSION" }, {});
  assert.equal(await idbStore.countMedia(), 0);
  assert.equal(chromeApi._storageData[STORAGE_KEYS.POSTS].length, 0);
  assert.deepEqual(
    Object.keys(createDefaultScrapeConfig()).sort(),
    ["dateRange", "exports", "options", "stopMode", "targetCount", "toggles"]
  );
});

test("startScrape serializes concurrent invocations to prevent TOCTOU double-start", async () => {
  const baseChrome = createMockChrome({
    tabsList: [{ id: 15, active: true, url: "https://www.facebook.com/groups/race", title: "Race Group" }],
    pingOk: true,
  });

  // Inject async latency into chrome.storage.local.get/set to expose TOCTOU races
  const origGet = baseChrome.storage.local.get;
  const origSet = baseChrome.storage.local.set;
  baseChrome.storage.local.get = async (keys) => {
    await new Promise((r) => setTimeout(r, 5));
    return origGet(keys);
  };
  baseChrome.storage.local.set = async (obj) => {
    await new Promise((r) => setTimeout(r, 5));
    return origSet(obj);
  };

  let clearCount = 0;
  const idbStore = createMemoryMediaStore();
  const origClear = idbStore.clearAllMedia.bind(idbStore);
  idbStore.clearAllMedia = async () => {
    clearCount += 1;
    await new Promise((r) => setTimeout(r, 5));
    return origClear();
  };

  const handlers = createServiceWorkerHandlers({ chromeApi: baseChrome, idbStore });

  const [r1, r2] = await Promise.all([
    handlers.startScrape({ tabId: 15 }),
    handlers.startScrape({ tabId: 15 }),
  ]);

  assert.equal(r1.ok, true);
  assert.equal(r2.ok, false);
  assert.equal(r2.error, "A scraping session is already running");
  assert.equal(clearCount, 1);

  const cmdStarts = baseChrome._sentTabMessages.filter((m) => m.msg.type === "CMD_START");
  assert.equal(cmdStarts.length, 1);

  // Also ensure startQueue recovers cleanly if an earlier startScrape rejects unexpectedly
  const origGetTab = baseChrome.tabs.get;
  baseChrome.tabs.get = async () => {
    throw new Error("Unexpected tab lookup failure");
  };
  await handlers.handleMessage({ type: "STOP_SCRAPE", immediate: true }, {});
  const errRes = await handlers.startScrape({ tabId: 15 });
  assert.equal(errRes.ok, false);

  baseChrome.tabs.get = origGetTab;
  const recoveredRes = await handlers.startScrape({ tabId: 15 });
  assert.equal(recoveredRes.ok, true);
});

test("startScrape aborts cleanly when interleaved with STOP_SCRAPE or CLEAR_SESSION during injection", async () => {
  for (const scenario of [
    {
      name: "default STOP_SCRAPE (no receiver yet)",
      rejectCmdStop: true,
      action: (h) => h.handleMessage({ type: "STOP_SCRAPE" }, {}),
      expectedStatus: "completed",
    },
    {
      name: "default STOP_SCRAPE (tab reached)",
      rejectCmdStop: false,
      action: (h) => h.handleMessage({ type: "STOP_SCRAPE" }, {}),
      expectedStatus: "stopping",
    },
    {
      name: "immediate STOP_SCRAPE",
      rejectCmdStop: false,
      action: (h) => h.handleMessage({ type: "STOP_SCRAPE", immediate: true }, {}),
      expectedStatus: "completed",
    },
    {
      name: "CLEAR_SESSION",
      rejectCmdStop: false,
      action: (h) => h.handleMessage({ type: "CLEAR_SESSION" }, {}),
      expectedStatus: "idle",
    },
  ]) {
    const chromeApi = createMockChrome({
      tabsList: [{ id: 25, active: true, url: "https://www.facebook.com/groups/interleave", title: "Interleave" }],
      pingOk: false,
    });
    if (scenario.rejectCmdStop) {
      const origSendMessage = chromeApi.tabs.sendMessage;
      chromeApi.tabs.sendMessage = async (tabId, msg) => {
        if (msg.type === "CMD_STOP") {
          throw new Error("Could not establish connection. Receiving end does not exist.");
        }
        return origSendMessage(tabId, msg);
      };
    }
    let handlers;
    let releaseInject;
    const injectStarted = new Promise((r) => {
      const origExecute = chromeApi.scripting.executeScript;
      chromeApi.scripting.executeScript = async (spec) => {
        if (spec.world === "MAIN") {
          r();
          await new Promise((res) => {
            releaseInject = res;
          });
        }
        return origExecute(spec);
      };
    });

    handlers = createServiceWorkerHandlers({
      chromeApi,
      idbStore: createMemoryMediaStore(),
    });

    const startPromise = handlers.startScrape({ tabId: 25 });
    await injectStarted;
    const actionRes = await scenario.action(handlers);
    assert.equal(actionRes.ok, true, scenario.name);
    releaseInject();

    const startRes = await startPromise;
    assert.equal(startRes.ok, false, scenario.name);
    assert.match(startRes.error, /stopped or cleared/i, scenario.name);
    assert.equal(
      chromeApi._sentTabMessages.filter((m) => m.msg.type === "CMD_START").length,
      0,
      scenario.name
    );
    assert.equal(chromeApi._createdAlarms.length, 0, scenario.name);
    assert.equal(
      chromeApi._badges.some((b) => b.text === "RUN"),
      false,
      scenario.name
    );
    assert.equal(
      chromeApi._storageData[STORAGE_KEYS.SESSION].status,
      scenario.expectedStatus,
      scenario.name
    );
  }

  // Also ensure failed injection does not overwrite completed/idle status when stopped/cleared mid-injection
  {
    const chromeApi = createMockChrome({
      tabsList: [{ id: 26, active: true, url: "https://www.facebook.com/groups/fail-interleave", title: "Fail" }],
      pingOk: false,
    });
    let handlers;
    let rejectInject;
    const injectStarted = new Promise((r) => {
      chromeApi.scripting.executeScript = async () => {
        r();
        await new Promise((_res, rej) => {
          rejectInject = rej;
        });
      };
    });
    handlers = createServiceWorkerHandlers({ chromeApi, idbStore: createMemoryMediaStore() });
    const startPromise = handlers.startScrape({ tabId: 26 });
    await injectStarted;
    await handlers.handleMessage({ type: "CLEAR_SESSION" }, {});
    rejectInject(new Error("Injection failed"));

    const startRes = await startPromise;
    assert.equal(startRes.ok, false);
    assert.equal(chromeApi._storageData[STORAGE_KEYS.SESSION].status, "idle");
    assert.equal(
      chromeApi._badges.some((b) => b.text === "ERR"),
      false
    );
  }
});

test("handlePostExtracted trims post_id so whitespace-only post_id does not falsely deduplicate distinct posts", async () => {
  const chromeApi = createMockChrome({
    tabsList: [{ id: 30, active: true, url: "https://www.facebook.com/groups/dedup", title: "Dedup" }],
    pingOk: true,
  });
  const handlers = createServiceWorkerHandlers({ chromeApi, idbStore: createMemoryMediaStore() });

  const r1 = await handlers.handleMessage(
    {
      type: "POST_EXTRACTED",
      postRecord: { post_id: "   ", post_url: "https://www.facebook.com/groups/dedup/posts/1", text: "Post 1" },
    },
    {}
  );
  const r2 = await handlers.handleMessage(
    {
      type: "POST_EXTRACTED",
      postRecord: { post_id: "\t\n ", post_url: "https://www.facebook.com/groups/dedup/posts/2", text: "Post 2" },
    },
    {}
  );
  const r3 = await handlers.handleMessage(
    {
      type: "POST_EXTRACTED",
      postRecord: { post_id: " 999 ", post_url: "https://www.facebook.com/groups/dedup/posts/999", text: "Post 3" },
    },
    {}
  );
  const r4 = await handlers.handleMessage(
    {
      type: "POST_EXTRACTED",
      postRecord: { post_id: "999", post_url: "https://www.facebook.com/groups/dedup/posts/999", text: "Post 3 dup" },
    },
    {}
  );

  assert.equal(r1.deduplicated, false);
  assert.equal(r2.deduplicated, false);
  assert.equal(r3.deduplicated, false);
  assert.equal(r4.deduplicated, true);
  assert.equal(r4.postsCount, 3);
});
