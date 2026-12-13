// CastController — turns hands, voice and buttons into cast events.
//
//   OR  : a hand-mudra sequence, a voice chant, or a manual button each cast on their own.
//   AND : a *second, different* source for the same incantation within 1.8 s upgrades that
//         cast to "อาคมสมบูรณ์ x2" (empowered). The upgrade is a follow-up event with
//         `upgrade: true`; it is never a second cast, so MP must only be charged once
//         (SaiyavetBattle.castSpell does this when it receives `empowered: true`).
//
// Camera and microphone are fully independent: either may be denied, unsupported or stopped
// without affecting the other, and nothing here throws for a missing browser capability.
//
// Events (via onEvent):
//   { type:'cast', castId, kind:'spell'|'spirit', spellId, spiritId, targetId, source, empowered, upgrade, sources, at }
//   { type:'seal-progress', stage:'live'|'dwell'|'accepted'|'wrong'|'timeout'|'complete', seal, buffer, candidates, dwell, hands }
//   { type:'meditate-progress', progress, seal, complete }
//   { type:'mudra-live', id, score, scores, hands, moving, mudraThreshold }
//   { type:'speech', text, final, resultIndex, matchedId, matched, similarity }
//   { type:'mic-level', level, db, outputDb, active, calibrating, thresholdDb, ducked }
//   { type:'status', channel:'camera'|'mic'|'speech'|'controller', state, message }

import { SPELLS, CHANNEL_SPIRITS, EMPOWER_WINDOW_MS, THRESHOLD_LIMITS, BASE_STATS } from './relics-and-combat.js';
import { buildSpeechIndex, detectSpeech, bestSpeechCandidate } from './speech-matcher.js';
import { MudraDetector } from './mudra-detector.js';
import { Microphone, supportsProcessedSpeech, verifyTrackRecognition, startProcessedRecognition } from './microphone.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const defaultClock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const sameSeq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const startsWith = (seq, prefix) => prefix.every((x, i) => seq[i] === x);

export class CastController {
  constructor(options = {}) {
    const {
      spells = SPELLS, spirits = CHANNEL_SPIRITS, path = 'hybrid',
      voiceThreshold = BASE_STATS.voiceThreshold, mudraThreshold = BASE_STATS.mudraThreshold,
      empowerWindowMs = EMPOWER_WINDOW_MS, dwellMs = 450, sealTimeoutMs = 5000, debounceMs = 600,
      meditateMs = 2400, holdGraceMs = 300, duckReleaseMs = 800, lang = 'th-TH',
      allowUnfilteredSpeech = false, noiseGate = true, speechMode = 'auto', interimFuzzy = false,
      clock = defaultClock, onDuck = null, deps = {},
    } = options;

    this.clock = clock;
    this.onDuck = typeof onDuck === 'function' ? onDuck : null;
    this.deps = deps;
    this.path = path;
    this.empowerWindowMs = empowerWindowMs;
    this.dwellMs = dwellMs;
    this.sealTimeoutMs = sealTimeoutMs;
    this.debounceMs = debounceMs;
    this.meditateMs = meditateMs;
    this.holdGraceMs = holdGraceMs;
    this.duckReleaseMs = duckReleaseMs;
    this.lang = lang;
    this.allowUnfilteredSpeech = allowUnfilteredSpeech;
    this.speechMode = ['standard', 'hall', 'auto'].includes(speechMode) ? speechMode : 'auto';
    this.interimFuzzy = !!interimFuzzy;
    this.noiseGate = this.speechMode === 'hall' ? true : this.speechMode === 'standard' ? false : !!noiseGate;
    this.voiceThreshold = clamp(voiceThreshold, THRESHOLD_LIMITS.voice.min, THRESHOLD_LIMITS.voice.max);
    this.mudraThreshold = clamp(mudraThreshold, THRESHOLD_LIMITS.mudra.min, THRESHOLD_LIMITS.mudra.max);

    this.targets = [
      ...spells.map((s) => ({ id: s.id, kind: 'spell', sealSeq: [...s.sealSeq], meta: s })),
      ...spirits.map((s) => ({ id: s.id, kind: 'spirit', sealSeq: [...s.sealSeq], meta: s })),
    ];
    this.targetMap = new Map(this.targets.map((t) => [t.id, t]));
    this.meditateTarget = this.targets.find((t) => t.kind === 'spell' && t.meta.kind === 'meditate') || null;
    this.speechIndex = buildSpeechIndex(this.targets.map((t) => ({
      id: t.id,
      aliases: [...(t.meta.aliases || []), t.meta.nameTh, t.meta.chantTh, t.meta.chantEn].filter(Boolean),
    })));

    this.listeners = new Set();
    this.castSeq = 0;
    this.lastCast = null;
    this._resetSeals();
    this.hold = { id: null, since: 0, lastSeen: 0, locked: false, lastBucket: -1 };
    this.spoken = new Map();

    this.detector = null;
    this.cameraSession = 0;
    this.cameraActive = false;
    this.stream = null;
    this.video = null;

    this.micSession = 0;
    this.micActive = false;
    this.mic = null;
    this.recognizer = null;
    this.speechState = 'off';
    this.restartTimer = null;
    this.restartCount = 0;
    this.ducked = false;
    this.lastVoiceAt = -Infinity;
  }

