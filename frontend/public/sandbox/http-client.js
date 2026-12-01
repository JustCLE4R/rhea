// Utilix HTTP client sandbox (static file, runs inside <iframe sandbox="allow-scripts">).
//
// Protocol (postMessage):
//   parent -> { type: 'request', id, method, url, headers: [[name, value]], body, timeoutMs }
//           | { type: 'abort', id }
//   frame  -> { type: 'ready' }
//           | { type: 'response', id, status, statusText, url, redirected, responseType,
//               headers: [[name, value]], body, bodyBytes, truncated, durationMs }
//           | { type: 'error', id, kind: 'network' | 'timeout' | 'aborted' | 'invalid', message }
//
// Requests run from an opaque origin with credentials omitted, no referrer and no cache, so they
// never carry Utilix cookies. Browsers still enforce CORS: only endpoints that allow cross-origin
// requests (e.g. `Access-Control-Allow-Origin: *`) return readable responses.
'use strict';

(function () {
  var MAX_BODY_BYTES = 5 * 1024 * 1024;
  var parentWindow = window.parent;
  var inflight = {};

  function post(message) {
    parentWindow.postMessage(message, '*');
  }

  function send(data) {
    var id = data.id;
    var url;
    try {
      url = new URL(String(data.url));
    } catch {
      post({ type: 'error', id: id, kind: 'invalid', message: 'The URL is not valid.' });
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      post({ type: 'error', id: id, kind: 'invalid', message: 'Only http:// and https:// URLs are supported.' });
      return;
    }
    var controller = new AbortController();
    var timedOut = false;
    var timeout = Math.min(Math.max(Number(data.timeoutMs) || 30000, 1000), 120000);
    var timer = setTimeout(function () {
      timedOut = true;
      controller.abort();
    }, timeout);
    inflight[id] = controller;
    var started = performance.now();
    var method = String(data.method || 'GET').toUpperCase();
    var init = {
      method: method,
      headers: Array.isArray(data.headers) ? data.headers : [],
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'follow',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
    };
    if (data.body !== null && data.body !== undefined && method !== 'GET' && method !== 'HEAD') init.body = String(data.body);

    fetch(url.href, init)
      .then(function (response) {
        var headers = [];
        response.headers.forEach(function (value, name) { headers.push([name, value]); });
        var reader = response.body ? response.body.getReader() : null;
        var chunks = [];
        var total = 0;
        var truncated = false;
        function finish() {
          clearTimeout(timer);
          delete inflight[id];
          var bytes = new Uint8Array(Math.min(total, MAX_BODY_BYTES));
          var offset = 0;
          for (var i = 0; i < chunks.length; i += 1) {
            var chunk = chunks[i];
            var room = bytes.length - offset;
            if (room <= 0) break;
            var part = chunk.length > room ? chunk.subarray(0, room) : chunk;
            bytes.set(part, offset);
            offset += part.length;
          }
          var body = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
          post({
            type: 'response',
            id: id,
            status: response.status,
            statusText: response.statusText,
            url: response.url,
            redirected: response.redirected,
            responseType: response.type,
            headers: headers,
            body: body,
            bodyBytes: total,
            truncated: truncated,
            durationMs: Math.round(performance.now() - started),
          });
        }
        if (!reader) return finish();
        function pump() {
          return reader.read().then(function (result) {
            if (result.done) return finish();
            total += result.value.length;
            if (total <= MAX_BODY_BYTES) chunks.push(result.value);
            else if (!truncated) {
              truncated = true;
              var keep = result.value.length - (total - MAX_BODY_BYTES);
              if (keep > 0) chunks.push(result.value.subarray(0, keep));
            }
            return pump();
          });
        }
        return pump();
      })
      .catch(function (error) {
        clearTimeout(timer);
        delete inflight[id];
        if (timedOut) post({ type: 'error', id: id, kind: 'timeout', message: 'The request timed out after ' + Math.round(timeout / 1000) + ' s.' });
        else if (error && error.name === 'AbortError') post({ type: 'error', id: id, kind: 'aborted', message: 'The request was cancelled.' });
        else post({ type: 'error', id: id, kind: 'network', message: error && error.message ? error.message : 'Network error' });
      });
  }

  window.addEventListener('message', function (event) {
    if (event.source !== parentWindow) return;
    var data = event.data || {};
    if (data.type === 'request') send(data);
    else if (data.type === 'abort' && inflight[data.id]) inflight[data.id].abort();
  });

  post({ type: 'ready' });
})();
