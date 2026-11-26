// content/inject-interceptor.js
// Runs in MAIN world (Page Context) across top frame & all iframes
// Intercepts window.fetch (string URL & Request objects), XMLHttpRequest, and navigator.sendBeacon

(function() {
  if (window.__FORM_API_INTERCEPTOR_INJECTED__) return;
  window.__FORM_API_INTERCEPTED_VER__ = '1.3.0';
  window.__FORM_API_INTERCEPTOR_INJECTED__ = true;

  // Allow up to 500 KB per request/response body so full real-world payloads/responses stay intact
  // while protecting IPC & Chrome from multi-megabyte binary/blob freezes.
  const MAX_CAPTURE_CHARS = 500000;
  const IGNORED_EXTENSIONS = [
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico',
    '.css', '.woff', '.woff2', '.ttf', '.eot', '.otf',
    '.mp4', '.webm', '.mp3', '.wav', '.ogg',
    '.pbf', '.mvt', '.wasm', '.map', '.js'
  ];

  let lastAuthExtractTime = 0;

  function safeResolveUrl(url) {
    if (!url) return '';
    try {
      const str = String(url);
      return str.startsWith('http') ? str : new URL(str, window.location.href).href;
    } catch (_) {
      return String(url);
    }
  }

  function safeUrlParts(resolvedUrl) {
    try {
      const u = new URL(resolvedUrl);
      const queryParams = {};
      u.searchParams.forEach((v, k) => { queryParams[k] = v; });
      return {
        pathname: u.pathname,
        queryParams: queryParams,
        protocol: u.protocol,
        host: u.host
      };
    } catch (_) {
      return { pathname: resolvedUrl, queryParams: {}, protocol: '', host: '' };
    }
  }

  function shouldIgnoreUrl(url) {
    if (!url) return true;
    const str = String(url);
    const lower = str.toLowerCase();

    if (lower.startsWith('data:') || lower.startsWith('blob:') || lower.startsWith('chrome-extension:')) {
      return true;
    }
    if (lower.includes('127.0.0.1:8091') || lower.includes('localhost:8091')) {
      return true;
    }

    try {
      const resolved = safeResolveUrl(str);
      const u = new URL(resolved);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
      const pathLower = u.pathname.toLowerCase();
      return IGNORED_EXTENSIONS.some(ext => pathLower.endsWith(ext));
    } catch (_) {
      return false;
    }
  }

  function shouldIgnoreContentType(contentType) {
    if (!contentType) return false;
    const lower = contentType.toLowerCase();
    return lower.startsWith('image/') ||
           lower.startsWith('video/') ||
           lower.startsWith('audio/') ||
           lower.startsWith('font/') ||
           lower.includes('application/octet-stream') ||
           lower.includes('application/wasm') ||
           lower.includes('javascript') ||
           lower.includes('text/css');
  }

  function truncateValue(val, maxChars = MAX_CAPTURE_CHARS) {
    if (val === null || val === undefined) return val;
    try {
      if (typeof val === 'string') {
        if (val.length <= maxChars) return val;
        return val.slice(0, maxChars) + `\n... [ตัดทอนอัตโนมัติ: ขนาดเดิม ${(val.length / 1024).toFixed(1)} KB]`;
      }
      const str = JSON.stringify(val);
      if (!str || str.length <= maxChars) return val;
      return {
        _truncated: true,
        _originalSizeKB: Number((str.length / 1024).toFixed(1)),
        _preview: str.slice(0, maxChars) + '...'
      };
    } catch (_) {
      return String(val).slice(0, maxChars);
    }
  }

  function detectOperationName(requestBody) {
    if (!requestBody || typeof requestBody !== 'object') return null;
    if (requestBody.operationName) return String(requestBody.operationName);
    if (Array.isArray(requestBody) && requestBody[0] && requestBody[0].operationName) {
      return requestBody.map(item => item && item.operationName).filter(Boolean).join(', ');
    }
    return null;
  }

  function extractClientAuthTokensThrottled() {
    const now = Date.now();
    if (now - lastAuthExtractTime < 4000) {
      return null;
    }
    lastAuthExtractTime = now;
    const tokens = {};
    try {
      if (document.cookie) {
        tokens.documentCookie = document.cookie.slice(0, 16384);
      }
      if (window.localStorage) {
        const len = Math.min(localStorage.length, 150);
        for (let i = 0; i < len; i++) {
          const key = localStorage.key(i);
          if (key) {
            const lower = key.toLowerCase();
            if (lower.includes('token') || lower.includes('auth') || lower.includes('jwt') || lower.includes('key') || lower.includes('session')) {
              const v = localStorage.getItem(key);
              if (v && v.length < 16384) tokens['local_' + key] = v;
            }
          }
        }
      }
      if (window.sessionStorage) {
        const len = Math.min(sessionStorage.length, 150);
        for (let i = 0; i < len; i++) {
          const key = sessionStorage.key(i);
          if (key) {
            const lower = key.toLowerCase();
            if (lower.includes('token') || lower.includes('auth') || lower.includes('jwt') || lower.includes('key') || lower.includes('session')) {
              const v = sessionStorage.getItem(key);
              if (v && v.length < 16384) tokens['session_' + key] = v;
            }
          }
        }
      }
    } catch (_) {}
    return tokens;
  }

  function notifyInterceptor(data) {
    try {
      const freshAuth = extractClientAuthTokensThrottled();
      if (freshAuth && Object.keys(freshAuth).length > 0) {
        data.clientAuth = freshAuth;
      }
      if (!data.operationName) {
        const op = detectOperationName(data.requestBody);
        if (op) data.operationName = op;
      }
      if (data.requestBody !== undefined && data.requestBody !== null) {
        data.requestBody = truncateValue(data.requestBody);
      }
      if (data.responseBody !== undefined && data.responseBody !== null) {
        data.responseBody = truncateValue(data.responseBody);
      }

      window.dispatchEvent(new CustomEvent('__FORM_API_INTERCEPTED__', {
        detail: JSON.stringify(data)
      }));
    } catch (err) {
      console.warn('[FormAPIInterceptor] Event dispatch error:', err);
    }
  }

  function parseBody(body) {
    if (!body) return null;
    if (typeof body === 'string') {
      if (body.length > MAX_CAPTURE_CHARS) {
        return body.slice(0, MAX_CAPTURE_CHARS) + '... [Truncated]';
      }
      try {
        return JSON.parse(body);
      } catch (_) {
        // Also parse URL-encoded form body string cleanly if applicable
        if (body.includes('=') && !body.includes('<') && body.length < 16384 && !body.includes('\n')) {
          try {
            const usp = new URLSearchParams(body);
            const entries = Array.from(usp.entries());
            if (entries.length > 0 && entries.some(([k]) => k.length > 0)) {
              const obj = {};
              entries.forEach(([k, v]) => { obj[k] = v; });
              return { _urlSearchParams: obj, raw: body };
            }
          } catch (_) {}
        }
        return body;
      }
    }
    if (body instanceof FormData) {
      const obj = {};
      body.forEach((value, key) => {
        if (value instanceof File) {
          obj[key] = `[File: ${value.name} (${value.size} bytes, ${value.type})]`;
        } else {
          obj[key] = String(value).slice(0, 8192);
        }
      });
      return { _formData: obj };
    }
    if (body instanceof URLSearchParams) {
      const obj = {};
      body.forEach((val, key) => { obj[key] = val; });
      return { _urlSearchParams: obj, raw: body.toString().slice(0, 16384) };
    }
    if (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body) || (typeof Blob !== 'undefined' && body instanceof Blob))) {
      return `[Binary Payload: ${body.byteLength || body.size || 0} bytes]`;
    }
    try {
      return JSON.parse(JSON.stringify(body));
    } catch (_) {
      return String(body).slice(0, 8192);
    }
  }

  function extractHeaders(headersInput) {
    const result = {};
    if (!headersInput) return result;
    try {
      if (headersInput instanceof Headers) {
        headersInput.forEach((value, key) => { result[key] = value; });
      } else if (Array.isArray(headersInput)) {
        headersInput.forEach(([key, val]) => { result[key] = val; });
      } else if (typeof headersInput === 'object') {
        Object.assign(result, headersInput);
      }
    } catch (_) {}
    return result;
  }

  // ==========================================
  // 1. Hook window.fetch (supports string/URL AND Request objects)
  // ==========================================
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const startTime = Date.now();
    let url = '';
    let method = 'GET';
    let requestHeaders = {};
    let requestBody = null;
    let reqClonePromise = null;

    try {
      if (typeof args[0] === 'string' || (typeof URL !== 'undefined' && args[0] instanceof URL)) {
        url = String(args[0]);
      } else if (args[0] && typeof args[0] === 'object' && args[0].url) {
        url = args[0].url;
        method = (args[0].method || 'GET').toUpperCase();
        if (args[0].headers) requestHeaders = extractHeaders(args[0].headers);
        // Must clone Request BEFORE originalFetch consumes its body stream
        if (!args[1]?.body && !['GET', 'HEAD'].includes(method) && typeof args[0].clone === 'function') {
          try {
            const reqClone = args[0].clone();
            reqClonePromise = reqClone.text().then(t => (t ? parseBody(t) : null)).catch(() => null);
          } catch (_) {}
        }
      }

      if (args[1]) {
        if (args[1].method) method = String(args[1].method).toUpperCase();
        if (args[1].headers) requestHeaders = Object.assign(requestHeaders, extractHeaders(args[1].headers));
        if (args[1].body) requestBody = parseBody(args[1].body);
      }
    } catch (_) {}

    const resolvedUrl = safeResolveUrl(url);
    const ignore = shouldIgnoreUrl(resolvedUrl);

    try {
      const response = await originalFetch.apply(this, args);

      if (!ignore) {
        try {
          if (requestBody === null && reqClonePromise) {
            requestBody = await reqClonePromise;
          }

          const responseHeaders = {};
          response.headers.forEach((v, k) => { responseHeaders[k] = v; });
          const contentType = response.headers.get('content-type') || '';
          const parts = safeUrlParts(resolvedUrl);

          if (contentType.toLowerCase().includes('text/event-stream')) {
            notifyInterceptor({
              type: 'FETCH_SSE',
              url: resolvedUrl,
              pathname: parts.pathname,
              queryParams: parts.queryParams,
              method: method,
              requestHeaders: requestHeaders,
              requestBody: requestBody,
              status: response.status,
              statusText: response.statusText,
              responseHeaders: responseHeaders,
              responseBody: '[Streaming SSE Response (text/event-stream)]',
              durationMs: Date.now() - startTime,
              timestamp: Date.now()
            });
          } else if (shouldIgnoreContentType(contentType)) {
            notifyInterceptor({
              type: 'FETCH',
              url: resolvedUrl,
              pathname: parts.pathname,
              queryParams: parts.queryParams,
              method: method,
              requestHeaders: requestHeaders,
              requestBody: requestBody,
              status: response.status,
              statusText: response.statusText,
              responseHeaders: responseHeaders,
              responseBody: `[Binary / Ignored Content-Type: ${contentType}]`,
              durationMs: Date.now() - startTime,
              timestamp: Date.now()
            });
          } else {
            const clone = response.clone();
            clone.text().then(text => {
              let parsedResponse = text;
              if (text.length <= MAX_CAPTURE_CHARS) {
                try { parsedResponse = JSON.parse(text); } catch (_) {}
              } else {
                parsedResponse = truncateValue(text);
              }

              notifyInterceptor({
                type: 'FETCH',
                url: resolvedUrl,
                pathname: parts.pathname,
                queryParams: parts.queryParams,
                method: method,
                requestHeaders: requestHeaders,
                requestBody: requestBody,
                status: response.status,
                statusText: response.statusText,
                responseHeaders: responseHeaders,
                responseBody: parsedResponse,
                durationMs: Date.now() - startTime,
                timestamp: Date.now()
              });
            }).catch(() => {});
          }
        } catch (_) {}
      }

      return response;
    } catch (err) {
      if (!ignore) {
        if (requestBody === null && reqClonePromise) {
          try { requestBody = await reqClonePromise; } catch (_) {}
        }
        const parts = safeUrlParts(resolvedUrl);
        notifyInterceptor({
          type: 'FETCH',
          url: resolvedUrl,
          pathname: parts.pathname,
          queryParams: parts.queryParams,
          method: method,
          requestHeaders: requestHeaders,
          requestBody: requestBody,
          error: err.message,
          durationMs: Date.now() - startTime,
          timestamp: Date.now()
        });
      }
      throw err;
    }
  };

  // ==========================================
  // 2. Hook XMLHttpRequest
  // ==========================================
  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const originalXhrSend = XMLHttpRequest.prototype.send;
  const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    const resolved = safeResolveUrl(url);
    this._interceptorData = {
      type: 'XHR',
      method: (method || 'GET').toUpperCase(),
      url: resolved,
      ignore: shouldIgnoreUrl(resolved),
      requestHeaders: {},
      requestBody: null,
      startTime: Date.now()
    };
    return originalXhrOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
    if (this._interceptorData && this._interceptorData.requestHeaders) {
      this._interceptorData.requestHeaders[header] = value;
    }
    return originalXhrSetRequestHeader.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function(body) {
    if (this._interceptorData && !this._interceptorData.ignore) {
      this._interceptorData.requestBody = parseBody(body);
      const data = this._interceptorData;

      this.addEventListener('load', function() {
        try {
          const parts = safeUrlParts(data.url);
          let responseBody = null;

          if (!this.responseType || this.responseType === 'text') {
            const rawText = this.responseText || '';
            if (rawText.length <= MAX_CAPTURE_CHARS) {
              try { responseBody = JSON.parse(rawText); } catch (_) { responseBody = rawText; }
            } else {
              responseBody = truncateValue(rawText);
            }
          } else if (this.responseType === 'json') {
            responseBody = this.response;
          } else {
            responseBody = `[Binary XHR Response (${this.responseType})]`;
          }

          let responseHeaders = {};
          try {
            const rawHdrs = this.getAllResponseHeaders();
            if (rawHdrs) {
              rawHdrs.trim().split(/[\r\n]+/).forEach(line => {
                const idx = line.indexOf(':');
                if (idx > 0) {
                  responseHeaders[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
                }
              });
            }
          } catch (_) {}

          notifyInterceptor({
            type: 'XHR',
            url: data.url,
            pathname: parts.pathname,
            queryParams: parts.queryParams,
            method: data.method,
            requestHeaders: data.requestHeaders,
            requestBody: data.requestBody,
            status: this.status,
            statusText: this.statusText,
            responseHeaders: responseHeaders,
            responseBody: responseBody,
            durationMs: Date.now() - data.startTime,
            timestamp: Date.now()
          });
        } catch (_) {}
      });

      this.addEventListener('error', function() {
        try {
          const parts = safeUrlParts(data.url);
          notifyInterceptor({
            type: 'XHR',
            url: data.url,
            pathname: parts.pathname,
            queryParams: parts.queryParams,
            method: data.method,
            requestHeaders: data.requestHeaders,
            requestBody: data.requestBody,
            error: 'Network Error',
            durationMs: Date.now() - data.startTime,
            timestamp: Date.now()
          });
        } catch (_) {}
      });
    }

    return originalXhrSend.apply(this, arguments);
  };

  // ==========================================
  // 3. Hook navigator.sendBeacon
  // ==========================================
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const originalSendBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(url, data) {
      const resolvedUrl = safeResolveUrl(url);
      if (!shouldIgnoreUrl(resolvedUrl)) {
        try {
          const parts = safeUrlParts(resolvedUrl);
          notifyInterceptor({
            type: 'BEACON',
            url: resolvedUrl,
            pathname: parts.pathname,
            queryParams: parts.queryParams,
            method: 'POST',
            requestHeaders: {},
            requestBody: parseBody(data),
            status: 204,
            statusText: 'Beacon Dispatched',
            responseBody: null,
            durationMs: 0,
            timestamp: Date.now()
          });
        } catch (_) {}
      }
      return originalSendBeacon(url, data);
    };
  }

})();
