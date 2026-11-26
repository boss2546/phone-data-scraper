// background/service-worker.js
// Form & API Interceptor Background Service Worker (Manifest V3)
// Single-writer state cache + multi-page form merging + multi-origin cookie extraction + crash-proof STOP_RECORDING

const MAX_LIVE_BUFFER = 100;
const MAX_SESSION_APIS = 500;
const MAX_RECORDED_SESSIONS = 30;
const FLUSH_DELAY_MS = 250;

let stateCache = null;
let loadPromise = null;
let flushTimer = null;
let writeQueue = Promise.resolve();

async function loadState() {
  if (stateCache) return stateCache;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const res = await chrome.storage.local.get([
      'isRecording',
      'activeSession',
      'liveApiBuffer',
      'recordedSessions',
      'webhookUrl',
      'autoWebhook'
    ]);

    stateCache = {
      isRecording: !!res.isRecording,
      activeSession: res.activeSession || null,
      liveApiBuffer: Array.isArray(res.liveApiBuffer) ? res.liveApiBuffer : [],
      recordedSessions: Array.isArray(res.recordedSessions) ? res.recordedSessions : [],
      webhookUrl: res.webhookUrl || 'http://127.0.0.1:8091/api/capture',
      autoWebhook: !!res.autoWebhook
    };

    try {
      await chrome.action.setBadgeText({ text: stateCache.isRecording ? 'REC' : '' });
      if (stateCache.isRecording) {
        await chrome.action.setBadgeBackgroundColor({ color: '#EF4444' });
      }
    } catch (_) {}

    loadPromise = null;
    return stateCache;
  })();

  return loadPromise;
}

function enqueueWrite(fn) {
  writeQueue = writeQueue.then(fn).catch((err) => {
    console.warn('[FormAPIInterceptor:SW] Write queue error:', err);
  });
  return writeQueue;
}

async function persistKeys(keysObj) {
  return enqueueWrite(async () => {
    try {
      await chrome.storage.local.set(keysObj);
    } catch (err) {
      console.warn('[FormAPIInterceptor:SW] Storage write failed, pruning old history:', err);
      const st = await loadState();
      if (st.recordedSessions.length > 5) {
        st.recordedSessions.length = 5;
      } else {
        st.recordedSessions = [];
      }
      if (st.liveApiBuffer.length > 30) {
        st.liveApiBuffer.length = 30;
      }
      try {
        await chrome.storage.local.set(Object.assign({}, keysObj, {
          recordedSessions: st.recordedSessions,
          liveApiBuffer: st.liveApiBuffer
        }));
      } catch (err2) {
        console.error('[FormAPIInterceptor:SW] Critical storage fallback failure:', err2);
      }
    }
  });
}

function scheduleRecordingFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    const st = await loadState();
    const updates = { liveApiBuffer: st.liveApiBuffer };
    if (st.isRecording && st.activeSession) {
      updates.activeSession = st.activeSession;
    }
    await persistKeys(updates);
  }, FLUSH_DELAY_MS);
}

async function flushPendingNow() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  const st = await loadState();
  const updates = { liveApiBuffer: st.liveApiBuffer };
  if (st.activeSession) updates.activeSession = st.activeSession;
  await persistKeys(updates);
}

// Merge form fields across multiple pages / wizard steps / iframes cleanly without losing previous fields
function mergeFormFields(existingFields, incomingFields) {
  const existing = Array.isArray(existingFields) ? existingFields : [];
  if (!Array.isArray(incomingFields) || incomingFields.length === 0) return existing;

  const map = new Map();
  existing.forEach(f => {
    const key = `${f.pageUrl || ''}::${f.selector || f.id || f.name}`;
    map.set(key, f);
  });
  incomingFields.forEach(f => {
    const key = `${f.pageUrl || ''}::${f.selector || f.id || f.name}`;
    map.set(key, f);
  });
  return Array.from(map.values());
}

chrome.runtime.onInstalled.addListener(async () => {
  console.log('[FormAPIInterceptor] Background service worker installed (v1.3.0).');
  const st = await loadState();
  await persistKeys({
    isRecording: st.isRecording,
    webhookUrl: st.webhookUrl,
    autoWebhook: st.autoWebhook
  });
});

chrome.runtime.onStartup.addListener(async () => {
  await loadState();
});

function broadcastToTabsNonBlocking(message) {
  chrome.tabs.query({}, (tabs) => {
    if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
    for (const tab of tabs) {
      if (tab.id && tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
        try {
          chrome.tabs.sendMessage(tab.id, message, () => {
            void chrome.runtime.lastError;
          });
        } catch (_) {}
      }
    }
  });
}

