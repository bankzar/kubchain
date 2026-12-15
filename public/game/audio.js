// Web Audio SFX engine for ไสยเวทย์ (SAIYAVET)
// Supports preloading CC0 mastered MP3 SFX, voice-pool limiting, smooth mic ducking (28%),
// persistent mute toggle, and a clean procedural Web Audio synth fallback while buffers decode.

export const SOUND_FILES = Object.freeze({
  'phaeng-kasin': 'phaeng-kasin.mp3',
  'kro-maha-ut': 'kro-maha-ut.mp3',
  'plook-khong': 'plook-khong.mp3',
  'mon-ngao-sakot': 'mon-ngao-sakot.mp3',
  'khluen-song-phop': 'khluen-song-phop.mp3',
  'an-choen-phithak': 'an-choen-phithak.mp3',
  'tua-mom': 'tua-mom.mp3',
  'kwai-thanu': 'kwai-thanu.mp3',
  naga: 'spirit-naga-climax.mp3',
  garuda: 'spirit-garuda-climax.mp3',
  'suea-saming': 'spirit-suea-saming-climax.mp3',
  'ling-lom': 'spirit-ling-lom-climax.mp3',
  erawan: 'spirit-erawan-climax.mp3',
  empowered: 'empowered.mp3',
  crit: 'crit.mp3',
  'seal-tick': 'seal-tick.mp3',
  'boss-telegraph': 'boss-telegraph.mp3',
  'boss-hit': 'boss-hit.mp3',
  parry: 'parry.mp3',
  'relic-forge': 'relic-forge.mp3',
  victory: 'victory.mp3',
  defeat: 'defeat.mp3',
});

const STORAGE_KEY = 'saiyavet-muted-v1';
const MAX_VOICES = 8;

export class GameAudio {
  constructor({
    AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext,
    fetch = globalThis.fetch,
    storage,
    visible = () => !globalThis.document?.hidden,
  } = {}) {
    this.Context = AudioContext;
    this.fetch = fetch?.bind(globalThis);
    this.visible = visible;
    this.ctx = null;
    this.master = null;
    this.duckNode = null;
    this.limiter = null;
    this.buffers = new Map();
    this.activeSources = [];
    this.ready = null;
    this.ducked = false;
    this.muted = false;
    this.generation = 0;
    try {
      this.storage = storage ?? globalThis.localStorage;
      this.muted = this.storage?.getItem(STORAGE_KEY) === 'true';
    } catch {
      this.storage = null;
    }
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = !!muted;
    try {
      this.storage?.setItem(STORAGE_KEY, String(this.muted));
    } catch {
      // ignore storage failure
    }
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, now, 0.02);
    }
    if (this.muted) this.stop();
    return this.muted;
  }

  setDucking(active) {
    this.ducked = !!active;
    if (!this.duckNode || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.duckNode.gain.setTargetAtTime(this.ducked ? 0.28 : 1.0, now, 0.04);
  }

  _ensureContext() {
    if (!this.Context) return false;
    if (!this.ctx) {
      this.ctx = new this.Context();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;

      this.duckNode = this.ctx.createGain();
      this.duckNode.gain.value = this.ducked ? 0.28 : 1.0;

      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 2;
      this.limiter.ratio.value = 18;
      this.limiter.attack.value = 0.002;
      this.limiter.release.value = 0.09;

      this.master.connect(this.duckNode);
      this.duckNode.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
    }
    return true;
  }

  preload() {
    if (!this.fetch || !this._ensureContext()) return Promise.resolve(false);
    if (this.ready) return this.ready;
    this.ready = Promise.allSettled(
      Object.entries(SOUND_FILES).map(async ([id, file]) => {
        if (this.buffers.has(id)) return;
        const response = await this.fetch(new URL(`./assets/audio/${file}`, import.meta.url));
        if (!response.ok) throw new Error(`Audio load failed: ${id}`);
        const arrayBuf = await response.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(arrayBuf);
        this.buffers.set(id, decoded);
      }),
    ).then((results) => results.every((r) => r.status === 'fulfilled'));
    return this.ready;
  }

  async unlock() {
    if (!this._ensureContext()) return false;
    try {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.preload();
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  play(id, { volume = 1, rate = 1 } = {}) {
    if (this.muted || !(id in SOUND_FILES) || !this.visible()) return false;
    if (!this._ensureContext()) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.preload();

    const buffer = this.buffers.get(id);
    if (!buffer || this.ctx.state !== 'running') {
      if (this.ctx.state === 'running') this._synthFallback(id, volume);
      return false;
    }

    while (this.activeSources.length >= MAX_VOICES) {
      const oldest = this.activeSources.shift();
      try { oldest.stop(); } catch { /* ignore */ }
    }

    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = Math.max(0.5, Math.min(2, rate));
    gain.gain.value = Math.max(0, Math.min(1.5, volume));
    source.connect(gain);
    gain.connect(this.master);

    this.activeSources.push(source);
    source.onended = () => {
      const idx = this.activeSources.indexOf(source);
      if (idx >= 0) this.activeSources.splice(idx, 1);
      try { source.disconnect(); gain.disconnect(); } catch { /* ignore */ }
    };
    source.start();
    return true;
  }

  _synthFallback(id, volume = 1) {
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const isDeep = ['tua-mom', 'kwai-thanu', 'boss-hit', 'boss-telegraph', 'erawan', 'mon-ngao-sakot'].includes(id);
      const isChime = ['phaeng-kasin', 'kro-maha-ut', 'seal-tick', 'empowered', 'victory', 'relic-forge'].includes(id);
      osc.type = isDeep ? 'sawtooth' : isChime ? 'triangle' : 'sine';
      const base = isDeep ? 110 : isChime ? 520 : 280;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(isDeep ? 55 : base * 1.45, now + 0.18);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22 * Math.min(1, volume), now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.26);
    } catch {
      // ignore synth error
    }
  }

  stop() {
    this.generation++;
    for (const source of this.activeSources) {
      try { source.stop(); } catch { /* ignore */ }
    }
    this.activeSources.length = 0;
  }
}