  /* ───────────── events ───────────── */

  onEvent(callback) {
    if (typeof callback !== 'function') return () => {};
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  _emit(event) {
    for (const callback of [...this.listeners]) {
      try { callback(event); } catch (error) { if (typeof console !== 'undefined') console.error('CastController listener failed', error); }
    }
    return event;
  }

  _status(channel, state, message, extra = {}) {
    return this._emit({ type: 'status', channel, state, message, ...extra });
  }

  /* ───────────── configuration ───────────── */

  updateThresholds({ voiceThreshold, mudraThreshold } = {}) {
    if (Number.isFinite(voiceThreshold)) this.voiceThreshold = clamp(voiceThreshold, THRESHOLD_LIMITS.voice.min, THRESHOLD_LIMITS.voice.max);
    if (Number.isFinite(mudraThreshold)) this.mudraThreshold = clamp(mudraThreshold, THRESHOLD_LIMITS.mudra.min, THRESHOLD_LIMITS.mudra.max);
    this.detector?.setThreshold(this.mudraThreshold);
    return this.getThresholds();
  }

  getThresholds() { return { voiceThreshold: this.voiceThreshold, mudraThreshold: this.mudraThreshold }; }

  setPath(path) {
    this.path = path;
    if (path !== 'white') this._resetHold();
  }

  async setSpeechMode(mode) {
    const next = ['standard', 'hall', 'auto'].includes(mode) ? mode : 'auto';
    this.speechMode = next;
    if (next === 'hall') this.noiseGate = true;
    else if (next === 'standard') this.noiseGate = false;
    if (this.micActive) {
      this.stopMic();
      return this.startMic();
    }
    return { ok: true, speech: this.speechState };
  }

  /* ───────────── casting (OR / AND) ───────────── */

  /** Cast from a button or key. Returns the emitted event, or null when it was merged/ignored. */
  manualCast(targetId, now = this.clock()) {
    return this._trigger('manual', targetId, now);
  }

  _trigger(source, targetId, now) {
    const target = this.targetMap.get(targetId);
    if (!target) return null;
    const last = this.lastCast;
    if (last && last.targetId === targetId) {
      const age = now - last.at;
      if (age >= 0 && age <= this.empowerWindowMs) {
        if (!last.sources.has(source)) {
          last.sources.add(source);
          if (last.empowered) return null; // already x2 — a third source adds nothing
          last.empowered = true;
          return this._emit(this._castEvent(last, target, source, now, true));
        }
        if (age < this.debounceMs) return null; // same source repeating itself too fast
      }
    }
    const cast = { castId: ++this.castSeq, targetId, at: now, sources: new Set([source]), empowered: false };
    this.lastCast = cast;
    return this._emit(this._castEvent(cast, target, source, now, false));
  }

  _castEvent(cast, target, source, now, upgrade) {
    return {
      type: 'cast', castId: cast.castId, kind: target.kind,
      spellId: target.kind === 'spell' ? target.id : null,
      spiritId: target.kind === 'spirit' ? target.id : null,
      targetId: target.id, source, empowered: cast.empowered, upgrade,
      sources: [...cast.sources], at: now,
    };
  }

  /* ───────────── hand mudras ───────────── */

  _resetSeals() {
    this.buffer = [];
    this.candidate = null;
    this.since = 0;
    this.lastAccepted = null;
    this.latched = false;
    this.lastSealAt = -Infinity;
    this.lastDwellBucket = -1;
  }

  /** Clear the active hand-seal buffer and meditation hold (used by Practice Mode reset). */
  resetSeals() {
    this._resetSeals();
    this._resetHold();
    this._emit({ type: 'seal-progress', stage: 'reset', seal: null, buffer: [], candidates: [], dwell: 0 });
  }

  _resetHold() {
    if (this.hold?.lastBucket > 0) this._emit({ type: 'meditate-progress', progress: 0, seal: this.hold.id, complete: false });
    this.hold = { id: null, since: 0, lastSeen: 0, locked: false, lastBucket: -1 };
  }

  /** Push an accepted seal through the sequence matcher. */
  _pushSeal(seal) {
    const candidate = [...this.buffer, seal];
    for (let s = 0; s < candidate.length; s++) {
      const sub = candidate.slice(s);
      const exact = this.targets.find((t) => sameSeq(t.sealSeq, sub));
      if (exact) { this.buffer = []; return { match: exact, wrong: false, candidates: [] }; }
      const prefixed = this.targets.filter((t) => t.sealSeq.length > sub.length && startsWith(t.sealSeq, sub));
      if (prefixed.length) { this.buffer = sub; return { match: null, wrong: s > 0, candidates: prefixed.map((t) => t.id) }; }
    }
    this.buffer = [];
    return { match: null, wrong: true, candidates: [] };
  }

  /**
   * Feed one classified frame. `id` is a mudra id or null; `info.moving` tells the controller the
   * hands are not still (used by white-path meditation).
   */
  feedMudra(id, now = this.clock(), info = {}) {
    if (this.buffer.length && now - this.lastSealAt > this.sealTimeoutMs) {
      this.buffer = [];
      this._emit({ type: 'seal-progress', stage: 'timeout', seal: null, buffer: [], candidates: [], dwell: 0 });
    }
    if (id !== this.lastAccepted) this.latched = false;

    if (!id) {
      this.candidate = null;
      this.lastDwellBucket = -1;
      this._updateHold(null, now, false);
      return null;
    }
    this._updateHold(id, now, !!info.moving);
    if (this.latched) return null;
    if (id !== this.candidate) {
      this.candidate = id;
      this.since = now;
      this.lastDwellBucket = 0;
      this._emit({ type: 'seal-progress', stage: 'dwell', seal: id, buffer: [...this.buffer], candidates: [], dwell: 0 });
      return null;
    }
    const dwell = clamp((now - this.since) / this.dwellMs, 0, 1);
    if (dwell < 1) {
      const bucket = Math.floor(dwell * 10);
      if (bucket !== this.lastDwellBucket) {
        this.lastDwellBucket = bucket;
        this._emit({ type: 'seal-progress', stage: 'dwell', seal: id, buffer: [...this.buffer], candidates: [], dwell });
      }
      return null;
    }

    // Seal accepted.
    this.latched = true;
    this.lastAccepted = id;
    this.candidate = null;
    this.lastSealAt = now;
    this.lastDwellBucket = -1;
    const result = this._pushSeal(id);
    if (result.match) {
      this._emit({ type: 'seal-progress', stage: 'complete', seal: id, buffer: [...result.match.sealSeq], candidates: [result.match.id], dwell: 1 });
      this._resetHold();
      return this._trigger('mudra', result.match.id, now);
    }
    this._emit({ type: 'seal-progress', stage: result.wrong ? 'wrong' : 'accepted', seal: id, buffer: [...this.buffer], candidates: result.candidates, dwell: 1 });
    return null;
  }

  /** White-path meditation: keeping one mudra still builds charge, completing it casts the meditate spell. */
  _updateHold(id, now, moving) {
    const hold = this.hold;
    if (this.path !== 'white' || !this.meditateTarget) return;
    if (!id) {
      if (hold.id && now - hold.lastSeen <= this.holdGraceMs) return;
      this._resetHold();
      return;
    }
    if (moving || hold.id !== id) {
      if (hold.id === id && moving) {
        // Movement restarts the charge but the pose is still the same.
        if (hold.lastBucket > 0) this._emit({ type: 'meditate-progress', progress: 0, seal: id, complete: false });
        this.hold = { id, since: now, lastSeen: now, locked: false, lastBucket: -1 };
        return;
      }
      this._resetHold();
      this.hold = { id, since: now, lastSeen: now, locked: false, lastBucket: -1 };
      return;
    }
    hold.lastSeen = now;
    if (hold.locked) return;
    const progress = clamp((now - hold.since - this.dwellMs) / this.meditateMs, 0, 1);
    const bucket = Math.floor(progress * 20);
    if (progress > 0 && bucket !== hold.lastBucket) {
      hold.lastBucket = bucket;
      this._emit({ type: 'meditate-progress', progress, seal: id, complete: false });
    }
    if (progress >= 1) {
      hold.locked = true;
      this.buffer = [];
      this._emit({ type: 'meditate-progress', progress: 1, seal: id, complete: true });
      this._trigger('mudra', this.meditateTarget.id, now);
    }
  }

  /* ───────────── voice ───────────── */

  handleSpeech(text, { final = false, resultIndex = 0 } = {}, now = this.clock()) {
    return this.handleSpeechAlternatives([text], { final, resultIndex }, now);
  }

  handleSpeechAlternatives(alternatives, { final = false, resultIndex = 0 } = {}, now = this.clock()) {
    const texts = alternatives.filter((t) => typeof t === 'string' && t.trim());
    if (!texts.length) return [];
    let detections = [];
    for (const text of texts) {
      const candidate = detectSpeech(text, this.speechIndex, {
        final, threshold: this.voiceThreshold, interimFuzzy: this.interimFuzzy,
      });
      if (!candidate.length) continue;
      const candMax = Math.max(...candidate.map((d) => d.similarity));
      const bestMax = detections.length ? Math.max(...detections.map((d) => d.similarity)) : -1;
      if (!detections.length || candMax > bestMax) {
        detections = candidate;
        if (candMax >= 1) break;
      }
    }
    let best = null;
    if (!detections.length) {
      for (const text of texts) {
        const candidate = bestSpeechCandidate(text, this.speechIndex);
        if (candidate && (!best || candidate.similarity > best.similarity)) best = candidate;
      }
    }
    this._emit({
      type: 'speech', text: texts[0], final, resultIndex,
      matchedId: detections[0]?.id ?? null, matched: detections.map((d) => d.id),
      similarity: detections[0]?.similarity ?? 0,
      bestId: detections[0]?.id ?? best?.id ?? null,
      bestSimilarity: detections[0]?.similarity ?? best?.similarity ?? 0,
      threshold: this.voiceThreshold,
    });
    // Count occurrences per incantation so interim → final of the same utterance never recasts.
    const seen = new Map();
    const fired = [];
    for (const detection of detections) {
      const n = (seen.get(detection.id) || 0) + 1;
      seen.set(detection.id, n);
      const key = `${resultIndex}:${detection.id}`;
      if (n > (this.spoken.get(key) || 0)) {
        this.spoken.set(key, n);
        const event = this._trigger('voice', detection.id, now);
        if (event) fired.push(event);
      }
    }
    return fired;
  }

  /** Recognizer restarts reset result indexes, so previously-counted utterances must be forgotten. */
  newSpeechSession() { this.spoken.clear(); }

  /* ───────────── camera ───────────── */

  async startCamera(videoEl) {
    if (this.cameraActive) return { ok: true, already: true };
    const md = this.deps.mediaDevices || (typeof navigator !== 'undefined' ? navigator.mediaDevices : null);
    if (!md?.getUserMedia) {
      this._status('camera', 'unsupported', 'เบราว์เซอร์นี้เปิดกล้องไม่ได้ (ต้องใช้ HTTPS หรือ localhost) · ใช้เสียงหรือปุ่มแทนได้');
      return { ok: false, error: 'CAMERA_UNSUPPORTED' };
    }
    const session = ++this.cameraSession;
    this._status('camera', 'starting', 'กำลังขอใช้กล้อง…');
    let stream = null;
    try {
      stream = await md.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false });
      if (session !== this.cameraSession) { stream.getTracks().forEach((t) => t.stop()); return { ok: false, error: 'CANCELLED' }; }
      if (videoEl) { videoEl.srcObject = stream; await videoEl.play?.(); }
      this._status('camera', 'loading', 'เปิดกล้องแล้ว กำลังโหลดระบบตรวจท่ามือ…');
      if (!this.detector) this.detector = this.deps.createDetector ? this.deps.createDetector({ mudraThreshold: this.mudraThreshold }) : new MudraDetector({ mudraThreshold: this.mudraThreshold });
      this.detector.setThreshold?.(this.mudraThreshold);
      await this.detector.load();
      if (session !== this.cameraSession) { stream.getTracks().forEach((t) => t.stop()); return { ok: false, error: 'CANCELLED' }; }
      this.stream = stream;
      this.video = videoEl || null;
      this.cameraActive = true;
      stream.getVideoTracks()[0]?.addEventListener?.('ended', () => {
        if (this.cameraActive && session === this.cameraSession) { this.stopCamera(); this._status('camera', 'ended', 'กล้องถูกตัดการเชื่อมต่อ'); }
      });
      this._status('camera', 'on', 'กล้องพร้อมแล้ว · ประกบมือเพื่อร่ายท่า');
      this._loop(session);
      return { ok: true };
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      if (videoEl) { try { videoEl.srcObject = null; } catch { /* ignore */ } }
      if (session === this.cameraSession) this.cameraActive = false;
      const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
      this._status('camera', denied ? 'denied' : 'error', denied ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง · ใช้เสียงหรือปุ่มแทนได้' : `เปิดกล้องไม่สำเร็จ: ${error?.message || error?.name || 'ไม่ทราบสาเหตุ'}`);
      return { ok: false, error: denied ? 'CAMERA_DENIED' : (error?.name || 'CAMERA_ERROR') };
    }
  }

