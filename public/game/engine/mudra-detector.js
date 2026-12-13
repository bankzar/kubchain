// Two-hand mudra recognition from hand landmarks (21 points per hand, MediaPipe layout).
// Three poses, chosen because their finger geometry is easy to tell apart:
//   lotus  ประนมบัวแก้ว — all fingers extended, fingertips pressed together
//   fang   เขี้ยวพยัคฆ์  — index + little finger extended on both hands
//   wing   ปีกครุฑ       — index + middle extended on one hand, the other hand a fist
//
// The classifier never knows which pose a sequence expects next, so ambiguous or
// generic shapes (an open hand, a plain fist) never advance anything.

export const MUDRA_IDS = ['lotus', 'fang', 'wing'];

export const MUDRAS = Object.freeze({
  lotus: Object.freeze({ id: 'lotus', nameTh: 'ประนมบัวแก้ว', nameEn: 'Lotus', instruction: 'กางนิ้วทั้งห้าสองมือ ประกบปลายนิ้วเข้าหากันเหมือนกลีบบัว' }),
  fang: Object.freeze({ id: 'fang', nameTh: 'เขี้ยวพยัคฆ์', nameEn: 'Fang', instruction: 'ชูนิ้วชี้กับนิ้วก้อยทั้งสองมือ ไขว้ข้อมือเป็นเขี้ยว' }),
  wing: Object.freeze({ id: 'wing', nameTh: 'ปีกครุฑ', nameEn: 'Wing', instruction: 'ชูนิ้วชี้–กลางมือหนึ่งเป็นปีก มืออีกข้างกำไว้' }),
});

// [hand A fingers, hand B fingers] — index, middle, ring, little (1 = extended, 0 = curled).
const TEMPLATES = {
  lotus: [[1, 1, 1, 1], [1, 1, 1, 1]],
  fang: [[1, 0, 0, 1], [1, 0, 0, 1]],
  wing: [[1, 1, 0, 0], [0, 0, 0, 0]],
};

export const DEFAULT_MUDRA_THRESHOLD = 0.35;

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

function extension(hand, start) {
  const a = hand[start], b = hand[start + 1], c = hand[start + 3];
  const u = [a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)];
  const v = [c.x - b.x, c.y - b.y, (c.z || 0) - (b.z || 0)];
  const cosine = u.reduce((s, x, i) => s + x * v[i], 0) / (Math.hypot(...u) * Math.hypot(...v) || 1);
  const angle = clamp01((-cosine - 0.05) / 0.85);
  const reach = clamp01((dist(c, hand[0]) / (dist(b, hand[0]) || 0.01) - 0.78) / 0.55);
  return angle * 0.7 + reach * 0.3;
}

export function handFeatures(hands) {
  if (!hands || hands.length !== 2 || hands.some((h) => !h || h.length < 21)) return null;
  const fingers = hands.map((h) => [5, 9, 13, 17].map((i) => extension(h, i)));
  const scale = (dist(hands[0][0], hands[0][9]) + dist(hands[1][0], hands[1][9])) / 2 || 0.1;
  const contact = clamp01(1 - dist(hands[0][9], hands[1][9]) / (scale * 3));
  const tipContact = clamp01(1 - dist(hands[0][12], hands[1][12]) / (scale * 2.5));
  const dirs = hands.map((h) => Math.atan2(h[9].y - h[0].y, h[9].x - h[0].x));
  const cross = Math.abs(Math.sin(dirs[0] - dirs[1]));
  return { fingers, contact, tipContact, cross };
}

const similarityOf = (a, b) => 1 - a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;
const paired = (f, a, b) => Math.max(
  (similarityOf(f[0], a) + similarityOf(f[1], b)) / 2,
  (similarityOf(f[1], a) + similarityOf(f[0], b)) / 2,
);

/**
 * @param hands     array of exactly two landmark arrays
 * @param options   { templates?: learned per-device templates, sensitivity?: mudraThreshold }
 *                  A lower `sensitivity` (mudraThreshold) loosens every plausibility gate proportionally.
 */
