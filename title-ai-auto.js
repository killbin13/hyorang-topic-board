/* TitleAIAuto: local metadata for a separately-created 10-minute title queue checker. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TitleAIAuto = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var KEY = 'hyorang-title-ai-automation-v1';
  var INTERVAL_MINUTES = 10;
  var FRESH_MS = 15 * 60 * 1000;
  var STATES = { checking: true, idle: true, processing: true, paused: true, error: true };
  var BAD = { '__proto__': true, prototype: true, constructor: true };

  function hasOwn(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isPlain(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    var proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }
  function safeTree(value, seen) {
    if (value === null || typeof value !== 'object') return true;
    if (seen.indexOf(value) >= 0) return false;
    seen.push(value);
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length; i++) {
      if (BAD[keys[i]] || !safeTree(value[keys[i]], seen)) { seen.pop(); return false; }
    }
    seen.pop();
    return true;
  }
  function text(value, max) {
    if (typeof value !== 'string') return null;
    value = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return value && value.length <= max ? value : null;
  }
  function routineId(value) {
    value = text(value, 160);
    return value && /^[A-Za-z0-9._:-]+$/.test(value) ? value : null;
  }
  function dateMs(value) {
    if (typeof value !== 'string' || value.length > 40) return null;
    var ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  function iso(now) {
    var value = now();
    var date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error('now must return a valid date.');
    return date.toISOString();
  }
  function defaults() {
    return { enabled: false, intervalMinutes: INTERVAL_MINUTES, routineId: null, lastCheckedAt: null, lastState: null, lastProcessedCount: null, message: null };
  }
  function project(value) {
    if (!isPlain(value) || !safeTree(value, [])) return null;
    var allowed = { enabled: true, intervalMinutes: true, routineId: true, lastCheckedAt: true, lastState: true, lastProcessedCount: true, message: true };
    var keys = Object.keys(value), i;
    for (i = 0; i < keys.length; i++) if (!allowed[keys[i]]) return null;
    if (typeof value.enabled !== 'boolean' || value.intervalMinutes !== INTERVAL_MINUTES) return null;
    if (value.routineId !== null && !routineId(value.routineId)) return null;
    if (value.lastCheckedAt !== null && dateMs(value.lastCheckedAt) === null) return null;
    if (value.lastState !== null && !STATES[value.lastState]) return null;
    if (value.lastProcessedCount !== null && (!Number.isInteger(value.lastProcessedCount) || value.lastProcessedCount < 0 || value.lastProcessedCount > 1000000)) return null;
    if (value.message !== null && !text(value.message, 500)) return null;
    if (value.lastCheckedAt === null && (value.lastState !== null || value.lastProcessedCount !== null || value.message !== null)) return null;
    return {
      enabled: value.enabled,
      intervalMinutes: INTERVAL_MINUTES,
      routineId: value.routineId,
      lastCheckedAt: value.lastCheckedAt,
      lastState: value.lastState,
      lastProcessedCount: value.lastProcessedCount,
      message: value.message
    };
  }
  function freezeStatus(state, now) {
    var out = {
      enabled: state.enabled,
      intervalMinutes: INTERVAL_MINUTES,
      routineId: state.routineId,
      lastCheckedAt: state.lastCheckedAt,
      lastState: state.lastState,
      lastProcessedCount: state.lastProcessedCount,
      message: state.message,
      fresh: false
    };
    var checked = dateMs(out.lastCheckedAt);
    var current = dateMs(iso(now));
    out.fresh = checked !== null && current !== null && current >= checked && current - checked <= FRESH_MS;
    return Object.freeze(out);
  }

  function create(config) {
    if (!config || !config.storage || typeof config.storage.getItem !== 'function' || typeof config.storage.setItem !== 'function') throw new Error('TitleAIAuto.create requires storage.');
    var storage = config.storage;
    var now = typeof config.now === 'function' ? config.now : function () { return new Date(); };
    function read() {
      var raw;
      try { raw = storage.getItem(KEY); } catch (_) { return { state: defaults(), writable: false }; }
      if (raw === null || raw === undefined || raw === '') return { state: defaults(), writable: true };
      if (typeof raw !== 'string' || raw.length > 4000) return { state: defaults(), writable: false };
      try {
        var state = project(JSON.parse(raw));
        return state ? { state: state, writable: true } : { state: defaults(), writable: false };
      } catch (_) { return { state: defaults(), writable: false }; }
    }
    function write(state) {
      var current = read();
      if (!current.writable) throw new Error('TitleAIAuto storage is corrupt or unsafe and is read-only.');
      storage.setItem(KEY, JSON.stringify(state));
    }
    function status() {
      return freezeStatus(read().state, now);
    }
    function configure(input) {
      if (!isPlain(input) || !safeTree(input, [])) throw new Error('Invalid automation configuration.');
      if (typeof input.enabled !== 'boolean' || input.intervalMinutes !== INTERVAL_MINUTES) throw new Error('Title automation supports only a 10-minute interval.');
      var id = input.routineId === null || input.routineId === undefined ? null : routineId(input.routineId);
      if (input.enabled && !id) throw new Error('An existing routineId is required before enabling title automation.');
      if (!input.enabled && input.routineId !== null && input.routineId !== undefined && !id) throw new Error('Invalid routineId.');
      var current = read();
      if (!current.writable) throw new Error('TitleAIAuto storage is corrupt or unsafe and is read-only.');
      var next = current.state;
      next.enabled = input.enabled;
      next.intervalMinutes = INTERVAL_MINUTES;
      next.routineId = id;
      write(next);
      return freezeStatus(next, now);
    }
    function heartbeat(input) {
      if (!isPlain(input) || !safeTree(input, []) || !STATES[input.state]) throw new Error('Invalid heartbeat state.');
      var count = hasOwn(input, 'processedCount') ? input.processedCount : null;
      var message = hasOwn(input, 'message') ? input.message : null;
      if (count !== null && (!Number.isInteger(count) || count < 0 || count > 1000000)) throw new Error('processedCount must be a non-negative integer.');
      if (message !== null && !text(message, 500)) throw new Error('message must be useful text up to 500 characters.');
      var current = read();
      if (!current.writable) throw new Error('TitleAIAuto storage is corrupt or unsafe and is read-only.');
      var next = current.state;
      next.lastCheckedAt = iso(now);
      next.lastState = input.state;
      next.lastProcessedCount = count;
      next.message = message === null ? null : text(message, 500);
      write(next);
      return freezeStatus(next, now);
    }
    return Object.freeze({ status: status, configure: configure, heartbeat: heartbeat });
  }
  return Object.freeze({ create: create, KEY: KEY });
}));