  _loop(session) {
    let failures = 0;
    let lastLive = '';
    let lastTelemetry = '';
    let lastTelemetryAt = -Infinity;
    const step = () => {
      if (!this.cameraActive || session !== this.cameraSession) return;
      try {
        const now = this.clock();
        const result = this.detector.detect(this.video, now);
        if (result) {
          const live = `${result.id || ''}|${result.hands}`;
          if (live !== lastLive) {
            lastLive = live;
            this._emit({ type: 'seal-progress', stage: 'live', seal: result.id, buffer: [...this.buffer], candidates: [], dwell: 0, hands: result.hands });
          }
          const score = Number.isFinite(result.score) ? result.score : 0;
          const scores = result.scores || {};
          const hands = result.hands ?? 0;
          const moving = !!result.moving;
          const telemetryCore = `${result.id || ''}|${hands}|${moving ? 1 : 0}|${Math.round(this.mudraThreshold * 100)}`;
          const telemetryFull = `${telemetryCore}|${Math.round(score * 100)}`;
          if (telemetryFull !== lastTelemetry && (telemetryCore !== lastTelemetry.split('|').slice(0, 4).join('|') || now - lastTelemetryAt >= 120)) {
            lastTelemetry = telemetryFull;
            lastTelemetryAt = now;
            this._emit({
              type: 'mudra-live',
              id: result.id ?? null,
              score,
              scores,
              hands,
              moving,
              mudraThreshold: this.mudraThreshold,
            });
          }
          this.feedMudra(result.id, now, { moving, hands, score, scores });
        }
        failures = 0;
      } catch (error) {
        if (++failures >= 20) { this.stopCamera(); this._status('camera', 'error', `ระบบตรวจมือขัดข้อง: ${error?.message || error}`); return; }
      }
      this._schedule(step);
    };
    this._schedule(step);
  }