function withTimeout(promise, ms, fallbackVal) {
  return Promise.race([
    promise,
    new Promise(resolve => setTimeout(() => resolve(fallbackVal), ms))
  ]);
}

// =========================================================================
// Cookie & Auth Token Extraction Engine (Multi-Origin Aware)
// =========================================================================
async function getCookiesForUrl(url) {
  const empty = { cookies: [], cookieString: '', cookieMap: {} };
  if (!url || !chrome.cookies || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    return empty;
  }
  try {
    const cookies = await withTimeout(chrome.cookies.getAll({ url: url }), 1500, []);
    if (!Array.isArray(cookies)) return empty;

    const cookieMap = {};
    const parts = [];
    cookies.forEach(c => {
      cookieMap[c.name] = c.value;
      parts.push(`${c.name}=${c.value}`);
    });
    return {
      cookies: cookies.map(c => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        httpOnly: c.httpOnly,
        secure: c.secure,
        sameSite: c.sameSite,
        session: c.session,
        expirationDate: c.expirationDate || null
      })),
      cookieString: parts.join('; '),
      cookieMap: cookieMap
    };
  } catch (err) {
    console.warn('[FormAPIInterceptor] Cookie fetch error:', err);
    return empty;
  }
}

async function collectAllSessionCookies(pageUrl, apiCalls) {
  const urlsToCheck = new Set();
  if (pageUrl && pageUrl.startsWith('http')) urlsToCheck.add(pageUrl);

  if (Array.isArray(apiCalls)) {
    for (const call of apiCalls) {
      if (call && call.url && call.url.startsWith('http')) {
        try {
          const u = new URL(call.url);
          urlsToCheck.add(u.origin + '/');
          if (urlsToCheck.size >= 10) break;
        } catch (_) {}
      }
    }
  }

  const results = await Promise.all(Array.from(urlsToCheck).map(u => getCookiesForUrl(u)));
  const cookieDedup = new Map();
  results.forEach(r => {
    (r.cookies || []).forEach(c => {
      const k = `${c.name}|${c.domain}|${c.path}`;
      cookieDedup.set(k, c);
    });
  });

  const allCookies = Array.from(cookieDedup.values());
  const cookieMap = {};
  const parts = [];
  allCookies.forEach(c => {
    cookieMap[c.name] = c.value;
    parts.push(`${c.name}=${c.value}`);
  });

  return {
    cookies: allCookies,
    cookieString: parts.join('; '),
    cookieMap: cookieMap
  };
}

function extractAuthSummary(apiCalls, cookieData) {
  const bearerTokens = new Set();
  const apiKeys = {};
  const customAuthHeaders = {};

  if (Array.isArray(apiCalls)) {
    apiCalls.forEach(call => {
      const headers = call.headers || call.requestHeaders || {};
      for (const [key, rawVal] of Object.entries(headers)) {
        const lowerKey = key.toLowerCase();
        const val = String(rawVal);
        if (lowerKey === 'authorization') {
          if (val.toLowerCase().startsWith('bearer ')) {
            bearerTokens.add(val.substring(7).trim());
          } else {
            customAuthHeaders[key] = val;
          }
        } else if (lowerKey.includes('api-key') || lowerKey.includes('apikey') || lowerKey === 'x-api-key') {
          apiKeys[key] = val;
        } else if (lowerKey.includes('auth') || lowerKey.includes('token') || lowerKey === 'x-access-token') {
          customAuthHeaders[key] = val;
        }
      }
    });
  }

  const cookiesList = (cookieData && cookieData.cookies) ? cookieData.cookies : [];
  return {
    bearerTokens: Array.from(bearerTokens),
    apiKeys: apiKeys,
    customAuthHeaders: customAuthHeaders,
    cookiesCount: cookiesList.length,
    cookieNames: cookiesList.map(c => c.name)
  };
}