export function classifyMudra(hands, { templates = {}, sensitivity = DEFAULT_MUDRA_THRESHOLD } = {}) {
  const f = handFeatures(hands);
  if (!f) return { id: null, score: 0, scores: {}, features: null };
  const k = Math.max(0.1, sensitivity) / DEFAULT_MUDRA_THRESHOLD;
  const flat = f.fingers.flat();
  const curlContrast = Math.max(...flat) - Math.min(...flat);
  const scores = {
    lotus: paired(f.fingers, ...TEMPLATES.lotus) * 0.65 + f.tipContact * 0.25 + f.contact * 0.1,
    fang: paired(f.fingers, ...TEMPLATES.fang) * 0.75 + f.cross * 0.15 + f.contact * 0.1,
    wing: paired(f.fingers, ...TEMPLATES.wing) * 0.85 + f.contact * 0.15,
  };
  for (const [id, t] of Object.entries(templates)) {
    if (!(id in scores) || !t?.fingers) continue;
    scores[id] = paired(f.fingers, ...t.fingers) * 0.7 + (1 - Math.abs(f.contact - t.contact)) * 0.1
      + (1 - Math.abs(f.cross - t.cross)) * 0.1 + (1 - Math.abs(f.tipContact - t.tipContact)) * 0.1;
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [id, score] = ranked[0];
  const plausible = f.contact > 0.12 * k && (id === 'lotus' ? f.tipContact > 0.2 * k : curlContrast > 0.22 * k);
  const margin = score - ranked[1][1];
  return { id: plausible && margin > 0.045 * k ? id : null, score, scores, features: f };
}

/** Small helper that mirrors what the cast controller does, usable on its own. */
export class MudraTracker {
  constructor({ dwell = 450 } = {}) { this.dwell = dwell; this.reset(); }
  reset() { this.candidate = null; this.since = 0; this.lastAccepted = null; this.latched = false; }
  update(id, now) {
    if (id !== this.lastAccepted) this.latched = false;
    if (!id) { this.candidate = null; return null; }
    if (this.latched) return null;
    if (id !== this.candidate) { this.candidate = id; this.since = now; return null; }
    if (now - this.since < this.dwell) return null;
    this.latched = true;
    this.lastAccepted = id;
    this.candidate = null;
    return id;
  }
}

/**
 * Wraps MediaPipe's hand landmarker. Vision bundle, wasm runtime and model are resolved relative to
 * this file (`../vendor`, `../models`) and loaded lazily, so importing this module costs nothing.
 */
export class MudraDetector {
  constructor({ mudraThreshold = DEFAULT_MUDRA_THRESHOLD, templates = {} } = {}) {
    this.mudraThreshold = mudraThreshold;
    this.templates = templates;
    this.landmarker = null;
    this.loading = null;
    this.lastVideoTime = -1;
    this.previous = null;
    this.last = { id: null, score: 0, hands: 0, moving: false, motion: 0 };
  }

  setThreshold(value) { if (Number.isFinite(value)) this.mudraThreshold = value; }

  load() {
    if (this.landmarker) return Promise.resolve(this);
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const { FilesetResolver, HandLandmarker } = await import(new URL('../vendor/vision_bundle.mjs', import.meta.url).href);
      const fileset = await FilesetResolver.forVisionTasks(new URL('../vendor/wasm', import.meta.url).href);
      const modelAssetPath = new URL('../models/hand_landmarker.task', import.meta.url).href;
      const options = { runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.35, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.35 };
      try {
        this.landmarker = await HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate: 'GPU' }, ...options });
      } catch {
        this.landmarker = await HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate: 'CPU' }, ...options });
      }
      return this;
    })();
    this.loading.catch(() => { this.loading = null; });
    return this.loading;
  }

  /** Classify the current video frame. Returns the previous result when the frame has not changed. */
  detect(video, now = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
    if (!this.landmarker || !video || video.readyState < 2) return this.last;
    if (video.currentTime === this.lastVideoTime) return this.last;
    this.lastVideoTime = video.currentTime;
    const result = this.landmarker.detectForVideo(video, now);
    const hands = result?.landmarks || [];
    const classified = hands.length === 2
      ? classifyMudra(hands, { templates: this.templates, sensitivity: this.mudraThreshold })
      : { id: null, score: 0, scores: {} };
    const motion = this._motion(hands, now);
    this.last = { id: classified.id, score: classified.score, scores: classified.scores || {}, hands: hands.length, motion, moving: motion > 0.45 };
    return this.last;
  }

  _motion(hands, now) {
    if (!hands.length) { this.previous = null; return 0; }
    const center = hands.reduce((acc, h) => ({ x: acc.x + h[9].x / hands.length, y: acc.y + h[9].y / hands.length }), { x: 0, y: 0 });
    const prev = this.previous;
    this.previous = { ...center, at: now };
    if (!prev || now <= prev.at) return 0;
    return Math.hypot(center.x - prev.x, center.y - prev.y) / ((now - prev.at) / 1000);
  }

  close() {
    try { this.landmarker?.close(); } catch { /* already closed */ }
    this.landmarker = null;
    this.loading = null;
    this.previous = null;
    this.lastVideoTime = -1;
  }
}
