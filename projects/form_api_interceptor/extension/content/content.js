// content/content.js
// Runs in ISOLATED world across top frame & all iframes
// Coordinates DOM Form tracking (incl. React/MUI/contenteditable), forwards API events to Background SW, and handles Auto-Fill & Replay.

(function() {
  const IS_TOP_FRAME = (function() {
    try { return window.self === window.top; } catch (_) { return false; }
  })();

  let isRecording = false;
  let recordedFieldsMap = new Map();
  let recordedSubmitButton = null;
  let lastFormInteractionTime = 0;
  let lastSubmitClickTime = 0;
  let formSyncTimer = null;
  let contextInvalidated = false;

  function safeSendMessage(payload, callback) {
    if (contextInvalidated || !chrome.runtime || !chrome.runtime.id) {
      contextInvalidated = true;
      return;
    }
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          const msg = chrome.runtime.lastError.message || '';
          if (msg.includes('Extension context invalidated')) {
            contextInvalidated = true;
          }
          if (callback) callback(null);
          return;
        }
        if (callback) callback(response);
      });
    } catch (err) {
      if (String(err).includes('invalidated')) {
        contextInvalidated = true;
      }
      if (callback) callback(null);
    }
  }

  // Initialize state safely
  try {
    chrome.storage.local.get(['isRecording', 'activeSession'], (res) => {
      if (chrome.runtime.lastError) return;
      isRecording = !!res.isRecording;
      if (isRecording && res.activeSession && Array.isArray(res.activeSession.formFields)) {
        res.activeSession.formFields.forEach(f => {
          if (!f.pageUrl || f.pageUrl === window.location.href) {
            recordedFieldsMap.set(f.selector || f.id || f.name, f);
          }
        });
      }
    });
  } catch (_) {}

  // Listen for background state changes & actions
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'RECORDING_STATE_CHANGED') {
      isRecording = !!message.isRecording;
      if (isRecording) {
        recordedFieldsMap.clear();
        recordedSubmitButton = null;
      }
      if (IS_TOP_FRAME) sendResponse({ success: true });
      return IS_TOP_FRAME;
    }

    if (message.type === 'ACTION_AUTO_FILL') {
      const result = executeAutoFill(message.fields, message.autoSubmit, message.submitSelector);
      if (IS_TOP_FRAME) {
        if (result.filledCount > 0) {
          sendResponse(result);
          return true;
        }
        // Delay slightly when top frame matched 0 elements so any matching iframe can answer first
        setTimeout(() => sendResponse(result), 70);
        return true;
      }
      if (result.filledCount > 0) {
        // Yield briefly so top frame wins response race when both frames match
        setTimeout(() => sendResponse(result), 25);
        return true;
      }
      return false;
    }

    if (message.type === 'ACTION_REPLAY_API') {
      if (!IS_TOP_FRAME) return false;
      (async () => {
        try {
          const opts = {
            method: message.method || 'GET',
            headers: Object.assign({}, message.headers || {}),
            credentials: 'include'
          };
          delete opts.headers['host'];
          delete opts.headers['content-length'];

          if (['POST', 'PUT', 'PATCH'].includes(opts.method) && message.body) {
            opts.body = typeof message.body === 'object' ? JSON.stringify(message.body) : message.body;
          }

          const res = await fetch(message.url, opts);
          const text = await res.text();
          let data = text;
          try { data = JSON.parse(text); } catch (_) {}
          sendResponse({
            success: true,
            status: res.status,
            statusText: res.statusText,
            data: data
          });
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;
    }

    if (message.type === 'GET_PAGE_SUMMARY') {
      if (!IS_TOP_FRAME) return false;
      sendResponse({
        url: window.location.href,
        title: document.title,
        fieldsCount: recordedFieldsMap.size,
        fields: Array.from(recordedFieldsMap.values()),
        submitButton: recordedSubmitButton
      });
      return true;
    }

    return false;
  });

  // ==========================================
  // 1. Selector, XPath & Smart Label Helpers
  // ==========================================
  function getUniqueCssSelector(el) {
    if (!(el instanceof Element)) return '';
    if (el.id) {
      return `#${CSS.escape(el.id)}`;
    }
    if (el.name && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')) {
      const form = el.closest('form');
      const formSelector = form && form.id ? `#${CSS.escape(form.id)} ` : '';
      return `${formSelector}${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]`;
    }
    if (el.getAttribute('data-testid')) {
      return `[data-testid="${CSS.escape(el.getAttribute('data-testid'))}"]`;
    }
    if (el.getAttribute('aria-label')) {
      const tag = el.tagName.toLowerCase();
      return `${tag}[aria-label="${CSS.escape(el.getAttribute('aria-label'))}"]`;
    }

    const path = [];
    let cur = el;
    while (cur && cur.nodeType === Node.ELEMENT_NODE) {
      let selector = cur.nodeName.toLowerCase();
      if (cur.id) {
        path.unshift('#' + CSS.escape(cur.id));
        break;
      } else {
        let sib = cur, nth = 1;
        while ((sib = sib.previousElementSibling)) {
          if (sib.nodeName.toLowerCase() === selector) nth++;
        }
        if (nth !== 1) selector += `:nth-of-type(${nth})`;
      }
      path.unshift(selector);
      cur = cur.parentNode;
      if (path.length > 5) break;
    }
    return path.join(' > ');
  }

  function getElementXPath(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return `//*[@id="${el.id}"]`;
    if (el.name) return `//${el.tagName.toLowerCase()}[@name="${el.name}"]`;

    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      let count = 0;
      let sibling = cur.previousSibling;
      while (sibling) {
        if (sibling.nodeType === 1 && sibling.tagName === cur.tagName) count++;
        sibling = sibling.previousSibling;
      }
      const tagName = cur.tagName.toLowerCase();
      parts.unshift(tagName + (count > 0 ? `[${count + 1}]` : '[1]'));
      cur = cur.parentNode;
      if (parts.length > 6) break;
    }
    return '/' + parts.join('/');
  }

  function findAssociatedLabel(el) {
    if (!el) return '';
    // 1. Standard label[for="id"]
    if (el.id) {
      try {
        const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (label && label.textContent.trim()) return label.textContent.trim();
      } catch (_) {}
    }
    // 2. aria-labelledby
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const ref = document.getElementById(labelledBy.split(/\s+/)[0]);
      if (ref && ref.textContent.trim()) return ref.textContent.trim();
    }
    // 3. Parent <label>
    const parentLabel = el.closest('label');
    if (parentLabel && parentLabel.textContent.trim()) {
      return parentLabel.textContent.trim().replace(el.value || '', '').trim();
    }
    // 4. ARIA label / placeholder / title
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
    if (el.placeholder) return el.placeholder.trim();
    if (el.title) return el.title.trim();

    // 5. Preceding sibling label/span/div
    const prev = el.previousElementSibling;
    if (prev && ['LABEL', 'SPAN', 'DIV', 'P'].includes(prev.tagName)) {
      const text = (prev.textContent || '').trim();
      if (text && text.length < 60) return text;
    }

    // 6. Modern framework container lookup (MUI, AntD, Bootstrap form-group)
    const wrapper = el.closest('.MuiFormControl-root, .ant-form-item, .form-group, [class*="field"], [class*="input-group"]');
    if (wrapper) {
      const lbl = wrapper.querySelector('label, .ant-form-item-label, .form-label');
      if (lbl && lbl.textContent.trim() && lbl.textContent.trim().length < 60) {
        return lbl.textContent.trim();
      }
    }

    return el.name || el.id || '';
  }

  function isTrackableEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return true;
    const ce = el.getAttribute && el.getAttribute('contenteditable');
    if (ce === 'true' || ce === '' || ce === 'plaintext-only') return true;
    return false;
  }

  // ==========================================
  // 2. Debounced Form Field Tracking
  // ==========================================
  function scheduleFormSync(immediate = false) {
    if (!isRecording || recordedFieldsMap.size === 0 && !recordedSubmitButton) return;
    if (formSyncTimer) {
      clearTimeout(formSyncTimer);
      formSyncTimer = null;
    }
    const doSync = () => {
      safeSendMessage({
        type: 'RECORD_FORM_FIELDS',
        fields: Array.from(recordedFieldsMap.values()),
        submitButton: recordedSubmitButton
      });
    };

    if (immediate) {
      doSync();
    } else {
      formSyncTimer = setTimeout(doSync, 180);
    }
  }

  function handleFieldChange(e) {
    if (!isRecording) return;
    let el = e.target;
    if (!isTrackableEditable(el) && el && typeof el.closest === 'function') {
      el = el.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]');
    }
    if (!el || !isTrackableEditable(el)) return;

    const isContentEditable = !['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
    const type = isContentEditable ? 'contenteditable' : (el.type || el.tagName).toLowerCase();
    const selector = getUniqueCssSelector(el);
    const xpath = getElementXPath(el);
    const label = findAssociatedLabel(el);

    let val;
    let extra = {};
    if (isContentEditable) {
      val = (el.innerText || el.textContent || '').trim();
    } else if (type === 'checkbox') {
      val = el.checked;
    } else if (type === 'radio') {
      if (!el.checked) return;
      val = el.value || true;
    } else if (el.tagName === 'SELECT') {
      if (el.multiple) {
        val = Array.from(el.selectedOptions).map(o => o.value);
        extra.selectedText = Array.from(el.selectedOptions).map(o => o.text.trim()).join(', ');
      } else {
        val = el.value;
        const opt = el.options[el.selectedIndex];
        if (opt) extra.selectedText = opt.text.trim();
      }
    } else if (type === 'file' && el.files) {
      val = Array.from(el.files).map(f => f.name).join(', ');
    } else {
      val = el.value;
    }

    const fieldData = Object.assign({
      tag: el.tagName.toLowerCase(),
      type: type,
      name: el.name || '',
      id: el.id || '',
      label: label,
      selector: selector,
      xpath: xpath,
      placeholder: el.placeholder || el.getAttribute('data-placeholder') || '',
      value: val,
      formId: el.form ? (el.form.id || el.form.name || '') : '',
      pageUrl: window.location.href,
      isIframe: !IS_TOP_FRAME,
      updatedAt: Date.now()
    }, extra);

    recordedFieldsMap.set(selector, fieldData);
    lastFormInteractionTime = Date.now();
    scheduleFormSync(e.type === 'change' || e.type === 'focusout');
  }

  document.addEventListener('input', handleFieldChange, true);
  document.addEventListener('change', handleFieldChange, true);
  document.addEventListener('focusout', handleFieldChange, true);

  // Flush any typed fields right before traditional form navigation
  document.addEventListener('submit', (e) => {
    if (!isRecording) return;
    lastSubmitClickTime = Date.now();
    const form = e.target;
    if (form && form.tagName === 'FORM') {
      const submitBtn = form.querySelector('button[type="submit"], input[type="submit"], button:not([type="button"])');
      if (submitBtn && !recordedSubmitButton) {
        recordedSubmitButton = {
          text: (submitBtn.innerText || submitBtn.value || 'Submit').trim().slice(0, 80),
          selector: getUniqueCssSelector(submitBtn),
          xpath: getElementXPath(submitBtn),
          type: 'submit',
          pageUrl: window.location.href,
          timestamp: Date.now()
        };
      }
    }
    scheduleFormSync(true);
  }, true);

  window.addEventListener('pagehide', () => {
    if (isRecording && recordedFieldsMap.size > 0) {
      scheduleFormSync(true);
    }
  });

  // ==========================================
  // 3. Submit & Button Click Tracking
  // ==========================================
  document.addEventListener('click', (e) => {
    if (!e.target || typeof e.target.closest !== 'function') return;

    const btn = e.target.closest('button, input[type="submit"], [role="button"], a.btn, a.button');
    if (btn) {
      lastSubmitClickTime = Date.now();
      if (!isRecording) return;
      const text = (btn.innerText || btn.value || btn.getAttribute('aria-label') || '').trim().slice(0, 80);
      const selector = getUniqueCssSelector(btn);
      const xpath = getElementXPath(btn);

      recordedSubmitButton = {
        text: text,
        selector: selector,
        xpath: xpath,
        type: btn.type || 'button',
        pageUrl: window.location.href,
        timestamp: Date.now()
      };

      scheduleFormSync(true);
    }
  }, true);

  // ==========================================
  // 4. API Calls Interception (Custom Event -> Background SW)
  // ==========================================
  window.addEventListener('__FORM_API_INTERCEPTED__', (event) => {
    if (contextInvalidated) return;
    try {
      const apiData = JSON.parse(event.detail);
      const now = Date.now();

      const isRecentFormInput = (now - lastFormInteractionTime) < 4500;
      const isRecentSubmitClick = (now - lastSubmitClickTime) < 3500;
      const hasFormElements = recordedFieldsMap.size > 0;
      const isFormTriggered = (isRecentSubmitClick || isRecentFormInput) && hasFormElements;

      if (isFormTriggered) {
        apiData.isForm = true;
        apiData.category = 'FORM';
        apiData.badge = '📝 FORM';
        apiData.associatedFormSnapshot = Array.from(recordedFieldsMap.values());
        apiData.associatedSubmitButton = recordedSubmitButton;
      } else {
        apiData.isForm = false;
        apiData.associatedFormSnapshot = null;
        apiData.associatedSubmitButton = null;
        if (apiData.method === 'GET') {
          apiData.category = 'GET';
          apiData.badge = '📥 GET';
        } else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(apiData.method)) {
          apiData.category = 'POST';
          apiData.badge = '📤 ' + apiData.method;
        } else {
          apiData.category = 'OTHER';
          apiData.badge = '🌐 ' + apiData.method;
        }
      }

      const clientAuth = apiData.clientAuth || null;
      delete apiData.clientAuth;

      safeSendMessage({
        type: 'RECORD_API_EVENT',
        apiData: apiData,
        clientAuth: clientAuth,
        formFields: isRecording && recordedFieldsMap.size > 0 ? Array.from(recordedFieldsMap.values()) : null
      });
    } catch (err) {
      console.warn('[FormAPIInterceptor] Error forwarding API event:', err);
    }
  });

  // ==========================================
  // 5. React/Vue/Angular-Safe Auto-Fill Engine
  // ==========================================
  function setNativeInputValue(el, value) {
    try {
      const proto = el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT'
          ? window.HTMLSelectElement.prototype
          : window.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, value);
        return;
      }
    } catch (_) {}
    el.value = value;
  }

  function executeAutoFill(fields, autoSubmit = false, submitSelector = null) {
    if (!Array.isArray(fields) || fields.length === 0) {
      return { success: false, filledCount: 0, error: 'No fields provided' };
    }

    let filledCount = 0;
    const errors = [];

    fields.forEach(f => {
      let el = null;
      if (f.id) el = document.getElementById(f.id);
      if (!el && f.selector) {
        try { el = document.querySelector(f.selector); } catch (_) {}
      }
      if (!el && f.name) {
        try { el = document.querySelector(`[name="${CSS.escape(f.name)}"]`); } catch (_) {}
      }
      if (!el && f.xpath) {
        try {
          const res = document.evaluate(f.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
          el = res.singleNodeValue;
        } catch (_) {}
      }

      if (el) {
        try {
          el.focus();
          if (f.type === 'contenteditable' || el.isContentEditable) {
            el.textContent = f.value !== undefined ? String(f.value) : '';
          } else if (f.type === 'checkbox') {
            el.checked = Boolean(f.value);
          } else if (f.type === 'radio') {
            if (el.value === f.value || f.value === true) el.checked = true;
          } else if (el.tagName === 'SELECT') {
            const targetVal = f.value !== undefined ? String(f.value) : '';
            setNativeInputValue(el, targetVal);
            if (el.value !== targetVal && f.selectedText) {
              const matchedOpt = Array.from(el.options).find(o => o.text.trim() === f.selectedText);
              if (matchedOpt) setNativeInputValue(el, matchedOpt.value);
            }
          } else if (f.type !== 'file') {
            setNativeInputValue(el, f.value !== undefined ? String(f.value) : '');
          }

          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('blur', { bubbles: true }));
          filledCount++;
        } catch (err) {
          errors.push(`Field ${f.name || f.id}: ${err.message}`);
        }
      } else {
        errors.push(`Element not found for ${f.name || f.id || f.selector}`);
      }
    });

    if (autoSubmit && filledCount > 0) {
      setTimeout(() => {
        let btn = null;
        if (submitSelector) {
          try { btn = document.querySelector(submitSelector); } catch (_) {}
        }
        if (!btn) btn = document.querySelector('button[type="submit"], input[type="submit"]');
        if (btn) btn.click();
      }, 300);
    }

    return {
      success: filledCount > 0,
      filledCount: filledCount,
      totalFields: fields.length,
      errors: errors
    };
  }

})();