  _schedule(step) {
    if (this.deps.schedule) return this.deps.schedule(step);
    if (this.video?.requestVideoFrameCallback) return this.video.requestVideoFrameCallback(step);
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(step);
    return setTimeout(step, 33);
  }

  stopCamera() {
    this.cameraSession++;
    const was = this.cameraActive;
    this.cameraActive = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.video) { try { this.video.srcObject = null; } catch { /* ignore */ } }
    this.stream = null;
    this.video = null;
    this.feedMudra(null, this.clock());
    this._resetSeals();
    this._resetHold();
    if (was) this._status('camera', 'off', 'ปิดกล้องแล้ว');
  }

  /* ───────────── microphone & speech ───────────── */

  async startMic() {
    if (this.micActive) return { ok: true, already: true, speech: this.speechState };
    const session = ++this.micSession;
    this._status('mic', 'starting', 'กำลังขอใช้ไมค์…');
    const mic = (this.deps.createMicrophone || ((o) => new Microphone(o)))({
      onMeter: (stats) => this._onMeter(stats),
      onStatus: (message) => this._status('mic', 'info', message),
      onEnded: (message) => {
        if (session !== this.micSession) return;
        this._teardownMic();
        this._status('mic', 'ended', message || 'ไมค์ถูกตัดการเชื่อมต่อ');
      },
      onCalibration: (stats) => this._status('mic', 'calibrated', 'ปรับเกณฑ์เสียงรบกวนเสร็จแล้ว', { thresholdDb: stats?.thresholdDb }),
    });
    this.mic = mic;
    let track = null;
    try {
      track = await mic.open({ enabled: this.noiseGate });
    } catch (error) {
      if (this.mic === mic) { try { mic.close?.(); } catch { /* ignore */ } this.mic = null; }
      const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
      const unsupported = ['MIC_UNSUPPORTED', 'WORKLET_UNSUPPORTED'].includes(error?.message);
      this._status('mic', denied ? 'denied' : unsupported ? 'unsupported' : 'error',
        denied ? 'ไม่ได้รับอนุญาตให้ใช้ไมค์ · ใช้ท่ามือหรือปุ่มแทนได้'
          : unsupported ? 'เบราว์เซอร์นี้ไม่รองรับระบบกรองเสียงไมค์ · ใช้ท่ามือหรือปุ่มแทนได้'
            : `เปิดไมค์ไม่สำเร็จ: ${error?.message || error?.name || 'ไม่ทราบสาเหตุ'}`);
      return { ok: false, error: denied ? 'MIC_DENIED' : (error?.message || error?.name || 'MIC_ERROR') };
    }
    if (!track || session !== this.micSession) { try { mic.close?.(); } catch { /* ignore */ } return { ok: false, error: 'CANCELLED' }; }
    this.micActive = true;
    this._status('mic', 'on', 'ไมค์พร้อมแล้ว');
    this._startSpeech(track, session);
    return { ok: true, speech: this.speechState };
  }

  _startSpeech(track, session) {
    const Speech = this.deps.Speech ?? globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null;
    const supports = this.deps.supportsProcessedSpeech || supportsProcessedSpeech;
    const verify = this.deps.verifyTrackRecognition || verifyTrackRecognition;
    let processed = false;
    if (this.speechMode !== 'standard') {
      try {
        processed = !!Speech && supports(Speech);
        if (processed) verify(Speech);
      } catch {
        processed = false;
      }
    }
    if (!processed && !((this.speechMode === 'standard' || this.allowUnfilteredSpeech) && Speech)) {
      this.speechState = 'unavailable';
      this._status('speech', 'unavailable', 'เบราว์เซอร์นี้ไม่รองรับการสั่งด้วยเสียง (แนะนำ Chrome/Edge บนคอมพิวเตอร์) · ใช้ท่ามือหรือปุ่มแทนได้');
      return false;
    }
    try {
      const rec = new Speech();
      rec.lang = this.lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      rec.onresult = (event) => { if (session === this.micSession) this._onSpeechResult(event); };
      rec.onerror = (event) => {
        if (session !== this.micSession) return;
        const code = event?.error;
        if (code === 'no-speech' || code === 'aborted') return;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          this.speechState = 'denied';
          this._status('speech', 'denied', 'ไม่ได้รับอนุญาตให้ใช้ระบบรู้จำเสียง · ใช้ท่ามือหรือปุ่มแทนได้');
          this.recognizer = null;
          return;
        }
        this._status('speech', 'error', `ระบบรู้จำเสียงขัดข้อง (${code || 'unknown'})`);
      };
      rec.onend = () => { if (session === this.micSession && this.recognizer === rec) this._scheduleRestart(session, track, processed); };
      this.recognizer = rec;
      this.processedSpeech = processed;
      this.newSpeechSession();
      this._beginRecognition(track, processed);
      this.speechState = processed ? 'processed' : 'unfiltered';
      this._status('speech', 'on', processed ? 'กำลังฟังเสียง (โหมดกรองฮอลล์) · พูดชื่อคาถาได้เลย' : 'กำลังฟังเสียง (โหมดไมค์ปกติ) · พูดชื่อคาถาได้เลย');
      return true;
    } catch (error) {
      this.recognizer = null;
      this.speechState = 'unavailable';
      this._status('speech', 'unavailable', `เริ่มระบบรู้จำเสียงไม่ได้: ${error?.message || error} · ใช้ท่ามือหรือปุ่มแทนได้`);
      return false;
    }
  }

  _beginRecognition(track, processed) {
    if (processed) startProcessedRecognition(this.recognizer, track);
    else this.recognizer.start();
  }

  _scheduleRestart(session, track, processed) {
    if (!this.micActive || ++this.restartCount > 8) {
      if (this.micActive) this._status('speech', 'error', 'ระบบรู้จำเสียงหยุดทำงาน · กดเปิดไมค์ใหม่');
      return;
    }
    const timer = this.deps.setTimeout || setTimeout;
    this.restartTimer = timer(() => {
      this.restartTimer = null;
      if (session !== this.micSession || !this.micActive || !this.recognizer) return;
      try {
        this.newSpeechSession();
        this._beginRecognition(track, processed);
        this.restartCount = Math.max(0, this.restartCount - 1);
      } catch (error) {
        this._status('speech', 'error', `เริ่มฟังเสียงใหม่ไม่ได้: ${error?.message || error}`);
      }
    }, 250);
  }

  _onSpeechResult(event) {
    const results = event?.results;
    if (!results) return;
    const now = this.clock();
    for (let i = event.resultIndex ?? 0; i < results.length; i++) {
      const result = results[i];
      const alternatives = [];
      for (let a = 0; a < (result.length ?? 1); a++) alternatives.push(result[a]?.transcript ?? '');
      this.handleSpeechAlternatives(alternatives, { final: !!result.isFinal, resultIndex: i }, now);
    }
  }

  _onMeter(stats) {
    if (!stats) return;
    const now = this.clock();
    const db = Math.max(-100, stats.inputDb ?? -100);
    const level = clamp((db + 60) / 45, 0, 1);
    const voice = !stats.calibrating && !!stats.active && (stats.outputDb ?? -100) > -55;
    if (voice) {
      this.lastVoiceAt = now;
      if (!this.ducked) { this.ducked = true; this.onDuck?.(true, level); }
    } else if (this.ducked && now - this.lastVoiceAt > this.duckReleaseMs) {
      this.ducked = false;
      this.onDuck?.(false, level);
    }
    this._emit({
      type: 'mic-level', level, db, outputDb: stats.outputDb ?? -100, active: !!stats.active,
      calibrating: !!stats.calibrating, thresholdDb: stats.thresholdDb, noiseDb: stats.noiseDb, clipping: !!stats.clipping, ducked: this.ducked,
    });
  }

  calibrateMic() { return !!this.mic?.calibrate?.(); }

  configureMic(options) { this.mic?.configure?.(options); }

  _teardownMic() {
    this.micSession++;
    this.micActive = false;
    if (this.restartTimer) { (this.deps.clearTimeout || clearTimeout)(this.restartTimer); this.restartTimer = null; }
    const rec = this.recognizer;
    this.recognizer = null;
    if (rec) { rec.onresult = rec.onerror = rec.onend = null; try { rec.abort?.(); } catch { /* ignore */ } }
    try { this.mic?.close?.(); } catch { /* ignore */ }
    this.mic = null;
    this.restartCount = 0;
    this.speechState = 'off';
    if (this.ducked) { this.ducked = false; this.onDuck?.(false, 0); }
  }

  stopMic() {
    const was = this.micActive;
    this._teardownMic();
    if (was) this._status('mic', 'off', 'ปิดไมค์แล้ว');
  }

  destroy() {
    this.stopCamera();
    this.stopMic();
    this.detector?.close?.();
    this.detector = null;
    this.listeners.clear();
  }
}
