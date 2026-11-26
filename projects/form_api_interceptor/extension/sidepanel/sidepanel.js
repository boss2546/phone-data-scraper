// sidepanel/sidepanel.js
// Form & API Interceptor Studio Controller (Complete, Valid & Zero-Freeze v1.3.0)

document.addEventListener('DOMContentLoaded', async () => {
  // Elements
  const recordToggleBtn = document.getElementById('record-toggle-btn');
  const recLabel = document.getElementById('rec-label');
  const countApiEl = document.getElementById('count-api');
  const countFormEl = document.getElementById('count-form');
  const countAuthEl = document.getElementById('count-auth');

  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  const apiListEl = document.getElementById('api-list');
  const apiDetailEl = document.getElementById('api-detail');
  const detailMethod = document.getElementById('detail-method');
  const detailUrl = document.getElementById('detail-url');
  const detailHeaders = document.getElementById('detail-headers');
  const detailBody = document.getElementById('detail-body');
  const detailResponse = document.getElementById('detail-response');
  const detailStatus = document.getElementById('detail-status');
  const btnToggleEditPayload = document.getElementById('btn-toggle-edit-payload');
  const editPayloadTextarea = document.getElementById('edit-payload-textarea');

  const btnReplayApi = document.getElementById('btn-replay-api');
  const btnCopyCurl = document.getElementById('btn-copy-curl');
  const btnCopyPython = document.getElementById('btn-copy-python');
  const btnCopyResponse = document.getElementById('btn-copy-response');
  const btnClearApis = document.getElementById('btn-clear-apis');

  // Filter & Search Elements
  const apiTotalStat = document.getElementById('api-total-stat');
  const fCountAll = document.getElementById('f-count-all');
  const fCountForm = document.getElementById('f-count-form');
  const fCountGet = document.getElementById('f-count-get');
  const fCountPost = document.getElementById('f-count-post');
  const apiSearchInput = document.getElementById('api-search-input');
  const detailCategoryBadge = document.getElementById('detail-category-badge');
  const detailAssociatedFormBox = document.getElementById('detail-associated-form-box');
  const formSnapshotCount = document.getElementById('form-snapshot-count');
  const formSnapshotList = document.getElementById('form-snapshot-list');

  // Auth Tab Elements
  const btnSyncAuth = document.getElementById('btn-sync-auth');
  const authDomainText = document.getElementById('auth-domain-text');
  const authCookiesCount = document.getElementById('auth-cookies-count');
  const authBearerText = document.getElementById('auth-bearer-text');
  const btnCopyCookieStr = document.getElementById('btn-copy-cookie-str');
  const btnCopyAuthToken = document.getElementById('btn-copy-auth-token');
  const authCookieStringDisplay = document.getElementById('auth-cookie-string-display');
  const authTokensDisplay = document.getElementById('auth-tokens-display');
  const authCookiesDetailCount = document.getElementById('auth-cookies-detail-count');
  const authCookiesTableBody = document.getElementById('auth-cookies-table-body');

  const formFieldsContainer = document.getElementById('form-fields-container');
  const submitButtonCard = document.getElementById('submit-button-card');
  const submitBtnText = document.getElementById('submit-btn-text');
  const submitBtnSelector = document.getElementById('submit-btn-selector');
  const btnRefillDom = document.getElementById('btn-refill-dom');

  const codegenTarget = document.getElementById('codegen-target');
  const generatedCodeDisplay = document.getElementById('generated-code-display');
  const btnCopyCode = document.getElementById('btn-copy-code');
  const btnExportSessionJson = document.getElementById('btn-export-session-json');

  const webhookUrlInput = document.getElementById('webhook-url-input');
  const autoWebhookToggle = document.getElementById('auto-webhook-toggle');
  const btnSaveSettings = document.getElementById('btn-save-settings');
  const btnForceReset = document.getElementById('btn-force-reset');
  const historyListEl = document.getElementById('history-list');
  const btnClearHistory = document.getElementById('btn-clear-history');
  const historyViewBanner = document.getElementById('history-view-banner');
  const historyBannerText = document.getElementById('history-banner-text');
  const btnExitHistoryView = document.getElementById('btn-exit-history-view');
  const toastMsg = document.getElementById('toast-msg');

  let currentApiFilter = 'all';
  let apiSearchQuery = '';
  let activeSessionData = null;
  let currentAllApis = [];
  let selectedApiIndex = 0;
  let viewingHistoryIndex = null;

  let isToggling = false;
  let isRefreshing = false;
  let storageDebounceTimer = null;
  let searchDebounceTimer = null;

  let lastApiListSig = '';
  let lastDetailSig = '';
  let lastFormSig = '';
  let lastAuthSig = '';
  let lastHistorySig = '';

  const MAX_DISPLAY_CHARS = 50000;

  function sendMessageWithTimeout(payload, timeoutMs = 3000) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ success: false, timeout: true, error: 'Background timeout' });
        }
      }, timeoutMs);

      try {
        chrome.runtime.sendMessage(payload, (response) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response || { success: true });
          }
        });
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ success: false, error: err.message });
        }
      }
    });
  }

  // Recursive JS-to-Python literal converter: prevents true/false/null SyntaxError in generated Python!
  function toPythonLiteral(val, indent = 0) {
    if (val === null || val === undefined) return 'None';
    if (typeof val === 'boolean') return val ? 'True' : 'False';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'None';
    if (typeof val === 'string') return JSON.stringify(val);

    const pad = ' '.repeat(indent + 4);
    const closePad = ' '.repeat(indent);

    if (Array.isArray(val)) {
      if (val.length === 0) return '[]';
      const items = val.map(item => `${pad}${toPythonLiteral(item, indent + 4)}`);
      return `[\n${items.join(',\n')}\n${closePad}]`;
    }
    if (typeof val === 'object') {
      const entries = Object.entries(val);
      if (entries.length === 0) return '{}';
      const lines = entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${toPythonLiteral(v, indent + 4)}`);
      return `{\n${lines.join(',\n')}\n${closePad}}`;
    }
    return JSON.stringify(String(val));
  }

  function formatJsonDisplay(val, emptyText = '// (No data)') {
    if (val === undefined || val === null || val === '') return emptyText;
    try {
      const str = typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val);
      if (str.length <= MAX_DISPLAY_CHARS) return str;
      return str.slice(0, MAX_DISPLAY_CHARS) +
        `\n\n✂️ --- ตัดทอนการแสดงผล (แสดง ${MAX_DISPLAY_CHARS.toLocaleString()} จาก ${str.length.toLocaleString()} ตัวอักษร — กด '📋 คัดลอก Response เต็ม' เพื่อเอาข้อมูลครบ 100%) ---`;
    } catch (_) {
      return String(val).slice(0, MAX_DISPLAY_CHARS);
    }
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function showToast(text) {
    if (!toastMsg) return;
    toastMsg.innerText = text;
    toastMsg.classList.add('show');
    setTimeout(() => {
      toastMsg.classList.remove('show');
    }, 2400);
  }

  // Tabs Switching
  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      tabButtons.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));

      btn.classList.add('active');
      const activeContent = document.getElementById(target);
      if (activeContent) activeContent.classList.add('active');

      if (target === 'tab-codegen') {
        updateCodeGenerator();
      }
    });
  });

  // Load Settings
  const settings = await chrome.storage.local.get(['webhookUrl', 'autoWebhook']);
  if (settings.webhookUrl) webhookUrlInput.value = settings.webhookUrl;
  if (settings.autoWebhook !== undefined) autoWebhookToggle.checked = settings.autoWebhook;

  btnSaveSettings.addEventListener('click', async () => {
    const webhookUrl = webhookUrlInput.value.trim();
    const autoWebhook = autoWebhookToggle.checked;
    await chrome.storage.local.set({ webhookUrl, autoWebhook });
    await sendMessageWithTimeout({ type: 'UPDATE_SETTINGS', webhookUrl, autoWebhook }, 1500);
    showToast('บันทึกการตั้งค่า Webhook สำเร็จค่ะ 💾');
  });

  if (btnForceReset) {
    btnForceReset.addEventListener('click', async () => {
      btnForceReset.disabled = true;
      btnForceReset.innerText = '⏳ กำลังรีเซ็ต...';
      await sendMessageWithTimeout({ type: 'FORCE_RESET', clearBuffer: false }, 2000);
      await chrome.storage.local.set({ isRecording: false, activeSession: null }).catch(() => {});
      try { await chrome.action.setBadgeText({ text: '' }); } catch (_) {}
      viewingHistoryIndex = null;
      btnForceReset.disabled = false;
      btnForceReset.innerText = '🔄 ปลดล็อก / รีเซ็ตสถานะ';
      await refreshStudio(true);
      showToast('ปลดล็อกและรีเซ็ตสถานะเรียบร้อยแล้วค่ะ 🔄✨');
    });
  }

  if (btnExitHistoryView) {
    btnExitHistoryView.addEventListener('click', async () => {
      viewingHistoryIndex = null;
      await refreshStudio(true);
      showToast('กลับมาแสดงผลเซสชันปัจจุบันแล้วค่ะ');
    });
  }

  // Record Toggle
  recordToggleBtn.addEventListener('click', async () => {
    if (isToggling) return;
    isToggling = true;
    recordToggleBtn.disabled = true;

    try {
      const { isRecording } = await chrome.storage.local.get(['isRecording']);
      if (isRecording) {
        recLabel.innerText = 'กำลังหยุด...';
        const res = await sendMessageWithTimeout({ type: 'STOP_RECORDING' }, 3000);
        if (!res || (!res.success && res.timeout)) {
          await chrome.storage.local.set({ isRecording: false }).catch(() => {});
          try { await chrome.action.setBadgeText({ text: '' }); } catch (_) {}
          await sendMessageWithTimeout({ type: 'FORCE_RESET' }, 1500);
          showToast('⏹️ หยุดบันทึกแบบเร่งด่วนเรียบร้อยค่ะ');
        } else {
          showToast('⏹️ หยุดและบันทึกประวัติเรียบร้อยค่ะ');
        }
        viewingHistoryIndex = null;
      } else {
        recLabel.innerText = 'กำลังเริ่ม...';
        viewingHistoryIndex = null;
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await sendMessageWithTimeout({
          type: 'START_RECORDING',
          url: tab ? tab.url : '',
          title: tab ? tab.title : ''
        }, 3000);
        showToast('🔴 เริ่มบันทึก API และฟอร์มแล้วค่ะ');
      }
    } catch (err) {
      console.warn('[SidePanel] Toggle error:', err);
      await chrome.storage.local.set({ isRecording: false }).catch(() => {});
    } finally {
      isToggling = false;
      recordToggleBtn.disabled = false;
      await refreshStudio(true);
    }
  });

  // Fetch & Render Studio State
  async function refreshStudio(force = false) {
    if (isRefreshing || isToggling) return;
    isRefreshing = true;

    try {
      const { isRecording, activeSession, recordedSessions = [], liveApiBuffer = [] } = await chrome.storage.local.get([
        'isRecording',
        'activeSession',
        'recordedSessions',
        'liveApiBuffer'
      ]);

      if (isRecording) {
        recordToggleBtn.className = 'btn-rec is-recording';
        recLabel.innerText = 'หยุดบันทึก';
        viewingHistoryIndex = null;
        activeSessionData = activeSession;
      } else {
        recordToggleBtn.className = 'btn-rec';
        recLabel.innerText = 'เริ่มบันทึก';
        if (viewingHistoryIndex !== null && recordedSessions[viewingHistoryIndex]) {
          activeSessionData = recordedSessions[viewingHistoryIndex];
        } else {
          viewingHistoryIndex = null;
          activeSessionData = activeSession || recordedSessions[0] || null;
        }
      }

      if (historyViewBanner) {
        if (viewingHistoryIndex !== null && activeSessionData) {
          historyViewBanner.style.display = 'flex';
          if (historyBannerText) {
            historyBannerText.innerText = `📜 กำลังดูประวัติ: ${activeSessionData.title || activeSessionData.url || 'เซสชัน #' + (viewingHistoryIndex + 1)}`;
          }
        } else {
          historyViewBanner.style.display = 'none';
        }
      }

      renderCounters(activeSessionData, liveApiBuffer);
      renderApiTab(activeSessionData, liveApiBuffer, force);
      renderFormTab(activeSessionData, force);
      renderAuthTab(activeSessionData, force);
      renderHistoryTab(recordedSessions, force);
    } catch (err) {
      console.warn('[SidePanel] Refresh error:', err);
    } finally {
      isRefreshing = false;
    }
  }

  function renderCounters(session, liveApiBuffer = []) {
    const apiCount = (session && session.apiCalls && session.apiCalls.length > 0)
      ? session.apiCalls.length
      : (liveApiBuffer ? liveApiBuffer.length : 0);
    const formCount = (session && session.formFields) ? session.formFields.length : 0;
    const authCount = (session && session.cookies) ? session.cookies.length : 0;
    countApiEl.innerText = apiCount;
    countFormEl.innerText = formCount;
    if (countAuthEl) countAuthEl.innerText = authCount;
  }

  function renderApiTab(session, liveApiBuffer = [], force = false) {
    let allApis = (session && Array.isArray(session.apiCalls) && session.apiCalls.length > 0)
      ? session.apiCalls
      : (Array.isArray(liveApiBuffer) ? liveApiBuffer : []);

    currentAllApis = allApis;

    const latestTs = allApis.length > 0 ? allApis[allApis.length - 1].timestamp : 0;
    const firstTs = allApis.length > 0 ? allApis[0].timestamp : 0;
    const listSig = `${session ? session.id : 'live'}|${allApis.length}|${firstTs}|${latestTs}|${currentApiFilter}|${apiSearchQuery}|${selectedApiIndex}`;

    if (!force && listSig === lastApiListSig) {
      return;
    }
    lastApiListSig = listSig;

    const countAll = allApis.length;
    const countForm = allApis.filter(a => a.isForm || a.category === 'FORM' || (a.associatedFormSnapshot && a.associatedFormSnapshot.length > 0)).length;
    const countGet = allApis.filter(a => a.method === 'GET').length;
    const countPost = allApis.filter(a => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(a.method)).length;

    if (apiTotalStat) apiTotalStat.innerText = countAll;
    if (fCountAll) fCountAll.innerText = countAll;
    if (fCountForm) fCountForm.innerText = countForm;
    if (fCountGet) fCountGet.innerText = countGet;
    if (fCountPost) fCountPost.innerText = countPost;

    if (allApis.length === 0) {
      apiListEl.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">📡</span>
          <p>ยังไม่มี API ถูกดักจับ</p>
          <small>ระบบจะดักจับ Network API ทั้งหมดอัตโนมัติขณะเปิดหน้าเว็บค่ะ</small>
        </div>
      `;
      apiDetailEl.style.display = 'none';
      lastDetailSig = '';
      return;
    }

    const filteredApis = allApis.filter(api => {
      if (currentApiFilter === 'form') {
        const isForm = api.isForm || api.category === 'FORM' || (api.associatedFormSnapshot && api.associatedFormSnapshot.length > 0);
        if (!isForm) return false;
      } else if (currentApiFilter === 'get') {
        if (api.method !== 'GET') return false;
      } else if (currentApiFilter === 'post') {
        if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(api.method)) return false;
      }

      if (apiSearchQuery) {
        const matchUrl = (api.url || '').toLowerCase().includes(apiSearchQuery);
        const matchMethod = (api.method || '').toLowerCase().includes(apiSearchQuery);
        const matchOp = (api.operationName || '').toLowerCase().includes(apiSearchQuery);
        let matchBody = false;
        if (api.requestBody) {
          try {
            const bodyStr = typeof api.requestBody === 'string' ? api.requestBody : JSON.stringify(api.requestBody);
            matchBody = bodyStr.toLowerCase().includes(apiSearchQuery);
          } catch (_) {}
        }
        if (!matchUrl && !matchMethod && !matchOp && !matchBody) return false;
      }

      return true;
    });

    if (filteredApis.length === 0) {
      apiListEl.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">🔍</span>
          <p>ไม่พบรายการที่ตรงกับตัวกรอง</p>
          <small>ลองเปลี่ยนตัวกรอง หรือล้างคำค้นหาดูนะคะ</small>
        </div>
      `;
      apiDetailEl.style.display = 'none';
      return;
    }

    if (selectedApiIndex >= allApis.length || selectedApiIndex < 0) {
      selectedApiIndex = allApis.indexOf(filteredApis[0]);
    }

    let listHtml = '';
    filteredApis.forEach((api) => {
      const originalIdx = allApis.indexOf(api);
      let pathname = api.url;
      try {
        const u = new URL(api.url);
        pathname = u.pathname + u.search;
      } catch (_) {}

      const opSuffix = api.operationName ? ` (${api.operationName})` : '';
      const cat = api.category || (api.isForm ? 'FORM' : api.method);
      const catBadge = api.badge || (api.isForm ? '📝 FORM' : api.method);
      const activeClass = (originalIdx === selectedApiIndex) ? 'active' : '';

      listHtml += `
        <div class="api-item ${activeClass}" data-index="${originalIdx}">
          <div class="api-item-left">
            <span class="badge-method ${escapeHtml(api.method)}">${escapeHtml(api.method)}</span>
            <span class="badge-category ${escapeHtml(cat)}">${escapeHtml(catBadge)}</span>
            <span class="api-item-url" title="${escapeHtml(api.url)}">${escapeHtml(pathname + opSuffix)}</span>
          </div>
          <div class="api-item-meta">
            ${api.status ? `<span style="color:${api.status < 400 ? '#10B981':'#EF4444'}">${api.status}</span> • ` : ''}
            <span>${api.durationMs || 0}ms</span>
          </div>
        </div>
      `;
    });

    apiListEl.innerHTML = listHtml;
    apiDetailEl.style.display = 'flex';

    apiListEl.querySelectorAll('.api-item').forEach(item => {
      item.addEventListener('click', () => {
        selectedApiIndex = parseInt(item.getAttribute('data-index'), 10);
        apiListEl.querySelectorAll('.api-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
        renderApiDetail(currentAllApis[selectedApiIndex], true);
      });
    });

    const selectedObj = allApis[selectedApiIndex] || filteredApis[0];
    if (selectedObj) {
      selectedApiIndex = allApis.indexOf(selectedObj);
      renderApiDetail(selectedObj, force);
    }
  }

  function renderApiDetail(api, force = false) {
    if (!api) return;
    const detailSig = `${api.url}|${api.method}|${api.timestamp}|${api.status}`;
    if (!force && detailSig === lastDetailSig) {
      return;
    }
    lastDetailSig = detailSig;

    detailMethod.innerText = api.method;
    detailMethod.className = `badge-method ${api.method}`;
    detailUrl.innerText = api.url;
    detailStatus.innerText = api.status ? `${api.status} ${api.statusText || ''}` : (api.error || 'Pending');

    if (detailCategoryBadge) {
      const cat = api.category || (api.isForm ? 'FORM' : api.method);
      detailCategoryBadge.className = `badge-category ${cat}`;
      detailCategoryBadge.innerText = api.badge || (api.isForm ? '📝 FORM' : api.method);
    }

    if (detailAssociatedFormBox && formSnapshotList) {
      const formFields = api.associatedFormSnapshot || [];
      if (formFields.length > 0) {
        detailAssociatedFormBox.style.display = 'block';
        if (formSnapshotCount) formSnapshotCount.innerText = formFields.length;
        let fieldsHtml = '';
        formFields.forEach(f => {
          fieldsHtml += `
            <div class="snapshot-field-item">
              <span class="snapshot-field-name">${escapeHtml(f.label || f.name || f.id || 'Field')}:</span>
              <span class="snapshot-field-val" title="${escapeHtml(String(f.value || ''))}">${escapeHtml(String(f.value || '').slice(0, 120))}</span>
            </div>
          `;
        });
        formSnapshotList.innerHTML = fieldsHtml;
      } else {
        detailAssociatedFormBox.style.display = 'none';
      }
    }

    detailHeaders.innerText = formatJsonDisplay(api.requestHeaders || {}, '{}');
    const bodyText = api.requestBody ? formatJsonDisplay(api.requestBody) : '// (No request payload)';
    detailBody.innerText = bodyText;

    if (editPayloadTextarea && editPayloadTextarea.style.display === 'none') {
      editPayloadTextarea.value = bodyText.startsWith('//') ? '' : bodyText;
    }

    detailResponse.innerText = api.responseBody
      ? formatJsonDisplay(api.responseBody)
      : (api.error ? `Error: ${api.error}` : '// (No response body)');
  }

  // Toggle Edit Payload
  if (btnToggleEditPayload && editPayloadTextarea && detailBody) {
    btnToggleEditPayload.addEventListener('click', () => {
      if (editPayloadTextarea.style.display === 'none') {
        editPayloadTextarea.style.display = 'block';
        detailBody.style.display = 'none';
        btnToggleEditPayload.innerText = '👁️ สลับดูแบบเดิม';
      } else {
        editPayloadTextarea.style.display = 'none';
        detailBody.style.display = 'block';
        btnToggleEditPayload.innerText = '✏️ แก้ไข Payload เพื่อลองยิง';
      }
    });
  }

  if (btnCopyResponse) {
    btnCopyResponse.addEventListener('click', async () => {
      const currentApi = currentAllApis[selectedApiIndex];
      if (!currentApi || !currentApi.responseBody) {
        showToast('⚠️ ไม่มีข้อมูล Response ให้คัดลอกค่ะ');
        return;
      }
      const fullText = typeof currentApi.responseBody === 'object'
        ? JSON.stringify(currentApi.responseBody, null, 2)
        : String(currentApi.responseBody);
      await navigator.clipboard.writeText(fullText);
      showToast(`📋 คัดลอก Response เต็มสำเร็จ (${(fullText.length / 1024).toFixed(1)} KB)`);
    });
  }

  // Replay API Test
  btnReplayApi.addEventListener('click', async () => {
    const currentApi = currentAllApis[selectedApiIndex];
    if (!currentApi) {
      showToast('⚠️ กรุณาเลือก API ก่อนค่ะ');
      return;
    }

    btnReplayApi.disabled = true;
    btnReplayApi.innerText = '⏳ กำลังยิง...';
    try {
      const headers = Object.assign({}, currentApi.requestHeaders || {});
      delete headers['host'];
      delete headers['content-length'];

      let bodyToSend = currentApi.requestBody;
      if (editPayloadTextarea && editPayloadTextarea.style.display !== 'none' && editPayloadTextarea.value.trim()) {
        try {
          bodyToSend = JSON.parse(editPayloadTextarea.value);
        } catch (_) {
          bodyToSend = editPayloadTextarea.value;
        }
      }

      let replayedViaTab = false;
      let resStatus = 0;
      let resStatusText = '';
      let parsed = null;

      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab && activeTab.id) {
          const tabRes = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(null), 5000);
            chrome.tabs.sendMessage(activeTab.id, {
              type: 'ACTION_REPLAY_API',
              url: currentApi.url,
              method: currentApi.method,
              headers: headers,
              body: bodyToSend
            }, (response) => {
              clearTimeout(timer);
              if (chrome.runtime.lastError || !response || !response.success) {
                resolve(null);
              } else {
                resolve(response);
              }
            });
          });

          if (tabRes && tabRes.success) {
            replayedViaTab = true;
            resStatus = tabRes.status;
            resStatusText = tabRes.statusText;
            parsed = tabRes.data;
          }
        }
      } catch (_) {}

      if (!replayedViaTab) {
        const opts = { method: currentApi.method, headers: headers };
        if (['POST', 'PUT', 'PATCH'].includes(currentApi.method) && bodyToSend) {
          opts.body = typeof bodyToSend === 'object' ? JSON.stringify(bodyToSend) : bodyToSend;
        }
        const res = await fetch(currentApi.url, opts);
        const text = await res.text();
        resStatus = res.status;
        resStatusText = res.statusText;
        parsed = text;
        try { parsed = JSON.parse(text); } catch (_) {}
      }

      const badgeSource = replayedViaTab ? ' (Via Tab Session 🍪⚡)' : ' (Replayed ⚡)';
      detailStatus.innerText = `${resStatus} ${resStatusText}${badgeSource}`;
      detailResponse.innerText = formatJsonDisplay(parsed);
      showToast(`ยิง API สำเร็จ: Status ${resStatus} 🎉`);
    } catch (err) {
      detailStatus.innerText = 'Replay Failed';
      detailResponse.innerText = `Fetch Error: ${err.message}`;
      showToast('เกิดข้อผิดพลาดในการยิง API ค่ะ');
    } finally {
      btnReplayApi.disabled = false;
      btnReplayApi.innerText = '🚀 ทดสอบยิง (Replay)';
    }
  });

  // Copy cURL & Python
  btnCopyCurl.addEventListener('click', () => {
    const currentApi = currentAllApis[selectedApiIndex];
    if (!currentApi) return;
    navigator.clipboard.writeText(generateCurl(currentApi));
    showToast('คัดลอกคำสั่ง cURL เรียบร้อยค่ะ 📋');
  });

  btnCopyPython.addEventListener('click', () => {
    const currentApi = currentAllApis[selectedApiIndex];
    if (!currentApi) return;
    navigator.clipboard.writeText(generatePythonRequests(currentApi));
    showToast('คัดลอกโค้ด Python เรียบร้อยค่ะ 🐍');
  });

  btnClearApis.addEventListener('click', async () => {
    await sendMessageWithTimeout({ type: 'CLEAR_LIVE_BUFFER' }, 1500);
    if (activeSessionData) activeSessionData.apiCalls = [];
    selectedApiIndex = 0;
    lastApiListSig = '';
    lastDetailSig = '';
    await refreshStudio(true);
    showToast('ล้างรายการ API ทั้งหมดเรียบร้อยค่ะ 🧹');
  });

  document.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      currentApiFilter = pill.getAttribute('data-filter') || 'all';
      renderApiTab(activeSessionData, currentAllApis, true);
    });
  });

  if (apiSearchInput) {
    apiSearchInput.addEventListener('input', (e) => {
      const val = (e.target.value || '').trim().toLowerCase();
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        apiSearchQuery = val;
        renderApiTab(activeSessionData, currentAllApis, true);
      }, 150);
    });
  }

  // Render Form Tab
  function renderFormTab(session, force = false) {
    const fields = (session && session.formFields) ? session.formFields : [];
    const submitSel = (session && session.submitButton) ? session.submitButton.selector : '';
    const lastFieldTs = fields.length > 0 ? fields[fields.length - 1].updatedAt : 0;
    const formSig = `${session ? session.id : 'none'}|${fields.length}|${lastFieldTs}|${submitSel}`;

    if (!force && formSig === lastFormSig) return;
    lastFormSig = formSig;

    if (fields.length === 0) {
      formFieldsContainer.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">📝</span>
          <p>ยังไม่พบข้อมูลฟอร์ม</p>
          <small>ลองพิมพ์ข้อความ หรือเลือกตัวเลือกในหน้าเว็บขณะเปิดบันทึกค่ะ</small>
        </div>
      `;
      submitButtonCard.style.display = 'none';
      return;
    }

    let fieldsHtml = '';
    fields.forEach(f => {
      const label = f.label || f.name || f.id || 'ฟิลด์ข้อมูล';
      const valPreview = f.selectedText ? `${f.value} (${f.selectedText})` : String(f.value ?? '');
      fieldsHtml += `
        <div class="field-card">
          <div class="field-header">
            <span class="field-label">${escapeHtml(label)}</span>
            <span class="field-type">${escapeHtml(f.type || f.tag)}${f.isIframe ? ' • iframe' : ''}</span>
          </div>
          <div class="field-value">${escapeHtml(valPreview.slice(0, 300))}</div>
          <div class="field-selectors">
            <span>CSS: <code>${escapeHtml(f.selector || '-')}</code></span><br>
            <span>XPath: <code>${escapeHtml(f.xpath || '-')}</code></span>
          </div>
        </div>
      `;
    });

    formFieldsContainer.innerHTML = fieldsHtml;

    if (session && session.submitButton) {
      submitButtonCard.style.display = 'block';
      submitBtnText.innerText = session.submitButton.text || '(ไม่มีข้อความ)';
      submitBtnSelector.innerText = session.submitButton.selector || '-';
    } else {
      submitButtonCard.style.display = 'none';
    }
  }

  // Dynamic Auth Resolver
  function resolveAuthContext(session, apis) {
    const authSummary = (session && session.authSummary) || {};
    const bearerSet = new Set(authSummary.bearerTokens || []);
    const apiKeys = Object.assign({}, authSummary.apiKeys || {});

    if (Array.isArray(apis)) {
      apis.forEach(a => {
        const hdrs = a.requestHeaders || {};
        for (const [k, v] of Object.entries(hdrs)) {
          const lk = k.toLowerCase();
          const val = String(v);
          if (lk === 'authorization' && val.toLowerCase().startsWith('bearer ')) {
            bearerSet.add(val.slice(7).trim());
          } else if (lk.includes('api-key') || lk.includes('apikey') || lk === 'x-api-key') {
            apiKeys[k] = val;
          }
        }
      });
    }

    const bearers = Array.from(bearerSet);
    const clientAuth = (session && session.clientAuth) || {};
    return {
      bearerToken: bearers[0] || clientAuth.local_token || clientAuth.session_token || 'None',
      allBearers: bearers,
      apiKeys: apiKeys
    };
  }

  // Render Auth Tab
  function renderAuthTab(session, force = false) {
    const cookies = (session && session.cookies) ? session.cookies : [];
    const apis = (session && session.apiCalls && session.apiCalls.length > 0) ? session.apiCalls : currentAllApis;
    const authInfo = resolveAuthContext(session, apis);
    const clientKeys = (session && session.clientAuth) ? Object.keys(session.clientAuth).length : 0;
    const authSig = `${session ? session.id : 'none'}|${session ? session.url : ''}|${cookies.length}|${authInfo.allBearers.length}|${clientKeys}`;

    if (!force && authSig === lastAuthSig) return;
    lastAuthSig = authSig;

    if (!session && (!apis || apis.length === 0)) {
      if (authDomainText) authDomainText.innerText = '-';
      if (authCookiesCount) authCookiesCount.innerText = '0 รายการ';
      if (authBearerText) authBearerText.innerText = 'ไม่พบ';
      if (authCookieStringDisplay) authCookieStringDisplay.value = '';
      if (authTokensDisplay) authTokensDisplay.innerText = 'ยังไม่พบ Token ใน LocalStorage หรือ Header';
      if (authCookiesDetailCount) authCookiesDetailCount.innerText = '0';
      if (authCookiesTableBody) authCookiesTableBody.innerHTML = '<tr><td colspan="4" style="text-align: center; color: #888;">ไม่มีคุกกี้</td></tr>';
      return;
    }

    let domain = '-';
    if (session && session.url) {
      try { domain = new URL(session.url).hostname; } catch (_) { domain = session.url; }
    }
    if (authDomainText) authDomainText.innerText = domain;
    if (authCookiesCount) authCookiesCount.innerText = `${cookies.length} รายการ`;
    if (authCookiesDetailCount) authCookiesDetailCount.innerText = cookies.length;

    const cookieStr = (session && session.cookieString) || (cookies.map(c => `${c.name}=${c.value}`).join('; '));
    if (authCookieStringDisplay) authCookieStringDisplay.value = cookieStr;

    const clientAuth = (session && session.clientAuth) || {};
    let hasAuth = false;
    const authDisplayParts = [];

    if (authInfo.allBearers.length > 0) {
      hasAuth = true;
      if (authBearerText) authBearerText.innerText = `ตรวจพบ Bearer (${authInfo.allBearers.length})`;
      authInfo.allBearers.forEach((tok, i) => authDisplayParts.push(`[Bearer Token #${i + 1}]:\n${tok}`));
    } else {
      if (authBearerText) authBearerText.innerText = 'ไม่พบ (ใช้ Cookie Session 🍪)';
    }

    if (Object.keys(authInfo.apiKeys).length > 0) {
      hasAuth = true;
      authDisplayParts.push(`[API Keys]:\n${JSON.stringify(authInfo.apiKeys, null, 2)}`);
    }

    if (Object.keys(clientAuth).length > 0) {
      hasAuth = true;
      authDisplayParts.push(`[Client Storage Auth Tokens]:\n${JSON.stringify(clientAuth, null, 2)}`);
    }

    if (authTokensDisplay) {
      authTokensDisplay.innerText = hasAuth ? authDisplayParts.join('\n\n') : 'ไม่พบ Header Authorization หรือ API Key เฉพาะเจาะจง (ระบบนี้ใช้ Cookie-based Session 🍪)';
    }

    if (authCookiesTableBody) {
      if (cookies.length === 0) {
        authCookiesTableBody.innerHTML = '<tr><td colspan="4" style="text-align: center; color: #888;">ไม่มีคุกกี้ (กดปุ่ม "ดึงคุกกี้ & Token สดเดี๋ยวนี้")</td></tr>';
      } else {
        authCookiesTableBody.innerHTML = cookies.map(c => `
          <tr>
            <td><strong>${escapeHtml(c.name)}</strong></td>
            <td style="max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(c.value)}">${escapeHtml(c.value)}</td>
            <td><span class="badge-${c.httpOnly ? 'http' : 'dom'}">${c.httpOnly ? 'HttpOnly 🛡️' : 'JS'}</span></td>
            <td>${c.secure ? '🔒' : '🔓'}</td>
          </tr>
        `).join('');
      }
    }
  }

  // Auth Quick Actions
  if (btnSyncAuth) {
    btnSyncAuth.addEventListener('click', async () => {
      btnSyncAuth.disabled = true;
      btnSyncAuth.innerText = '⏳ กำลังดึง...';
      try {
        const res = await sendMessageWithTimeout({ type: 'CAPTURE_CURRENT_AUTH' }, 3000);
        if (res && res.success) {
          if (!activeSessionData) {
            activeSessionData = {
              id: 'session_' + Date.now(),
              url: res.url,
              title: res.title,
              formFields: [],
              apiCalls: currentAllApis || []
            };
          }
          activeSessionData.cookies = res.cookies;
          activeSessionData.cookieString = res.cookieString;
          activeSessionData.cookieMap = res.cookieMap;
          await chrome.storage.local.set({ activeSession: activeSessionData });
          renderAuthTab(activeSessionData, true);
          renderCounters(activeSessionData, currentAllApis);
          showToast(`ดึงคุกกี้สำเร็จ ${res.count} รายการ 🎉`);
        } else {
          showToast('ไม่สามารถดึงคุกกี้ได้ (แท็บปัจจุบันอาจไม่ใช่หน้าเว็บ)');
        }
      } catch (err) {
        showToast(`ผิดพลาด: ${err.message}`);
      } finally {
        btnSyncAuth.disabled = false;
        btnSyncAuth.innerText = '⚡ ดึงคุกกี้ & Token สดเดี๋ยวนี้';
      }
    });
  }

  if (btnCopyCookieStr) {
    btnCopyCookieStr.addEventListener('click', () => {
      if (authCookieStringDisplay && authCookieStringDisplay.value) {
        navigator.clipboard.writeText(authCookieStringDisplay.value);
        showToast('คัดลอก Cookie Header สำเร็จแล้วค่ะ 📋🍪');
      } else {
        showToast('ยังไม่มีคุกกี้ให้คัดลอกค่ะ');
      }
    });
  }

  if (btnCopyAuthToken) {
    btnCopyAuthToken.addEventListener('click', () => {
      const authInfo = resolveAuthContext(activeSessionData, currentAllApis);
      const token = (authInfo.bearerToken && authInfo.bearerToken !== 'None')
        ? authInfo.bearerToken
        : (authCookieStringDisplay && authCookieStringDisplay.value);
      if (token) {
        navigator.clipboard.writeText(token);
        showToast('คัดลอกกุญแจ Token เรียบร้อยแล้วค่ะ 🔑✨');
      } else {
        showToast('ไม่พบ Token ที่จะคัดลอกค่ะ');
      }
    });
  }

  // Refill DOM Action
  btnRefillDom.addEventListener('click', async () => {
    const fields = (activeSessionData && activeSessionData.formFields) ? activeSessionData.formFields : [];
    if (fields.length === 0) {
      alert('ยังไม่มีข้อมูลฟอร์มให้กรอกค่ะ');
      return;
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return;

    chrome.tabs.sendMessage(tab.id, {
      type: 'ACTION_AUTO_FILL',
      fields: fields,
      autoSubmit: false
    }, (res) => {
      if (chrome.runtime.lastError) {
        alert('ไม่สามารถเชื่อมต่อหน้าเว็บได้ (ลองรีเฟรชหน้าเว็บแล้วลองใหม่นะคะ)');
        return;
      }
      if (res && res.success) {
        showToast(`กรอกลงหน้าเว็บสำเร็จ ${res.filledCount} ช่องค่ะ ⚡`);
      } else {
        alert('ไม่สามารถกรอกข้อมูลได้ (ตรวจสอบว่าอยู่หน้าเว็บเดิมหรือไม่)');
      }
    });
  });

  // Deduplicate & Prioritize meaningful APIs
  function selectPrioritizedApis(apis, maxCount = 12) {
    if (!Array.isArray(apis) || apis.length === 0) return [];
    const bySignature = new Map();

    apis.forEach((a) => {
      let pathname = a.url || '';
      try { pathname = new URL(a.url).pathname; } catch (_) {}
      const op = a.operationName || (a.requestBody && a.requestBody.operationName) || '';
      const sig = `${a.method || 'GET'}|${pathname}|${op}`;
      const existing = bySignature.get(sig);
      if (!existing || a.isForm || !existing.isForm) {
        bySignature.set(sig, a);
      }
    });

    const unique = Array.from(bySignature.values());
    const prioritized = [
      ...unique.filter(a => a.isForm),
      ...unique.filter(a => !a.isForm && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(a.method)),
      ...unique.filter(a => !a.isForm && !['POST', 'PUT', 'PATCH', 'DELETE'].includes(a.method))
    ];
    return prioritized.slice(0, maxCount);
  }

  // Master AI Prompt Generator
  function generateAiPrompt(session) {
    if (!session) return '';

    const url = session.url || '-';
    const title = session.title || '-';
    const dateStr = session.startTime ? new Date(session.startTime).toLocaleString('th-TH') : new Date().toLocaleString('th-TH');
    const apis = (session.apiCalls && session.apiCalls.length > 0) ? session.apiCalls : currentAllApis;

    const authInfo = resolveAuthContext(session, apis);
    const cookieStr = session.cookieString || '-';
    const apiKeysLine = Object.keys(authInfo.apiKeys).length > 0
      ? `* **🗝️ API Keys:** \`${JSON.stringify(authInfo.apiKeys)}\`\n`
      : '';

    const fields = session.formFields || [];
    let formTable = '';
    if (fields.length > 0) {
      formTable = `| ลำดับ | ชื่อฟิลด์ (Label / Name) | ประเภท / ID | CSS Selector | XPath | ค่าที่กรอกจริง (Value) |\n| :--- | :--- | :--- | :--- | :--- | :--- |\n`;
      fields.forEach((f, idx) => {
        const label = f.label || f.name || f.id || `Field_${idx + 1}`;
        const tagId = `${f.type || f.tag || 'input'}${f.id ? ' (#' + f.id + ')' : ''}`;
        const val = f.value !== undefined ? String(f.value) : '';
        formTable += `| ${idx + 1} | **${label}** | \`${tagId}\` | \`${f.selector || '-'}\` | \`${f.xpath || '-'}\` | \`${val}\` |\n`;
      });
      if (session.submitButton) {
        formTable += `\n* **🔘 ปุ่ม Submit:** \`${session.submitButton.text || '-'}\` (Selector: \`${session.submitButton.selector || '-'}\`)\n`;
      }
    } else {
      formTable = `*(ไม่มีข้อมูลฟอร์มบนหน้านี้ เป็นการเรียก Network API โดยตรง)*\n`;
    }

    let apiDetails = '';
    if (apis && apis.length > 0) {
      const prioritizedApis = selectPrioritizedApis(apis, 12);
      apiDetails = `> *(ตรวจพบทั้งหมด ${apis.length} รายการ — คัดสรรเฉพาะ ${prioritizedApis.length} Endpoints/Operations สำคัญที่ไม่ซ้ำซ้อน)*\n`;
      prioritizedApis.forEach((a, idx) => {
        let bodyFormatted = 'ไม่มี Payload (No Body)';
        if (a.requestBody) {
          bodyFormatted = formatJsonDisplay(a.requestBody).slice(0, 3500);
        }
        let resFormatted = 'ไม่มี Response Body';
        if (a.responseBody) {
          resFormatted = formatJsonDisplay(a.responseBody).slice(0, 3500);
        }

        const opTag = a.operationName ? ` (Operation: ${a.operationName})` : '';
        apiDetails += `
### 🌐 API รายการที่ ${idx + 1}: \`[${a.method}] ${a.url}\`${opTag}
* **สถานะตอบกลับ (Status):** \`${a.status || '-'} ${a.statusText || ''}\` (ใช้เวลา ${a.durationMs || 0}ms)
* **หมวดหมู่:** \`${a.category || (a.isForm ? 'FORM SUBMIT' : a.method)}\`
* **Request Headers ที่จำเป็น:**
\`\`\`json
${JSON.stringify(a.requestHeaders || {}, null, 2)}
\`\`\`
* **Request Body / Payload:**
\`\`\`json
${bodyFormatted}
\`\`\`
* **Response Output:**
\`\`\`json
${resFormatted}
\`\`\`
`;
      });
    } else {
      apiDetails = `*(ยังไม่มี Network API บันทึกไว้)*\n`;
    }

    return `# 🤖 [AI Automation Request] ข้อมูลหน้าเว็บจริงที่ดักจับได้ (AI-Ready Context)

> **สำหรับ AI Assistant (Claude / ChatGPT / Cursor / Antigravity):**
> ผู้ใช้งานคือผู้พัฒนาสาย Vibe Coding (ไม่ได้เขียนโค้ดด้วยตัวเอง) ต้องการให้คุณทำหน้าที่เป็น Senior Full-Stack & Automation Engineer ช่วยวิเคราะห์ข้อมูลที่ดักจับได้สด ๆ จากเบราว์เซอร์ด้านล่างนี้ แล้วเขียนโค้ดอัตโนมัติที่พร้อมรัน (100% Ready-to-Run) ตามคำสั่งที่ผู้ใช้ต้องการ

---

## 📌 1. บริบทหน้าเว็บ & การยืนยันตัวตน (Context & Auth)
* **URL:** \`${url}\`
* **หัวข้อหน้าเว็บ (Title):** \`${title}\`
* **เวลาที่ดักจับ:** \`${dateStr}\`
* **🔑 Bearer Token:**
\`\`\`text
${authInfo.bearerToken}
\`\`\`
${apiKeysLine}* **🍪 Cookie Header:**
\`\`\`text
${cookieStr}
\`\`\`

---

## 📝 2. โครงสร้างฟอร์มที่กรอกจริงบนหน้าเว็บ (DOM Form Fields)
${formTable}

---

## 📡 3. รายการ Network API ที่ดักจับได้จริง (Intercepted API Calls)
${apiDetails}

---

## 🎯 4. คำสั่งที่ต้องการให้ AI ปฏิบัติการ (Instructions for AI)
โปรดวิเคราะห์ข้อมูลข้างต้น แล้วเขียนโค้ดอัตโนมัติให้ผู้ใช้ทันที:
1. **กรณีต้องการยิง API ตรง:** เขียนสคริปต์ Python (\`requests\`) ที่มี Headers, Auth/Cookies, และ Payload ครบถ้วน พร้อมระบบ Retry และข้อความแสดงผลภาษาไทย
2. **กรณีต้องการสร้างบอทจำลองเบราว์เซอร์:** เขียนสคริปต์ Playwright (Python หรือ Node.js) กรอกข้อมูลตามพิกัด CSS Selector / XPath ด้านบนทีละช่องเหมือนมนุษย์
3. **กรณีนำเข้าข้อมูลจำนวนมาก (Batch Import):** เขียนระบบอ่านไฟล์ CSV/Excel แล้วนำไปวนลูปยิง API สร้างข้อมูลต่อเนื่องพร้อมหน่วงเวลา (Rate-limit delay)
*(โปรดเขียนโค้ดฉบับสมบูรณ์ ไม่ย่อ ไม่ใช้ Mock data และแนะนำคำสั่งรันใน Terminal แบบเข้าใจง่าย)*
`;
  }

  // Header Copy AI Prompt Button
  const btnSidepanelCopyAi = document.getElementById('btn-sidepanel-copy-ai');
  if (btnSidepanelCopyAi) {
    btnSidepanelCopyAi.addEventListener('click', async () => {
      let target = activeSessionData;
      if (!target && currentAllApis.length > 0) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => [null]);
        target = {
          url: tab ? tab.url : '-',
          title: tab ? tab.title : 'Live API Capture',
          apiCalls: currentAllApis,
          formFields: []
        };
      }
      if (!target) {
        showToast('⚠️ ยังไม่มีข้อมูลให้สร้าง Prompt ค่ะ');
        return;
      }
      if (!target.cookieString) {
        const authRes = await sendMessageWithTimeout({ type: 'CAPTURE_CURRENT_AUTH' }, 1500);
        if (authRes && authRes.success && authRes.cookieString) {
          target = Object.assign({}, target, { cookies: authRes.cookies, cookieString: authRes.cookieString });
        }
      }
      const promptText = generateAiPrompt(target);
      await navigator.clipboard.writeText(promptText);
      showToast('🤖 คัดลอก Prompt สำหรับ AI เรียบร้อยแล้วค่ะ!');
    });
  }

  // Export Full Session JSON from Sidepanel
  if (btnExportSessionJson) {
    btnExportSessionJson.addEventListener('click', () => {
      let targetData = activeSessionData;
      if (!targetData && currentAllApis.length > 0) {
        targetData = { id: `live_${Date.now()}`, apiCalls: currentAllApis, formFields: [] };
      }
      if (!targetData) {
        showToast('⚠️ ยังไม่มีข้อมูลให้ดาวน์โหลดค่ะ');
        return;
      }
      const blob = new Blob([JSON.stringify(targetData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${targetData.id || 'capture'}_full.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('💾 ดาวน์โหลดไฟล์ Session JSON เต็มเรียบร้อยแล้วค่ะ!');
    });
  }

  // Code Generator
  codegenTarget.addEventListener('change', updateCodeGenerator);

  function pickDefaultApi(apis) {
    if (!apis || apis.length === 0) return null;
    if (apis[selectedApiIndex]) return apis[selectedApiIndex];
    return apis.find(a => a.isForm) || apis.find(a => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(a.method)) || apis[0];
  }

  function updateCodeGenerator() {
    const target = codegenTarget.value;
    const apis = (activeSessionData && activeSessionData.apiCalls && activeSessionData.apiCalls.length > 0)
      ? activeSessionData.apiCalls
      : currentAllApis;
    const fields = (activeSessionData && activeSessionData.formFields) ? activeSessionData.formFields : [];
    const submitBtn = activeSessionData ? activeSessionData.submitButton : null;
    const currentApi = pickDefaultApi(apis);
    const pageUrl = activeSessionData ? (activeSessionData.url || 'https://example.com') : 'https://example.com';

    let code = '';
    if (target === 'ai-prompt') {
      const promptTarget = activeSessionData || (apis.length > 0 ? { url: pageUrl, title: 'Live API', apiCalls: apis, formFields: fields } : null);
      code = generateAiPrompt(promptTarget);
    } else if (target === 'python') {
      code = generatePythonRequests(currentApi);
    } else if (target === 'python-batch') {
      code = generatePythonBatchCsv(currentApi, fields);
    } else if (target === 'playwright') {
      code = generatePlaywrightScript(pageUrl, fields, submitBtn);
    } else if (target === 'ai-agent') {
      code = generateAiAgentSchema(pageUrl, fields, submitBtn, currentApi);
    } else if (target === 'curl') {
      code = generateCurl(currentApi);
    } else if (target === 'node') {
      code = generateNodeScript(currentApi);
    }

    generatedCodeDisplay.innerText = code;
  }

  btnCopyCode.addEventListener('click', () => {
    navigator.clipboard.writeText(generatedCodeDisplay.innerText);
    showToast('คัดลอกโค้ดสคริปต์เรียบร้อยค่ะ 📋');
  });

  function buildAuthHeaders(api) {
    const headers = Object.assign({}, (api && api.requestHeaders) || {});
    delete headers['host'];
    delete headers['content-length'];

    const authInfo = resolveAuthContext(activeSessionData, currentAllApis);
    if (activeSessionData && activeSessionData.cookieString && !headers['Cookie'] && !headers['cookie']) {
      headers['Cookie'] = activeSessionData.cookieString;
    }
    if (authInfo.bearerToken && authInfo.bearerToken !== 'None' && !headers['Authorization'] && !headers['authorization']) {
      headers['Authorization'] = `Bearer ${authInfo.bearerToken}`;
    }
    for (const [k, v] of Object.entries(authInfo.apiKeys || {})) {
      if (!headers[k]) headers[k] = v;
    }
    return headers;
  }

  function generatePythonRequests(api) {
    if (!api) return '# ไม่พบข้อมูล API ที่ดักจับได้ กรุณาบันทึกข้อมูลก่อนค่ะ';
    const method = (api.method || 'GET').toLowerCase();
    const headers = buildAuthHeaders(api);
    const headersPy = toPythonLiteral(headers, 4);
    const hasQuery = api.queryParams && Object.keys(api.queryParams).length > 0;
    const baseUrl = (() => {
      try {
        const u = new URL(api.url);
        return hasQuery ? `${u.origin}${u.pathname}` : api.url;
      } catch (_) { return api.url; }
    })();

    const paramsLine = hasQuery ? `\n    params = ${toPythonLiteral(api.queryParams, 4)}` : '';
    const paramsArg = hasQuery ? ',\n                params=params' : '';

    let payloadLine = '';
    let bodyArg = '';
    if (['post', 'put', 'patch', 'delete'].includes(method) && api.requestBody !== undefined && api.requestBody !== null) {
      if (typeof api.requestBody === 'object') {
        if (api.requestBody._urlSearchParams) {
          payloadLine = `\n    payload = ${toPythonLiteral(api.requestBody._urlSearchParams, 4)}`;
          bodyArg = ',\n                data=payload';
        } else if (api.requestBody._formData) {
          payloadLine = `\n    payload = ${toPythonLiteral(api.requestBody._formData, 4)}`;
          bodyArg = ',\n                data=payload';
        } else {
          payloadLine = `\n    payload = ${toPythonLiteral(api.requestBody, 4)}`;
          bodyArg = ',\n                json=payload';
        }
      } else {
        payloadLine = `\n    payload = ${JSON.stringify(String(api.requestBody))}`;
        bodyArg = ',\n                data=payload';
      }
    }

    return `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ==============================================================================
# 🚀 Python Direct API Automation Script (Ready-to-Run with Retry, Cookies & Auth)
# Generated by Form & API Interceptor Studio v1.3.0
# Target Endpoint: ${api.url}
# ==============================================================================

import requests
import json
import time

def run_automation(max_retries=3):
    url = ${JSON.stringify(baseUrl)}
    headers = ${headersPy}${paramsLine}${payloadLine}

    session = requests.Session()
    session.headers.update(headers)

    for attempt in range(1, max_retries + 1):
        print(f"🚀 [รอบที่ {attempt}/{max_retries}] กำลังส่ง [${api.method}] ไปยัง {url} ...")
        try:
            response = session.${method}(
                url${paramsArg}${bodyArg},
                timeout=20
            )
            print(f"📥 สถานะการตอบกลับ: {response.status_code} ({response.reason})")

            if response.status_code >= 500 and attempt < max_retries:
                time.sleep(1.5 * attempt)
                continue

            try:
                data = response.json()
                print("📄 ข้อมูลที่ได้รับ (JSON):")
                print(json.dumps(data, indent=2, ensure_ascii=False))
                return data
            except Exception:
                print("📄 ข้อมูลที่ได้รับ (Text):", response.text[:1000])
                return response.text
        except requests.RequestException as err:
            print(f"⚠️ เชื่อมต่อขัดข้อง: {err}")
            if attempt < max_retries:
                time.sleep(1.5 * attempt)
            else:
                raise

if __name__ == "__main__":
    run_automation()
`;
  }

  function generatePythonBatchCsv(api, fields) {
    if (!api) return '# ไม่พบข้อมูล API ที่ดักจับได้ กรุณาบันทึกข้อมูลก่อนค่ะ';
    const method = (api.method || 'POST').toLowerCase();
    const headers = buildAuthHeaders(api);
    const headersPy = toPythonLiteral(headers, 4);

    let templateObj = {};
    let useFormData = false;
    if (api.requestBody && typeof api.requestBody === 'object' && !Array.isArray(api.requestBody)) {
      if (api.requestBody._urlSearchParams || api.requestBody._formData) {
        useFormData = true;
        templateObj = api.requestBody._urlSearchParams || api.requestBody._formData;
      } else {
        templateObj = api.requestBody;
      }
    } else if (Array.isArray(fields) && fields.length > 0) {
      fields.forEach(f => {
        const key = f.name || f.id || f.label || 'field';
        templateObj[key] = f.value ?? '';
      });
    }

    const templatePy = toPythonLiteral(templateObj, 8);
    const colsSample = Object.keys(templateObj).slice(0, 8);
    const reqSendKwarg = useFormData ? 'data=payload' : 'json=payload';

    return `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ==============================================================================
# 📊 Python Batch CSV Importer (อ่านไฟล์ CSV แล้ววนลูปยิง API อัตโนมัติ)
# Generated by Form & API Interceptor Studio v1.3.0
# คอลัมน์ตัวอย่างในไฟล์ batch_input.csv: ${colsSample.join(', ') || 'ใส่ชื่อฟิลด์ให้ตรงกับ Payload'}
# ==============================================================================

import csv
import json
import time
import copy
from pathlib import Path
import requests

API_URL = ${JSON.stringify(api.url)}
HEADERS = ${headersPy}
BASE_TEMPLATE = ${templatePy}

INPUT_CSV = Path("batch_input.csv")
OUTPUT_CSV = Path("batch_results.csv")
DELAY_SECONDS = 1.0  # หน่วงเวลาระหว่างรายการ ป้องกัน Rate Limit

def deep_override(target_dict, row):
    """นำค่าจากแถว CSV ที่มีชื่อคอลัมน์ตรงกับ Key มาแทนที่ใน Template"""
    updated = copy.deepcopy(target_dict)
    for k, v in list(updated.items()):
        if isinstance(v, dict):
            updated[k] = deep_override(v, row)
        elif k in row and row[k] != "":
            updated[k] = row[k]
    return updated

def ensure_sample_csv():
    if INPUT_CSV.exists():
        return
    cols = list(BASE_TEMPLATE.keys()) if BASE_TEMPLATE else ["value"]
    with open(INPUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=cols)
        writer.writeheader()
        writer.writerow({k: BASE_TEMPLATE.get(k, "") for k in cols})
    print(f"📝 สร้างไฟล์ตัวอย่าง {INPUT_CSV} ให้แล้ว กรุณาเติมข้อมูลและรันซ้ำได้เลยค่ะ")

def run_batch():
    ensure_sample_csv()
    with open(INPUT_CSV, "r", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))

    session = requests.Session()
    session.headers.update(HEADERS)
    results = []

    print(f"🚀 เริ่มนำเข้าข้อมูลทั้งหมด {len(rows)} แถว จาก {INPUT_CSV} ...")
    for idx, row in enumerate(rows, 1):
        payload = deep_override(BASE_TEMPLATE, row)
        try:
            resp = session.${method}(API_URL, ${reqSendKwarg}, timeout=20)
            ok = 200 <= resp.status_code < 300
            status_icon = "✅" if ok else "⚠️"
            print(f"[{idx}/{len(rows)}] {status_icon} Status: {resp.status_code}")
            results.append({"row": idx, "status_code": resp.status_code, "success": ok, "response": resp.text[:300]})
        except Exception as err:
            print(f"[{idx}/{len(rows)}] ❌ Error: {err}")
            results.append({"row": idx, "status_code": 0, "success": False, "response": str(err)})

        if idx < len(rows):
            time.sleep(DELAY_SECONDS)

    with open(OUTPUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["row", "status_code", "success", "response"])
        writer.writeheader()
        writer.writerows(results)
    print(f"🎉 เสร็จสิ้น! บันทึกผลลัพธ์ลงไฟล์: {OUTPUT_CSV}")

if __name__ == "__main__":
    run_batch()
`;
  }

  function generatePlaywrightScript(url, fields, submitBtn) {
    let fieldActions = '';
    let lastPageUrl = url;
    fields.forEach(f => {
      const label = f.label || f.name || f.id || 'ฟิลด์';
      const selector = f.selector || (f.id ? `#${f.id}` : `[name="${f.name}"]`);
      const safeSel = JSON.stringify(selector);
      if (f.pageUrl && f.pageUrl !== lastPageUrl && !f.isIframe) {
        lastPageUrl = f.pageUrl;
        fieldActions += `\n        # --- เปลี่ยนหน้าไปยัง: ${f.pageUrl} ---\n        await page.wait_for_url(${JSON.stringify('**' + (() => { try { return new URL(f.pageUrl).pathname; } catch (_) { return f.pageUrl; } })() + '*')}, timeout=10000)\n`;
      }
      const iframeHint = f.isIframe ? ' (อยู่ใน <iframe> — ปรับใช้ page.frame_locator(...) หากจำเป็น)' : '';
      if (f.type === 'checkbox') {
        fieldActions += `        # ${label}${iframeHint}\n        await page.locator(${safeSel}).set_checked(${f.value ? 'True' : 'False'})\n`;
      } else if (f.type === 'radio') {
        fieldActions += `        # ${label}${iframeHint}\n        await page.locator(${safeSel}).check()\n`;
      } else if (f.tag === 'select') {
        fieldActions += `        # ${label}${iframeHint}\n        await page.locator(${safeSel}).select_option(${JSON.stringify(String(f.value || ''))})\n`;
      } else if (f.type === 'contenteditable') {
        fieldActions += `        # ${label} (ContentEditable)${iframeHint}\n        await page.locator(${safeSel}).click()\n        await page.locator(${safeSel}).fill(${JSON.stringify(String(f.value || ''))})\n`;
      } else {
        fieldActions += `        # ${label}${iframeHint}\n        await page.locator(${safeSel}).fill(${JSON.stringify(String(f.value || ''))})\n`;
      }
    });

    const submitAction = submitBtn && submitBtn.selector
      ? `        # กดปุ่ม Submit: ${submitBtn.text || ''}\n        await page.locator(${JSON.stringify(submitBtn.selector)}).click()\n`
      : `        # กดปุ่ม Submit\n        await page.locator('button[type="submit"], input[type="submit"]').first.click()\n`;

    let cookieInjectCode = '';
    if (activeSessionData && activeSessionData.cookies && activeSessionData.cookies.length > 0) {
      const cleanCookies = activeSessionData.cookies.map(c => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path || '/',
        secure: Boolean(c.secure)
      }));
      cookieInjectCode = `\n        # 🍪 Inject Captured Cookies for instant login!\n        await context.add_cookies(${toPythonLiteral(cleanCookies, 8)})\n`;
    }

    return `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ==============================================================================
# 🎭 Playwright Browser Automation Script (React / SPA / Multi-Field Ready)
# Generated by Form & API Interceptor Studio v1.3.0
# ==============================================================================

import asyncio
from playwright.async_api import async_playwright

async def run_browser_automation():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False)
        context = await browser.new_context()
${cookieInjectCode}        page = await context.new_page()

        print("🌐 กำลังเปิดหน้าเว็บ:", ${JSON.stringify(url)})
        await page.goto(${JSON.stringify(url)}, wait_until="domcontentloaded")
        await page.wait_for_timeout(1500)

        print("📝 กำลังกรอกข้อมูลลงฟอร์มอัตโนมัติ...")
${fieldActions || '        # ไม่พบข้อมูลฟอร์มในเซสชันนี้\n'}
        print("🔘 กำลังกดส่งข้อมูล (Submit)...")
${submitAction}
        await page.wait_for_timeout(3000)
        print("✅ ดำเนินการเสร็จสมบูรณ์!")
        await browser.close()

if __name__ == "__main__":
    asyncio.run(run_browser_automation())
`;
  }

  function generateAiAgentSchema(url, fields, submitBtn, api) {
    const schema = {
      task: "Web Form Filling & Automation",
      target_url: url,
      elements_to_fill: fields.map(f => ({
        label: f.label || f.name,
        type: f.type,
        page_url: f.pageUrl || url,
        is_iframe: !!f.isIframe,
        css_selector: f.selector,
        xpath: f.xpath,
        value: f.value
      })),
      submit_element: submitBtn ? {
        text: submitBtn.text,
        selector: submitBtn.selector,
        xpath: submitBtn.xpath
      } : null,
      expected_api_target: api ? {
        method: api.method,
        url: api.url,
        operationName: api.operationName || null
      } : null
    };
    return JSON.stringify(schema, null, 2);
  }

  function escapeShellSingleQuote(str) {
    return String(str).replace(/'/g, "'\\''");
  }

  function serializeRequestBodyRaw(body) {
    if (!body) return null;
    if (typeof body === 'object') {
      if (body._urlSearchParams) {
        return body.raw || new URLSearchParams(body._urlSearchParams).toString();
      }
      if (body._formData) {
        return new URLSearchParams(body._formData).toString();
      }
      return JSON.stringify(body);
    }
    return String(body);
  }

  function generateCurl(api) {
    if (!api) return '# ไม่พบข้อมูล API';
    let cmd = `curl -X ${api.method} '${escapeShellSingleQuote(api.url)}' \\\n`;
    const headers = buildAuthHeaders(api);

    Object.entries(headers).forEach(([k, v]) => {
      cmd += `  -H '${escapeShellSingleQuote(k)}: ${escapeShellSingleQuote(v)}' \\\n`;
    });
    if (api.requestBody && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(api.method)) {
      const data = serializeRequestBodyRaw(api.requestBody);
      cmd += `  --data-raw '${escapeShellSingleQuote(data)}'`;
    }
    return cmd.replace(/ \\\n$/, '').trim();
  }

  function generateNodeScript(api) {
    if (!api) return '// ไม่พบข้อมูล API';
    const headers = buildAuthHeaders(api);
    const hasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(api.method) && api.requestBody;
    let bodyProp = '';
    if (hasBody) {
      if (typeof api.requestBody === 'object' && !api.requestBody._urlSearchParams && !api.requestBody._formData) {
        bodyProp = `,\n    body: JSON.stringify(${JSON.stringify(api.requestBody, null, 2)})`;
      } else {
        bodyProp = `,\n    body: ${JSON.stringify(serializeRequestBodyRaw(api.requestBody))}`;
      }
    }

    return `// Node.js Fetch Automation (Ready-to-Run with Cookies & Auth)
const runApi = async () => {
  const url = ${JSON.stringify(api.url)};
  const options = {
    method: ${JSON.stringify(api.method)},
    headers: ${JSON.stringify(headers, null, 4)}${bodyProp}
  };

  console.log("🚀 Sending request to:", url);
  const res = await fetch(url, options);
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch (_) {}
  console.log("Response status:", res.status);
  console.log("Response data:", data);
};

runApi();
`;
  }

  // Render History Tab
  function renderHistoryTab(sessions, force = false) {
    const firstId = sessions && sessions[0] ? sessions[0].id : 'empty';
    const historySig = `${sessions ? sessions.length : 0}|${firstId}`;
    if (!force && historySig === lastHistorySig) return;
    lastHistorySig = historySig;

    if (!sessions || sessions.length === 0) {
      historyListEl.innerHTML = '<p class="hint" style="text-align:center; padding:16px;">ยังไม่มีประวัติการบันทึก</p>';
      return;
    }

    let html = '';
    sessions.forEach((s, idx) => {
      const timeStr = s.startTime ? new Date(s.startTime).toLocaleTimeString() : '-';
      html += `
        <div class="history-item">
          <div>
            <div class="history-title">${escapeHtml(s.title || s.url || 'เซสชัน ' + (idx + 1))}</div>
            <div class="history-time">บันทึกเมื่อ: ${timeStr} • ฟอร์ม: ${(s.formFields || []).length} ช่อง • API: ${(s.apiCalls || []).length}</div>
          </div>
          <button class="btn-action" data-restore="${idx}">เรียกดู</button>
        </div>
      `;
    });
    historyListEl.innerHTML = html;

    historyListEl.querySelectorAll('[data-restore]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-restore'), 10);
        viewingHistoryIndex = idx;
        selectedApiIndex = 0;
        lastApiListSig = '';
        lastDetailSig = '';
        showToast(`โหลดประวัติเซสชันที่ ${idx + 1} เรียบร้อยค่ะ`);
        tabButtons[0].click();
        refreshStudio(true);
      });
    });
  }

  btnClearHistory.addEventListener('click', async () => {
    viewingHistoryIndex = null;
    await sendMessageWithTimeout({ type: 'CLEAR_RECORDINGS' }, 2000);
    lastHistorySig = '';
    await refreshStudio(true);
    showToast('ล้างประวัติทั้งหมดเรียบร้อยค่ะ');
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (storageDebounceTimer) clearTimeout(storageDebounceTimer);
    storageDebounceTimer = setTimeout(() => refreshStudio(false), 250);
  });

  await refreshStudio(true);
  setInterval(() => refreshStudio(false), 3000);
});
