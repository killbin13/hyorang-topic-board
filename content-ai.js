/* ContentAI: local queue and caption-evidence validator. No network or model calls. */
(function (root, factory) {
  var common = typeof module === 'object' && module.exports;
  var api = factory(common ? require('./ai-engine.js') : root.AIEngine, common ? require('./analysis-format.js') : root.AnalysisFormat);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ContentAI = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (Engine, Format) {
  'use strict';
  var KEY = 'hyorang-content-ai-v1', VERSION = 1, LEASE_MS = 20 * 60 * 1000, TAIL_TOLERANCE_SECONDS = 2;
  var BAD_KEYS = Object.create(null); BAD_KEYS.__proto__ = true; BAD_KEYS.prototype = true; BAD_KEYS.constructor = true;
  function badKeys(value, seen) {
    if (!value || typeof value !== 'object') return false;
    seen = seen || [];
    if (seen.indexOf(value) >= 0) return true;
    seen.push(value);
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length; i++) { if (BAD_KEYS[keys[i]] || badKeys(value[keys[i]], seen)) return true; }
    seen.pop(); return false;
  }
  function plain(value) { return value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null); }
  function str(value, max) { return typeof value === 'string' && value.length > 0 && value.length <= max; }
  function finite(value) { return typeof value === 'number' && Number.isFinite(value); }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function safeId(value) { return typeof value === 'string' && /^[A-Za-z0-9_-]{11}$/.test(value); }
  function cleanTitle(value) { return typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').slice(0, 300) : ''; }
  function iso(now) { return new Date(now()).toISOString(); }
  function parseTime(hours, minutes, seconds) {
    var h = hours === undefined || hours === '' ? 0 : Number(hours), m = Number(minutes), s = Number(seconds);
    if (!Number.isInteger(h) || !Number.isInteger(m) || !Number.isInteger(s) || h < 0 || m < 0 || m > 59 || s < 0 || s > 59) return null;
    return h * 3600 + m * 60 + s;
  }
  function parseTranscript(raw) {
    if (typeof raw !== 'string' || raw.length > 500000) return [];
    var lines = raw.replace(/\r/g, '').split('\n'), out = [];
    var rx = /^\s*\[(?:(\d+):)?(\d{1,2}):(\d{2})\s*-\s*(?:(\d+):)?(\d{1,2}):(\d{2})\]\s*(.*)$/;
    for (var i = 0; i < lines.length; i++) {
      var m = rx.exec(lines[i]); if (!m) continue;
      var start = parseTime(m[1], m[2], m[3]), end = parseTime(m[4], m[5], m[6]), text = m[7];
      if (start !== null && end !== null && end > start && text.length > 0 && text.length <= 2000) out.push({ start: start, end: end, text: text });
    }
    return out;
  }
  function evidenceOK(evidence, captions, duration) {
    if (!Array.isArray(evidence)) return null;
    var out = [], chars = 0;
    for (var i = 0; i < evidence.length; i++) {
      var e = evidence[i];
      if (!plain(e) || badKeys(e) || !finite(e.start) || !finite(e.end) || e.start < 0 || e.end <= e.start || e.end > duration || !str(e.quote, 160)) return null;
      var parts = [];
      for (var j = 0; j < captions.length; j++) if (captions[j].start >= e.start && captions[j].end <= e.end) parts.push(captions[j].text);
      var source = parts.join('\n'), spaceSource = parts.join(' ');
      if (!parts.length || (source.indexOf(e.quote) < 0 && spaceSource.indexOf(e.quote) < 0)) return null;
      chars += e.quote.length; if (chars > 700) return null;
      out.push({ start: e.start, end: e.end, quote: e.quote });
    }
    return out;
  }
  function projectEvidenceList(list, captions, duration, required) {
    if (list === undefined && !required) return [];
    return evidenceOK(list, captions, duration);
  }
  function validateAnalysis(input, transcript, expectedVideoId) {
    try {
      if (!plain(input) || badKeys(input) || JSON.stringify(input).length > 100000) return { valid: false, error: 'invalid-analysis' };
      var caps = Array.isArray(transcript) ? transcript : parseTranscript(transcript);
      if (!caps.length) return { valid: false, error: 'empty-captions' };
      var engine = Engine.identity(input);
      if (input.schemaVersion !== 1 || input.videoId !== expectedVideoId || !safeId(input.videoId) || !engine || !str(input.model, 120) || !str(input.summary, 12000) || !plain(input.basis) || badKeys(input.basis)) return { valid: false, error: 'invalid-analysis' };
      var b = input.basis;
      if ((b.kind !== 'youtube-auto-captions' && b.kind !== 'youtube-manual-captions') || !str(b.language, 32) || !finite(b.durationSeconds) || b.durationSeconds <= 0 || b.durationSeconds > 172800 || b.segmentCount !== caps.length || b.visualReviewed !== false || !str(b.fetchedAt, 80) || isNaN(Date.parse(b.fetchedAt))) return { valid: false, error: 'invalid-basis' };
      // ASR can display terminal cues slightly beyond the rounded media duration.
      // Never change the source, duration, or citation bounds; only tolerate a tiny tail.
      var maxEnd = 0, previousStart = -1;
      for (var bi = 0; bi < caps.length; bi++) {
        var cue = caps[bi];
        if (!plain(cue) || badKeys(cue) || !finite(cue.start) || !finite(cue.end) || cue.start < 0 || cue.start < previousStart || cue.start > b.durationSeconds || cue.end <= cue.start || !str(cue.text, 2000)) return { valid: false, error: 'invalid-duration' };
        if (cue.end > b.durationSeconds && (cue.end - b.durationSeconds > TAIL_TOLERANCE_SECONDS || cue.start < Math.max(0, b.durationSeconds - 10))) return { valid: false, error: 'invalid-duration' };
        previousStart = cue.start; maxEnd = Math.max(maxEnd, cue.end);
      }
      var tailOverhang = Math.max(0, maxEnd - b.durationSeconds);
      if (!Array.isArray(input.observations) || !Array.isArray(input.structure) || !Array.isArray(input.motiveHypotheses) || !Array.isArray(input.limitations)) return { valid: false, error: 'invalid-analysis' };
      function points(items) {
        var result = [];
        for (var i = 0; i < items.length; i++) { var x = items[i]; if (!plain(x) || badKeys(x) || !str(x.label, 240) || !str(x.detail, 6000)) return null; var ev = evidenceOK(x.evidence, caps, b.durationSeconds); if (ev === null) return null; result.push({ label: x.label, detail: x.detail, evidence: ev }); }
        return result;
      }
      var observations = points(input.observations), structure = points(input.structure); if (observations === null || structure === null) return { valid: false, error: 'invalid-evidence' };
      var motives = [];
      for (var k = 0; k < input.motiveHypotheses.length; k++) { var mh = input.motiveHypotheses[k]; if (!plain(mh) || badKeys(mh) || !str(mh.hypothesis, 4000) || !str(mh.testQuestion, 4000)) return { valid: false, error: 'invalid-motives' }; var me = evidenceOK(mh.evidence, caps, b.durationSeconds); if (me === null) return { valid: false, error: 'invalid-evidence' }; motives.push({ hypothesis: mh.hypothesis, testQuestion: mh.testQuestion, evidence: me }); }
      var patterns = [];
      if (input.contentPatterns !== undefined) { if (!Array.isArray(input.contentPatterns) || input.contentPatterns.length > 5) return { valid: false, error: 'invalid-patterns' }; var patternIds = Object.create(null); for (var cp = 0; cp < input.contentPatterns.length; cp++) { var p = input.contentPatterns[cp]; if (!plain(p) || badKeys(p) || typeof p.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(p.id) || patternIds[p.id] || !str(p.label, 240) || !str(p.detail, 6000)) return { valid: false, error: 'invalid-patterns' }; var pe = evidenceOK(p.evidence, caps, b.durationSeconds); if (pe === null) return { valid: false, error: 'invalid-evidence' }; patternIds[p.id] = true; patterns.push({ id: p.id, label: p.label, detail: p.detail, evidence: pe }); } }
      var limitations = []; for (var q = 0; q < input.limitations.length; q++) { if (!str(input.limitations[q], 2000)) return { valid: false, error: 'invalid-limitations' }; limitations.push(input.limitations[q]); }
      var anchors = Object.create(null), count = 0, excerptChars = 0;
      function countEvidence(items) { for (var ci = 0; ci < items.length; ci++) for (var cj = 0; cj < items[ci].evidence.length; cj++) excerptChars += items[ci].evidence[cj].quote.length; }
      countEvidence(observations); countEvidence(structure); countEvidence(motives); countEvidence(patterns);
      if (excerptChars > 700) return { valid: false, error: 'evidence-too-large' };
      for (var z = 0; z < observations.length; z++) for (var y = 0; y < observations[z].evidence.length; y++) { var a = observations[z].evidence[y], key = a.start + '|' + a.end + '|' + a.quote; if (!anchors[key]) { anchors[key] = true; count++; } }
      if (count < 3) return { valid: false, error: 'insufficient-evidence' };
      var first = caps[0].start, last = Math.min(maxEnd, b.durationSeconds);
      var result = { schemaVersion: 1, videoId: input.videoId, completedAt: typeof input.completedAt === 'string' && !isNaN(Date.parse(input.completedAt)) ? input.completedAt : new Date().toISOString(), provider: engine.provider, model: engine.model, summary: input.summary, observations: observations, structure: structure, motiveHypotheses: motives, limitations: limitations, basis: { kind: b.kind, language: b.language, durationSeconds: b.durationSeconds, segmentCount: caps.length, visualReviewed: false, fetchedAt: b.fetchedAt }, verification: 'caption-quotes-checked', sourceCoverage: { firstTimestamp: first, lastTimestamp: last } };
      if (engine.execution) result.execution = engine.execution;
      if (tailOverhang) { result.sourceCoverage.rawLastTimestamp = maxEnd; result.sourceCoverage.endOverhangSeconds = tailOverhang; result.limitations.push('원본 마지막 자막 끝 ' + maxEnd + '초가 메타데이터 영상 길이 ' + b.durationSeconds + '초를 ' + tailOverhang + '초 초과합니다. 원본은 변경하지 않았고, 표시 범위는 영상 끝까지이며 초과 자막은 인용 근거로 사용하지 않았습니다.'); }
      if (patterns.length) result.contentPatterns = patterns;
      if (JSON.stringify(result).length > 60000) return { valid: false, error: 'analysis-too-large' };
      return { valid: true, analysis: result };
    } catch (_) { return { valid: false, error: 'invalid-analysis' }; }
  }
  function create(options) {
    options = options || {}; if (!options.storage || typeof options.storage.getItem !== 'function' || typeof options.storage.setItem !== 'function' || typeof options.getVideos !== 'function') throw new Error('storage and getVideos are required');
    var storage = options.storage, now = typeof options.now === 'function' ? options.now : Date.now, getVideos = options.getVideos, listeners = [];
    var isEnabled = typeof options.isEnabled === 'function' ? options.isEnabled : null;
    function enabled() { return !isEnabled || isEnabled(); }
    function requireEnabled() {
      if (enabled()) return;
      var error = new Error('Content AI is disabled.');
      error.code = 'content-disabled'; throw error;
    }
    function fresh() { return { version: VERSION, jobs: [], results: {} }; }
    function load() { try { var raw = storage.getItem(KEY); if (!raw) return { state: fresh(), corrupt: false }; if (raw.length > 1000000) return { state: null, corrupt: true }; var x = JSON.parse(raw); if (!plain(x) || x.version !== VERSION || !Array.isArray(x.jobs) || !plain(x.results) || badKeys(x)) return { state: null, corrupt: true }; return { state: x, corrupt: false }; } catch (_) { return { state: null, corrupt: true }; } }
    var loaded = load(), state = loaded.state || fresh(), corrupt = loaded.corrupt;
    function refresh() { var next = load(); if (next.corrupt) { corrupt = true; return false; } state = next.state; corrupt = false; return true; }
    function writable() { if (!refresh()) throw new Error('content AI storage is corrupt; repair or clear its key before writing'); }
    function save() { if (corrupt) throw new Error('content AI storage is corrupt; repair or clear its key before writing'); storage.setItem(KEY, JSON.stringify(state)); listeners.slice().forEach(function (fn) { try { fn(summary()); } catch (_) {} }); }
    function privateRow(v) { return v.isPrivate === true || v.private === true || v.privacyStatus === 'private' || v.visibility === 'private'; }
    function videos() {
      if (!Format || typeof Format.classify !== 'function') throw new Error('Analysis format policy is unavailable.');
      var list = getVideos(), map = Object.create(null);
      if (!Array.isArray(list)) throw new Error('Video metadata is unavailable.');
      list.forEach(function(v) {
        if (!v || !safeId(v.id)) return;
        var format = Format.classify(v), prev = map[v.id];
        if (privateRow(v)) { map[v.id] = { id:v.id, format:'unknown', private:true }; return; }
        if (!prev || (!prev.private && (format === 'short' || (prev.format === 'unknown' && format === 'long'))))
          map[v.id] = { id:v.id, title:cleanTitle(v.title), format:format };
      });
      return map;
    }
    function verified(id) { return state.results[id] && state.results[id].verification === 'caption-quotes-checked'; }
    function active(e) { return e.status === 'queued' || e.status === 'processing' || e.status === 'paused'; }
    function updateStatus(job) {
      var old = job.status;
      if (job.entries.some(function(e){return e.status === 'processing';})) job.status = 'processing';
      else if (job.entries.some(function(e){return e.status === 'paused';})) job.status = 'paused';
      else if (job.entries.some(function(e){return e.status === 'queued';})) job.status = 'queued';
      else job.status = job.entries.every(function(e){return e.status === 'cancelled';}) ? 'cancelled' : 'done';
      return old !== job.status;
    }
    function recover() {
      var changed = false, t = now();
      state.jobs.forEach(function(job) {
        if (job.status === 'cancelled' || job.status === 'done') return;
        job.entries.forEach(function(e) {
          if (e.status === 'processing' && e.leaseUntil <= t) {
            e.status = 'queued'; delete e.workerId; delete e.leaseUntil; changed = true;
          }
        });
        if (updateStatus(job)) changed = true;
      });
      return changed;
    }
    function excludeEntry(e, format) {
      e.status = 'cancelled'; delete e.workerId; delete e.leaseUntil;
      e.error = { kind:'format-policy', message:'Confirmed long-form videos only (' + format + ').' };
    }
    function entryFormat(map, e) { return map[e.videoId] ? map[e.videoId].format : 'unknown'; }
    function guardPending(map) {
      var changed = false;
      state.jobs.forEach(function(job) {
        if (job.status === 'done' || job.status === 'cancelled') return;
        job.entries.forEach(function(e) {
          if (active(e) && entryFormat(map,e) !== 'long') { excludeEntry(e,entryFormat(map,e)); changed = true; }
        });
        if (updateStatus(job)) changed = true;
      });
      return changed;
    }
    function findEntry(jobId, videoId) { var job = state.jobs.filter(function (j) { return j.id === jobId; })[0]; if (!job) return null; var entry = job.entries.filter(function (e) { return e.videoId === videoId; })[0]; return entry ? { job: job, entry: entry } : null; }
    // Previously 'chatgpt-aside': the queue route is independent of each stored result's model.
    function summary() { refresh(); recover(); var q = 0, p = 0; state.jobs.forEach(function (j) { if (j.status === 'cancelled' || j.status === 'done') return; j.entries.forEach(function (e) { if (e.status === 'queued') q++; if (e.status === 'paused') p++; }); }); return { verifiedCount: Object.keys(state.results).filter(verified).length, queuedCount: q, pausedCount: p, route: 'aside-agent', directProviderApi: false, apiFallbackConfigured: false }; }
    function list() { refresh(); return Object.keys(state.results).filter(verified).map(function (id) { return clone(state.results[id]); }); }
    function jobs() { refresh(); recover(); return clone(state.jobs); }
    function enqueue(ids) { requireEnabled(); writable(); if (!Array.isArray(ids)) throw new Error('ids must be an array'); var unique = Array.from(new Set(ids)); if (unique.length < 1 || unique.length > 3 || unique.length !== ids.length) throw new Error('enqueue requires 1..3 unique IDs'); var map = videos(); unique.forEach(function (id) { if (!safeId(id) || !map[id]) throw new Error('unknown video ID'); if(map[id].format !== 'long') throw new Error('format-policy: confirmed long-form video required (' + map[id].format + ')'); }); var existing = null; state.jobs.forEach(function (j) { if (j.status !== 'done' && j.status !== 'cancelled' && j.entries.some(function (e) { return active(e) && unique.indexOf(e.videoId) >= 0; })) existing = existing || j; });
      var pending = unique.filter(function (id) { return !verified(id) && !state.jobs.some(function (j) { return j.status !== 'done' && j.status !== 'cancelled' && j.entries.some(function (e) { return active(e) && e.videoId === id; }); }); });
      if (existing && pending.length && existing.entries.length + pending.length <= 3) { pending.forEach(function (id) { existing.entries.push({ videoId: id, title: map[id].title, status: 'queued', attempts: 0 }); }); save(); return clone(existing); }
      if (existing && !pending.length) return clone(existing);
      var entries = pending.map(function (id) { return { videoId: id, title: map[id].title, status: 'queued', attempts: 0 }; }); if (!entries.length) return null; var job = { id: 'cai-' + now() + '-' + Math.random().toString(36).slice(2, 10), createdAt: iso(now), status: 'queued', entries: entries }; state.jobs.push(job); save(); return clone(job); }
    function claim(workerId) {
      if (!enabled()) return null;
      writable(); var changed = recover();
      if (!state.jobs.some(function(j){return j.status !== 'done' && j.status !== 'cancelled';})) { if(changed) save(); return null; }
      if (guardPending(videos())) changed = true;
      var busy = state.jobs.some(function(j){return j.status === 'processing';});
      var candidates = busy ? [] : state.jobs.filter(function(j){return j.status === 'queued';})
        .sort(function(a,b){return String(a.createdAt).localeCompare(String(b.createdAt));});
      if (!candidates.length) { if(changed) save(); return null; }
      var job = candidates[0], entry = job.entries.find(function(e){return e.status === 'queued';});
      entry.status = 'processing'; entry.workerId = typeof workerId === 'string' ? workerId.slice(0,120) : '';
      entry.leaseUntil = now() + LEASE_MS; entry.attempts = (entry.attempts || 0) + 1;
      job.status = 'processing'; save(); return { jobId:job.id, videoId:entry.videoId, title:entry.title };
    }
    function complete(jobId, videoId, analysis, transcript) { requireEnabled(); writable(); recover(); var found = findEntry(jobId, videoId); if (!found || found.entry.status !== 'processing') throw new Error('entry is not processing'); var format = entryFormat(videos(), found.entry); if (format !== 'long') { excludeEntry(found.entry, format); updateStatus(found.job); save(); throw new Error('Entry cancelled: format-policy'); } var checked = validateAnalysis(analysis, transcript, videoId); if (!checked.valid) throw new Error(checked.error); state.results[videoId] = checked.analysis; found.entry.status = 'done'; delete found.entry.error; delete found.entry.workerId; delete found.entry.leaseUntil; updateStatus(found.job); save(); return clone(checked.analysis); }
    function fail(jobId, videoId, kind, message) { writable(); recover(); var found = findEntry(jobId, videoId); if (!found || found.entry.status !== 'processing') throw new Error('entry is not processing'); var e = found.entry; e.error = { kind: typeof kind === 'string' ? kind.slice(0, 80) : 'error', message: typeof message === 'string' ? message.slice(0, 1000) : '' }; delete e.workerId; delete e.leaseUntil; if (kind === 'captions-unavailable') { e.status = 'unavailable'; updateStatus(found.job); } else { e.status = 'paused'; found.job.status = 'paused'; } save(); return clone(found.job); }
    function resume(jobId) { requireEnabled(); writable(); recover(); var job = state.jobs.filter(function (j) { return j.id === jobId; })[0]; if (!job || job.status !== 'paused') return null; var paused = job.entries.filter(function (e) { return e.status === 'paused'; }); if (!paused.length) return null; paused.forEach(function (e) { e.status = 'queued'; }); job.status = 'queued'; save(); return clone(job); }
    function cancel(jobId) { writable(); var job = state.jobs.filter(function (j) { return j.id === jobId; })[0]; if (!job) return null; if (job.status === 'done' || job.status === 'cancelled') return clone(job); job.entries.forEach(function (e) { if (e.status === 'queued' || e.status === 'processing' || e.status === 'paused') { e.status = 'cancelled'; delete e.workerId; delete e.leaseUntil; } }); job.status = 'cancelled'; save(); return clone(job); }
    function subscribe(fn) { if (typeof fn !== 'function') throw new Error('listener must be a function'); listeners.push(fn); return function () { var n = listeners.indexOf(fn); if (n >= 0) listeners.splice(n, 1); }; }
    function exportBackup() { refresh(); return clone({ version: VERSION, exportedAt: iso(now), jobs: state.jobs, results: state.results }); }
    function importBackup(data) { writable(); var source; try { if (typeof data === 'string' && data.length > 1000000) throw new Error('too large'); source = typeof data === 'string' ? JSON.parse(data) : data; if (JSON.stringify(source).length > 1000000) throw new Error('too large'); } catch (_) { throw new Error('invalid backup'); } if (!plain(source) || badKeys(source) || source.version !== VERSION || !plain(source.results) || Object.keys(source.results).length > 500) throw new Error('invalid backup'); var added = 0; Object.keys(source.results).forEach(function (id) { var r = source.results[id]; if (!verified(id) && safeId(id) && plain(r) && !badKeys(r) && r.videoId === id && JSON.stringify(r).length <= 60000) { var engine = Engine.identity(r); if (!engine) return; var projected = { schemaVersion: 1, videoId: id, completedAt: str(r.completedAt, 80) ? r.completedAt : '', provider: engine.provider, model: engine.model, summary: str(r.summary, 12000) ? r.summary : '', observations: Array.isArray(r.observations) ? clone(r.observations) : [], structure: Array.isArray(r.structure) ? clone(r.structure) : [], motiveHypotheses: Array.isArray(r.motiveHypotheses) ? clone(r.motiveHypotheses) : [], limitations: Array.isArray(r.limitations) ? clone(r.limitations) : [], basis: plain(r.basis) ? clone(r.basis) : {}, verification: 'imported-unchecked' }; if (engine.execution) projected.execution = engine.execution; if (Array.isArray(r.contentPatterns)) projected.contentPatterns = clone(r.contentPatterns); state.results[id] = projected; added++; } }); save(); return { imported: added }; }
    return { summary: summary, list: list, jobs: jobs, enqueue: enqueue, claim: claim, complete: complete, fail: fail, resume: resume, cancel: cancel, subscribe: subscribe, exportBackup: exportBackup, importBackup: importBackup };
  }
  return { create: create, parseTranscript: parseTranscript, validateAnalysis: validateAnalysis, captionTailToleranceSeconds: TAIL_TOLERANCE_SECONDS };
}));
