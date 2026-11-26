// popup/popup.js

document.addEventListener('DOMContentLoaded', async () => {
  const toggleBtn = document.getElementById('toggle-record-btn');
  const btnText = document.getElementById('btn-text');
  const statusPill = document.getElementById('status-pill');
  const fieldsCountEl = document.getElementById('stat-fields-count');
  const apiCountEl = document.getElementById('stat-api-count');
  const authCountEl = document.getElementById('stat-auth-count');
  const previewEl = document.getElementById('latest-preview');
  const pageTag = document.getElementById('page-tag');
  const openSidepanelBtn = document.getElementById('open-sidepanel-btn');
  const quickRefillBtn = document.getElementById('quick-refill-btn');
  const exportJsonBtn = document.getElementById('export-json-btn');
  const forceResetBtn = document.getElementById('force-reset-btn');

  let currentTab = null;
  let isToggling = false;
  let isRefreshing = false;
  let lastRenderSignature = '';
  let storageDebounceTimer = null;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;
    if (tab && tab.url) {
      try {
        const urlObj = new URL(tab.url);
        pageTag.innerText = urlObj.hostname;
      } catch (_) {
        pageTag.innerText = tab.title || 'Tab';
      }
    }
  } catch (_) {}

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

  // Load and render status with lock + dirty-check to prevent UI freezing
  async function refreshState(force = false) {
    if (isRefreshing || isToggling) return;
    isRefreshing = true;

    try {
      const { isRecording, activeSession, recordedSessions = [], liveApiBuffer = [] } = await chrome.storage.local.get([
        'isRecording',
        'activeSession',
        'recordedSessions',
        'liveApiBuffer'
      ]);

      const latest = isRecording ? activeSession : (recordedSessions[0] || null);
      const fieldsCount = (latest && latest.formFields) ? latest.formFields.length : 0;
      const apiCount = (latest && latest.apiCalls && latest.apiCalls.length > 0)
        ? latest.apiCalls.length
        : (!isRecording && liveApiBuffer.length > 0 ? liveApiBuffer.length : 0);
      const authCount = (latest && latest.cookies) ? latest.cookies.length : 0;
      const sig = `${!!isRecording}|${latest ? latest.id : 'none'}|${fieldsCount}|${apiCount}|${authCount}`;

      if (!force && sig === lastRenderSignature) {
        return;
      }
      lastRenderSignature = sig;

      if (isRecording) {
        statusPill.innerText = 'REC 🔴';
        statusPill.className = 'status-pill recording';
        toggleBtn.className = 'btn btn-record is-recording';
        btnText.innerText = '⏹️ หยุดและบันทึกผล (Stop & Save)';
      } else {
        statusPill.innerText = 'IDLE ⚪';
        statusPill.className = 'status-pill idle';
        toggleBtn.className = 'btn btn-record';
        btnText.innerText = '🔴 เริ่มบันทึก (Start Recording)';
      }

      fieldsCountEl.innerText = fieldsCount;
      apiCountEl.innerText = apiCount;
      if (authCountEl) authCountEl.innerText = authCount;

      if (latest) {
        renderPreview(latest, liveApiBuffer);
      } else if (liveApiBuffer.length > 0) {
        renderPreview({ formFields: [], apiCalls: liveApiBuffer });
      } else {
        previewEl.innerHTML = '<p class="empty-hint">ยังไม่มีการบันทึก กดปุ่ม "เริ่มบันทึก" แล้วกรอกฟอร์มจริงบนหน้าเว็บได้เลยค่ะ</p>';
      }
    } catch (err) {
      console.warn('[Popup] Refresh error:', err);
    } finally {
      isRefreshing = false;
    }
  }

  function renderPreview(session, liveBufferFallback = []) {
    if (!session) return;
    const fields = session.formFields || [];
    const apis = (session.apiCalls && session.apiCalls.length > 0) ? session.apiCalls : liveBufferFallback;

    if (fields.length === 0 && apis.length === 0) {
      previewEl.innerHTML = '<p class="empty-hint">กำลังรอการกรอกฟอร์มหรือยิง API...</p>';
      return;
    }

    let html = '';
    fields.slice(-2).forEach(f => {
      const label = f.label || f.name || f.id || 'ฟิลด์';
      const valStr = String(f.value ?? '').slice(0, 60);
      html += `
        <div class="preview-item">
          <span class="preview-key">📝 ${escapeHtml(label)}:</span>
          <span class="preview-val">${escapeHtml(valStr)}</span>
        </div>
      `;
    });

    apis.slice(-2).forEach(a => {
      let urlPath = a.url;
      try {
        urlPath = new URL(a.url).pathname;
      } catch (_) {}

      html += `
        <div class="preview-item">
          <span class="preview-key" style="color:#10B981">🌐 [${escapeHtml(a.method || 'GET')}]</span>
          <span class="preview-val" title="${escapeHtml(a.url)}">${escapeHtml(urlPath)}</span>
        </div>
      `;
    });

    previewEl.innerHTML = html;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Toggle Recording (Crash-proof with fail-safe timeout recovery)
  toggleBtn.addEventListener('click', async () => {
    if (isToggling) return;
    isToggling = true;
    toggleBtn.disabled = true;

    try {
      const { isRecording } = await chrome.storage.local.get(['isRecording']);
      if (isRecording) {
        btnText.innerText = '⏳ กำลังหยุดและบันทึก...';
        const res = await sendMessageWithTimeout({ type: 'STOP_RECORDING' }, 3000);
        if (!res || (!res.success && res.timeout)) {
          await chrome.storage.local.set({ isRecording: false });
          try { await chrome.action.setBadgeText({ text: '' }); } catch (_) {}
          await sendMessageWithTimeout({ type: 'FORCE_RESET' }, 1500);
        }
      } else {
        btnText.innerText = '⏳ กำลังเริ่มบันทึก...';
        await sendMessageWithTimeout({
          type: 'START_RECORDING',
          url: currentTab ? currentTab.url : '',
          title: currentTab ? currentTab.title : ''
        }, 3000);
      }
    } catch (err) {
      console.warn('[Popup] Toggle recording error:', err);
      await chrome.storage.local.set({ isRecording: false }).catch(() => {});
    } finally {
      isToggling = false;
      toggleBtn.disabled = false;
      await refreshState(true);
    }
  });

  // Emergency Force Reset Button
  if (forceResetBtn) {
    forceResetBtn.addEventListener('click', async () => {
      forceResetBtn.innerText = '⏳ กำลังรีเซ็ต...';
      await sendMessageWithTimeout({ type: 'FORCE_RESET', clearBuffer: false }, 2000);
      await chrome.storage.local.set({ isRecording: false, activeSession: null }).catch(() => {});
      try { await chrome.action.setBadgeText({ text: '' }); } catch (_) {}
      forceResetBtn.innerText = '✅ รีเซ็ตแล้ว';
      setTimeout(() => { forceResetBtn.innerText = '🔄 รีเซ็ตสถานะ'; }, 1500);
      await refreshState(true);
    });
  }

  // Open SidePanel
  openSidepanelBtn.addEventListener('click', async () => {
    try {
      if (currentTab && currentTab.windowId && chrome.sidePanel && chrome.sidePanel.open) {
        await chrome.sidePanel.open({ windowId: currentTab.windowId });
        window.close();
        return;
      }
    } catch (_) {}
    await sendMessageWithTimeout({ type: 'OPEN_SIDEPANEL' }, 2000);
    window.close();
  });

  // Quick Refill
  quickRefillBtn.addEventListener('click', async () => {
    const { activeSession, recordedSessions = [] } = await chrome.storage.local.get(['activeSession', 'recordedSessions']);
    const latest = activeSession || recordedSessions[0];
    if (!latest || !latest.formFields || latest.formFields.length === 0) {
      alert('ยังไม่มีข้อมูลฟอร์มที่เคยบันทึกไว้ค่ะ');
      return;
    }

    if (!currentTab || !currentTab.id) return;
    try {
      chrome.tabs.sendMessage(currentTab.id, {
        type: 'ACTION_AUTO_FILL',
        fields: latest.formFields,
        autoSubmit: false
      }, (res) => {
        if (chrome.runtime.lastError) {
          alert('ไม่สามารถเชื่อมต่อกับหน้าเว็บนี้ได้ค่ะ (ลองรีเฟรชหน้าเว็บดูนะคะ)');
          return;
        }
        if (res && res.success) {
          alert(`กรอกข้อมูลสำเร็จ ${res.filledCount} ช่องค่ะ! ⚡`);
        } else {
          alert(`ไม่พบช่องตรงกันบนหน้านี้ค่ะ (${(res && res.errors) ? res.errors[0] : 'Mismatch'})`);
        }
      });
    } catch (e) {
      alert('ไม่สามารถเชื่อมต่อกับหน้าเว็บนี้ได้ค่ะ');
    }
  });

  // Deduplicate & Prioritize meaningful APIs (FORM / Mutations / Unique Endpoints) instead of blind slice(-6)
  function selectPrioritizedApis(apis, maxCount = 12) {
    if (!Array.isArray(apis) || apis.length === 0) return [];
    const bySignature = new Map();

    apis.forEach((a) => {
      let pathname = a.url || '';
      try { pathname = new URL(a.url).pathname; } catch (_) {}
      const op = a.operationName || (a.requestBody && a.requestBody.operationName) || '';
      const sig = `${a.method || 'GET'}|${pathname}|${op}`;
      const existing = bySignature.get(sig);
      // Prefer FORM-tagged or latest occurrence of each unique operation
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

  // Dynamically scan all intercepted headers + authSummary for Bearer Tokens & API keys
  function resolveAuthContext(session, apis) {
    const authSummary = session.authSummary || {};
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
    return {
      bearerToken: bearers[0] || (session.clientAuth ? (session.clientAuth.local_token || session.clientAuth.session_token || 'None') : 'None'),
      allBearers: bearers,
      apiKeys: apiKeys
    };
  }

  // 🤖 Generate Master AI Prompt for Vibe Coding
  function generateAiPrompt(session) {
    if (!session) return '';

    const url = session.url || (currentTab ? currentTab.url : '-');
    const title = session.title || (currentTab ? currentTab.title : '-');
    const dateStr = session.startTime ? new Date(session.startTime).toLocaleString('th-TH') : new Date().toLocaleString('th-TH');
    const apis = session.apiCalls || [];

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
    if (apis.length > 0) {
      const prioritizedApis = selectPrioritizedApis(apis, 12);
      apiDetails = `> *(ตรวจพบทั้งหมด ${apis.length} รายการ — คัดสรรเฉพาะ ${prioritizedApis.length} Endpoints/Operations สำคัญที่ไม่ซ้ำซ้อน)*\n`;
      prioritizedApis.forEach((a, idx) => {
        let bodyFormatted = 'ไม่มี Payload (No Body)';
        if (a.requestBody) {
          try {
            bodyFormatted = typeof a.requestBody === 'object' ? JSON.stringify(a.requestBody, null, 2) : String(a.requestBody);
            if (bodyFormatted.length > 3500) bodyFormatted = bodyFormatted.slice(0, 3500) + '\n... (ตัดทอนเพื่อความกระชับ)';
          } catch (_) {
            bodyFormatted = String(a.requestBody).slice(0, 1500);
          }
        }

        let resFormatted = 'ไม่มี Response Body';
        if (a.responseBody) {
          try {
            resFormatted = typeof a.responseBody === 'object' ? JSON.stringify(a.responseBody, null, 2) : String(a.responseBody);
            if (resFormatted.length > 3500) resFormatted = resFormatted.slice(0, 3500) + '\n... (ตัดทอนเพื่อความกระชับ)';
          } catch (_) {
            resFormatted = String(a.responseBody).slice(0, 1500);
          }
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

  // Copy AI Prompt Button Handler (Auto-captures fresh cookies even if live mode!)
  const copyAiPromptBtn = document.getElementById('copy-ai-prompt-btn');
  const copyAiText = document.getElementById('copy-ai-text');

  if (copyAiPromptBtn) {
    copyAiPromptBtn.addEventListener('click', async () => {
      const { activeSession, recordedSessions = [], liveApiBuffer = [] } = await chrome.storage.local.get([
        'activeSession',
        'recordedSessions',
        'liveApiBuffer'
      ]);

      let targetData = activeSession || recordedSessions[0];
      if (!targetData && liveApiBuffer.length > 0) {
        targetData = {
          url: currentTab ? currentTab.url : '',
          title: currentTab ? currentTab.title : '',
          apiCalls: liveApiBuffer,
          formFields: [],
          status: 'LIVE'
        };
      }

      if (!targetData) {
        alert('ยังไม่มีข้อมูลให้สร้าง Prompt ค่ะ ลองเปิดบันทึกหรือใช้งานหน้าเว็บก่อนนะคะ');
        return;
      }

      // Fetch live multi-origin cookies if missing
      if (!targetData.cookieString) {
        const authRes = await sendMessageWithTimeout({ type: 'CAPTURE_CURRENT_AUTH' }, 1500);
        if (authRes && authRes.success && authRes.cookieString) {
          targetData = Object.assign({}, targetData, {
            cookies: authRes.cookies,
            cookieString: authRes.cookieString
          });
        }
      }

      const promptText = generateAiPrompt(targetData);
      try {
        await navigator.clipboard.writeText(promptText);
        copyAiPromptBtn.classList.add('copied');
        if (copyAiText) copyAiText.innerText = '✅ คัดลอกสำเร็จ! แปะถาม AI ได้เลย';
        setTimeout(() => {
          copyAiPromptBtn.classList.remove('copied');
          if (copyAiText) copyAiText.innerText = 'คัดลอก Prompt สำหรับ AI (1 คลิก)';
        }, 3000);
      } catch (err) {
        const ta = document.createElement('textarea');
        ta.value = promptText;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        alert('📋 คัดลอก Prompt สำหรับ AI เรียบร้อยแล้วค่ะ!');
      }
    });
  }

  // Export Full Session JSON via Blob URL (supports arbitrary multi-MB size!)
  exportJsonBtn.addEventListener('click', async () => {
    const { activeSession, recordedSessions = [], liveApiBuffer = [] } = await chrome.storage.local.get([
      'activeSession',
      'recordedSessions',
      'liveApiBuffer'
    ]);
    let targetData = activeSession || recordedSessions[0];
    if (!targetData && liveApiBuffer.length > 0) {
      targetData = {
        id: `live_${Date.now()}`,
        url: currentTab ? currentTab.url : '',
        title: currentTab ? currentTab.title : '',
        apiCalls: liveApiBuffer,
        formFields: []
      };
    }
    if (!targetData) {
      alert('ยังไม่มีข้อมูลให้ดาวน์โหลดค่ะ');
      return;
    }

    const blob = new Blob([JSON.stringify(targetData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dlAnchor = document.createElement('a');
    dlAnchor.href = url;
    dlAnchor.download = `form_api_capture_${Date.now()}.json`;
    document.body.appendChild(dlAnchor);
    dlAnchor.click();
    dlAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (storageDebounceTimer) clearTimeout(storageDebounceTimer);
    storageDebounceTimer = setTimeout(() => refreshState(false), 250);
  });

  await refreshState(true);
  setInterval(() => refreshState(false), 2500);
});