// =========================================================================
// Main Runtime Message Handler
// =========================================================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      const st = await loadState();

      switch (message.type) {
        case 'RECORD_API_EVENT': {
          const apiData = message.apiData;
          if (!apiData) {
            sendResponse({ success: false });
            return;
          }

          st.liveApiBuffer.unshift(apiData);
          if (st.liveApiBuffer.length > MAX_LIVE_BUFFER) {
            st.liveApiBuffer.length = MAX_LIVE_BUFFER;
          }

          let apiCount = st.liveApiBuffer.length;
          let formCount = 0;

          if (st.isRecording && st.activeSession) {
            if (!Array.isArray(st.activeSession.apiCalls)) st.activeSession.apiCalls = [];
            st.activeSession.apiCalls.push(apiData);
            if (st.activeSession.apiCalls.length > MAX_SESSION_APIS) {
              st.activeSession.apiCalls.shift();
            }

            if (Array.isArray(message.formFields) && message.formFields.length > 0) {
              st.activeSession.formFields = mergeFormFields(st.activeSession.formFields, message.formFields);
            }

            if (message.clientAuth && Object.keys(message.clientAuth).length > 0) {
              st.activeSession.clientAuth = Object.assign(st.activeSession.clientAuth || {}, message.clientAuth);
            }

            // Live Auth Extraction (so Bearer tokens/API keys appear IMMEDIATELY while still recording!)
            st.activeSession.authSummary = extractAuthSummary(st.activeSession.apiCalls, {
              cookies: st.activeSession.cookies || []
            });

            apiCount = st.activeSession.apiCalls.length;
            formCount = (st.activeSession.formFields || []).length;
          }

          scheduleRecordingFlush();
          sendResponse({ success: true, apiCount: apiCount, formCount: formCount });
          break;
        }

        case 'RECORD_FORM_FIELDS': {
          let formCount = 0;
          if (st.isRecording && st.activeSession) {
            if (Array.isArray(message.fields) && message.fields.length > 0) {
              st.activeSession.formFields = mergeFormFields(st.activeSession.formFields, message.fields);
            }
            if (message.submitButton) {
              st.activeSession.submitButton = message.submitButton;
            }
            formCount = (st.activeSession.formFields || []).length;
            scheduleRecordingFlush();
          }
          sendResponse({ success: true, formCount: formCount });
          break;
        }

        case 'START_RECORDING': {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }

          const sessionId = 'session_' + Date.now();
          let targetUrl = message.url || (sender.tab ? sender.tab.url : '');
          let targetTitle = message.title || (sender.tab ? sender.tab.title : '');

          if (!targetUrl) {
            try {
              const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
              if (activeTab) {
                targetUrl = activeTab.url;
                targetTitle = activeTab.title;
              }
            } catch (_) {}
          }

          const cookieData = await getCookiesForUrl(targetUrl);

          st.activeSession = {
            id: sessionId,
            startTime: Date.now(),
            url: targetUrl,
            title: targetTitle,
            cookies: cookieData.cookies,
            cookieString: cookieData.cookieString,
            cookieMap: cookieData.cookieMap,
            authSummary: {
              bearerTokens: [],
              apiKeys: {},
              customAuthHeaders: {},
              cookiesCount: cookieData.cookies.length,
              cookieNames: cookieData.cookies.map(c => c.name)
            },
            formFields: [],
            apiCalls: [],
            status: 'RECORDING'
          };
          st.isRecording = true;

          await persistKeys({
            isRecording: true,
            activeSession: st.activeSession
          });

          broadcastToTabsNonBlocking({
            type: 'RECORDING_STATE_CHANGED',
            isRecording: true,
            sessionId: sessionId
          });

          try {
            await chrome.action.setBadgeText({ text: 'REC' });
            await chrome.action.setBadgeBackgroundColor({ color: '#EF4444' });
          } catch (_) {}

          sendResponse({ success: true, sessionId: sessionId, cookiesCaptured: cookieData.cookies.length });
          break;
        }

        case 'STOP_RECORDING': {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }

          st.isRecording = false;
          try { await chrome.action.setBadgeText({ text: '' }); } catch (_) {}

          broadcastToTabsNonBlocking({
            type: 'RECORDING_STATE_CHANGED',
            isRecording: false
          });

          let savedSession = st.activeSession;
          st.activeSession = null;

          if (savedSession) {
            savedSession.endTime = Date.now();
            savedSession.status = 'COMPLETED';

            // Collect fresh cookies from BOTH page URL AND all captured API origins
            const freshCookies = await collectAllSessionCookies(savedSession.url, savedSession.apiCalls);
            if (freshCookies.cookies.length > 0) {
              savedSession.cookies = freshCookies.cookies;
              savedSession.cookieString = freshCookies.cookieString;
              savedSession.cookieMap = freshCookies.cookieMap;
            }

            savedSession.authSummary = extractAuthSummary(savedSession.apiCalls, {
              cookies: savedSession.cookies || []
            });

            st.recordedSessions.unshift(savedSession);
            if (st.recordedSessions.length > MAX_RECORDED_SESSIONS) {
              st.recordedSessions.length = MAX_RECORDED_SESSIONS;
            }
          }

          await persistKeys({
            isRecording: false,
            activeSession: null,
            recordedSessions: st.recordedSessions,
            liveApiBuffer: st.liveApiBuffer
          });

          if (savedSession && st.autoWebhook && st.webhookUrl) {
            try {
              const controller = new AbortController();
              setTimeout(() => controller.abort(), 3000);
              fetch(st.webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(savedSession),
                signal: controller.signal
              }).catch(() => {});
            } catch (_) {}
          }

          sendResponse({ success: true, savedSession: savedSession });
          break;
        }

        case 'FORCE_RESET': {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }
          st.isRecording = false;
          st.activeSession = null;
          if (message.clearBuffer) {
            st.liveApiBuffer = [];
          }
          await persistKeys({
            isRecording: false,
            activeSession: null,
            liveApiBuffer: st.liveApiBuffer
          });
          try { await chrome.action.setBadgeText({ text: '' }); } catch (_) {}
          broadcastToTabsNonBlocking({ type: 'RECORDING_STATE_CHANGED', isRecording: false });
          sendResponse({ success: true, reset: true });
          break;
        }

        case 'CAPTURE_CURRENT_AUTH': {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!activeTab || !activeTab.url) {
            sendResponse({ success: false, error: 'No active tab found' });
            return;
          }
          const apisForOrigins = (st.activeSession && st.activeSession.apiCalls) || st.liveApiBuffer || [];
          const cookieData = await collectAllSessionCookies(activeTab.url, apisForOrigins);
          sendResponse({
            success: true,
            url: activeTab.url,
            title: activeTab.title,
            cookies: cookieData.cookies,
            cookieString: cookieData.cookieString,
            cookieMap: cookieData.cookieMap,
            count: cookieData.cookies.length
          });
          break;
        }

        case 'GET_STATUS': {
          await flushPendingNow();
          const refreshed = await loadState();
          sendResponse({
            success: true,
            data: {
              isRecording: refreshed.isRecording,
              activeSession: refreshed.activeSession,
              recordedSessions: refreshed.recordedSessions,
              webhookUrl: refreshed.webhookUrl,
              autoWebhook: refreshed.autoWebhook
            }
          });
          break;
        }

        case 'CLEAR_LIVE_BUFFER': {
          st.liveApiBuffer = [];
          if (st.activeSession) {
            st.activeSession.apiCalls = [];
          }
          await persistKeys({
            liveApiBuffer: [],
            activeSession: st.activeSession
          });
          sendResponse({ success: true });
          break;
        }

        case 'UPDATE_SETTINGS': {
          if (message.webhookUrl !== undefined) st.webhookUrl = message.webhookUrl;
          if (message.autoWebhook !== undefined) st.autoWebhook = !!message.autoWebhook;
          await persistKeys({
            webhookUrl: st.webhookUrl,
            autoWebhook: st.autoWebhook
          });
          sendResponse({ success: true });
          break;
        }

        case 'OPEN_SIDEPANEL': {
          let windowId = sender.tab ? sender.tab.windowId : null;
          if (!windowId) {
            const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (activeTab) windowId = activeTab.windowId;
          }

          if (windowId && chrome.sidePanel && chrome.sidePanel.open) {
            await chrome.sidePanel.open({ windowId: windowId });
            sendResponse({ success: true });
          } else {
            sendResponse({ success: false, error: 'SidePanel API not available' });
          }
          break;
        }

        case 'CLEAR_RECORDINGS': {
          st.recordedSessions = [];
          await persistKeys({ recordedSessions: [] });
          sendResponse({ success: true });
          break;
        }

        default:
          sendResponse({ success: false, error: 'Unknown message type' });
      }
    } catch (err) {
      console.error('[FormAPIInterceptor:SW] Handler exception:', err);
      if (message && message.type === 'STOP_RECORDING') {
        try {
          if (stateCache) {
            stateCache.isRecording = false;
            stateCache.activeSession = null;
          }
          await chrome.storage.local.set({ isRecording: false, activeSession: null });
          await chrome.action.setBadgeText({ text: '' });
          broadcastToTabsNonBlocking({ type: 'RECORDING_STATE_CHANGED', isRecording: false });
        } catch (_) {}
      }
      sendResponse({ success: false, error: err.message || 'Internal extension error' });
    }
  })();

  return true;
});
