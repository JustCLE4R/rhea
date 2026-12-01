// Utilix JavaScript sandbox runner (static file, runs inside <iframe sandbox="allow-scripts">).
//
// Protocol (postMessage, parent <-> this frame):
//   parent -> { type: 'run', id, code, timeoutMs } | { type: 'stop', id }
//   frame  -> { type: 'ready' }
//           | { type: 'console', id, level, args: SerializedValue[] }
//           | { type: 'error', id, message, line, column }
//           | { type: 'done', id, durationMs }       (top-level code, incl. awaits, finished)
//           | { type: 'timeout', id } | { type: 'stopped', id } | { type: 'limit', id }
//
// User code runs in a dedicated Worker created from a blob, so an infinite loop never blocks the
// page and the worker can always be terminated. The worker inherits this page's CSP (no network,
// no eval). User code is wrapped in an async IIFE so top-level `await` works.
'use strict';

(function () {
  var parentWindow = window.parent;
  var current = null; // { id, worker, timer, url, started, count }

  // Runs inside the worker. Kept as a function so it can be stringified into the worker source.
  function prelude() {
    var MAX_DEPTH = 4;
    var MAX_ENTRIES = 100;
    var MAX_STRING = 10000;
    var sent = 0;
    var LIMIT = 1000;

    function serialize(value, depth, seen) {
      var type = typeof value;
      if (value === null) return { t: 'null' };
      if (type === 'undefined') return { t: 'undefined' };
      if (type === 'string') return { t: 'string', v: value.length > MAX_STRING ? value.slice(0, MAX_STRING) + '…' : value };
      if (type === 'number') return { t: 'number', v: Object.is(value, -0) ? '-0' : String(value) };
      if (type === 'bigint') return { t: 'bigint', v: value.toString() };
      if (type === 'boolean') return { t: 'boolean', v: value };
      if (type === 'symbol') return { t: 'symbol', v: value.toString() };
      if (type === 'function') return { t: 'function', v: value.name || '(anonymous)' };
      if (seen.indexOf(value) !== -1) return { t: 'circular' };
      if (depth >= MAX_DEPTH) return { t: 'truncated', v: Array.isArray(value) ? 'Array(' + value.length + ')' : (value.constructor && value.constructor.name) || 'Object' };
      var nextSeen = seen.concat([value]);
      if (value instanceof Error) return { t: 'error', v: value.name + ': ' + value.message, stack: String(value.stack || '').slice(0, 4000) };
      if (value instanceof Date) return { t: 'date', v: isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString() };
      if (value instanceof RegExp) return { t: 'regexp', v: String(value) };
      if (Array.isArray(value)) {
        return {
          t: 'array',
          items: value.slice(0, MAX_ENTRIES).map(function (item) { return serialize(item, depth + 1, nextSeen); }),
          more: Math.max(0, value.length - MAX_ENTRIES),
        };
      }
      if (value instanceof Map) {
        var mapEntries = [];
        value.forEach(function (v, k) {
          if (mapEntries.length < MAX_ENTRIES) mapEntries.push([serialize(k, depth + 1, nextSeen), serialize(v, depth + 1, nextSeen)]);
        });
        return { t: 'map', entries: mapEntries, more: Math.max(0, value.size - MAX_ENTRIES) };
      }
      if (value instanceof Set) {
        var setItems = [];
        value.forEach(function (v) {
          if (setItems.length < MAX_ENTRIES) setItems.push(serialize(v, depth + 1, nextSeen));
        });
        return { t: 'set', items: setItems, more: Math.max(0, value.size - MAX_ENTRIES) };
      }
      if (typeof Promise !== 'undefined' && value instanceof Promise) return { t: 'promise' };
      var keys;
      try { keys = Object.keys(value); } catch { keys = []; }
      var name = value.constructor && value.constructor.name && value.constructor.name !== 'Object' ? value.constructor.name : null;
      return {
        t: 'object',
        name: name,
        entries: keys.slice(0, MAX_ENTRIES).map(function (key) {
          var item;
          try { item = serialize(value[key], depth + 1, nextSeen); } catch { item = { t: 'string', v: '[getter threw]' }; }
          return [key, item];
        }),
        more: Math.max(0, keys.length - MAX_ENTRIES),
      };
    }

    function send(level, args) {
      sent += 1;
      if (sent > LIMIT) {
        if (sent === LIMIT + 1) self.postMessage({ type: 'limit' });
        return;
      }
      self.postMessage({ type: 'console', level: level, args: Array.prototype.map.call(args, function (a) { return serialize(a, 0, []); }) });
    }

    var levels = { log: 'log', info: 'info', debug: 'debug', warn: 'warn', error: 'error', trace: 'log', dir: 'log', table: 'log' };
    Object.keys(levels).forEach(function (method) {
      console[method] = function () { send(levels[method], arguments); };
    });
    console.assert = function (condition) {
      if (!condition) send('error', ['Assertion failed'].concat(Array.prototype.slice.call(arguments, 1)));
    };
    var counts = {};
    console.count = function (label) {
      var key = label === undefined ? 'default' : String(label);
      counts[key] = (counts[key] || 0) + 1;
      send('log', [key + ': ' + counts[key]]);
    };
    var timers = {};
    console.time = function (label) { timers[label === undefined ? 'default' : String(label)] = performance.now(); };
    console.timeEnd = function (label) {
      var key = label === undefined ? 'default' : String(label);
      if (timers[key] !== undefined) send('log', [key + ': ' + (performance.now() - timers[key]).toFixed(2) + ' ms']);
      delete timers[key];
    };
    console.clear = function () { self.postMessage({ type: 'clear' }); };

    self.addEventListener('unhandledrejection', function (event) {
      var reason = event.reason;
      self.postMessage({ type: 'error', message: 'Uncaught (in promise) ' + (reason instanceof Error ? reason.name + ': ' + reason.message : String(reason)), line: null, column: null });
    });
    self.__utilixDone = function () { self.postMessage({ type: 'done' }); };
    self.__utilixFail = function (error) {
      var message = error instanceof Error ? error.name + ': ' + error.message : 'Uncaught ' + String(error);
      var match = error && error.stack ? /<anonymous>:(\d+):(\d+)|blob:[^\s)]*:(\d+):(\d+)/.exec(error.stack) : null;
      var line = match ? Number(match[1] || match[3]) : null;
      var column = match ? Number(match[2] || match[4]) : null;
      self.postMessage({ type: 'error', message: message, line: line, column: column });
      self.postMessage({ type: 'done' });
    };
  }

  var PRELUDE_SOURCE = '(' + prelude.toString() + ')();\n(async () => {\n';
  // Number of lines before the first user line (used to map error line numbers back).
  var LINE_OFFSET = PRELUDE_SOURCE.split('\n').length - 1;

  function post(message) {
    parentWindow.postMessage(message, '*');
  }

  function cleanup() {
    if (!current) return;
    clearTimeout(current.timer);
    current.worker.terminate();
    URL.revokeObjectURL(current.url);
    current = null;
  }

  function run(id, code, timeoutMs) {
    cleanup();
    var source = PRELUDE_SOURCE + String(code) + '\n})().then(() => self.__utilixDone(), (e) => self.__utilixFail(e));\n';
    var url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    var worker;
    try {
      worker = new Worker(url);
    } catch (error) {
      URL.revokeObjectURL(url);
      post({ type: 'error', id: id, message: 'The browser blocked the sandbox worker: ' + (error && error.message ? error.message : String(error)), line: null, column: null });
      post({ type: 'done', id: id, durationMs: 0 });
      return;
    }
    var started = performance.now();
    var state = { id: id, worker: worker, url: url, started: started, timer: 0, finished: false };
    current = state;
    var limit = Math.min(Math.max(Number(timeoutMs) || 5000, 500), 60000);
    state.timer = setTimeout(function () {
      if (current !== state) return;
      cleanup();
      if (!state.finished) post({ type: 'timeout', id: id });
    }, limit);

    worker.onmessage = function (event) {
      if (current !== state) return;
      var data = event.data || {};
      if (data.type === 'done') {
        state.finished = true;
        post({ type: 'done', id: id, durationMs: Math.round(performance.now() - started) });
        return;
      }
      if (data.type === 'error') {
        var line = typeof data.line === 'number' ? data.line - LINE_OFFSET : null;
        post({ type: 'error', id: id, message: data.message, line: line !== null && line > 0 ? line : null, column: data.column });
        return;
      }
      data.id = id;
      post(data);
    };
    // Syntax errors and uncaught synchronous exceptions outside the async wrapper.
    worker.onerror = function (event) {
      event.preventDefault();
      if (current !== state) return;
      var line = typeof event.lineno === 'number' && event.lineno > 0 ? event.lineno - LINE_OFFSET : null;
      post({ type: 'error', id: id, message: event.message || 'Script error', line: line !== null && line > 0 ? line : null, column: event.colno || null });
      state.finished = true;
      post({ type: 'done', id: id, durationMs: Math.round(performance.now() - started) });
    };
  }

  window.addEventListener('message', function (event) {
    if (event.source !== parentWindow) return;
    var data = event.data || {};
    if (data.type === 'run' && typeof data.code === 'string' && data.code.length <= 1000000) {
      run(data.id, data.code, data.timeoutMs);
    } else if (data.type === 'stop') {
      if (current && current.id === data.id) {
        cleanup();
        post({ type: 'stopped', id: data.id });
      }
    }
  });

  post({ type: 'ready' });
})();
