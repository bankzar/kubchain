// Microphone pipeline for voice chants.
// getUserMedia → gain → high/low-pass → noise-gate worklet → limiter → MediaStreamDestination.
// The speech recogniser consumes the *output* track of this graph, never the raw device,
// and the graph is never connected to the speakers (no feedback into the hall PA).
// It owns its own AudioContext, separate from any game-audio context.

const root = globalThis;

/** Recognition of a supplied MediaStreamTrack needs Chromium ≥135 on desktop. */
export function supportsProcessedSpeech(Speech, ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '') {
  const version = /(?:Chrome|Chromium)\/(\d+)/.exec(ua);
  return !!Speech && !!version && Number(version[1]) >= 135 && !/Android|iPhone|iPad|iPod|CriOS|EdgiOS/i.test(ua);
}

/**
 * Prove that `start(track)` is really supported (older bindings ignore the argument and would
 * silently listen to the default mic). Uses a synthetic video track, never a physical device.
 */
export function verifyTrackRecognition(Speech) {
  if (typeof document === 'undefined') throw new Error('TRACK_UNSUPPORTED');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const stream = canvas.captureStream(0);
  const video = stream.getVideoTracks()[0];
  const probe = new Speech();
  probe.onerror = () => {};
  try {
    probe.start(video);
  } catch (e) {
    if (e.name === 'InvalidStateError') return true;
    throw e;
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    try { probe.abort(); } catch { /* already stopped */ }
  }
  throw new Error('TRACK_UNSUPPORTED');
}

export function startProcessedRecognition(rec, track) {
  if (!track || track.kind !== 'audio' || track.readyState !== 'live') throw new Error('MIC_ENDED');
  rec.start(track);
}

export class Microphone {
  constructor({ onMeter = () => {}, onStatus = () => {}, onEnded = () => {}, onCalibration = () => {} } = {}) {
    Object.assign(this, { onMeter, onStatus, onEnded, onCalibration });
    this.generation = 0;
    this.options = { deviceId: '', enabled: true, thresholdDb: -50, gain: 1.4 };
    this.meter = null;
  }

  get active() { return this.outputTrack?.readyState === 'live'; }

  async devices() {
    if (!root.navigator?.mediaDevices?.enumerateDevices) return [];
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  }

  async open(options = {}) {
    this.close();
    const ticket = this.generation;
    Object.assign(this.options, options);
    const AudioCtx = root.AudioContext || root.webkitAudioContext;
    if (!AudioCtx || !root.navigator?.mediaDevices?.getUserMedia) throw new Error('MIC_UNSUPPORTED');
    const ctx = this.context = new AudioCtx({ latencyHint: 'interactive' });
    const resumed = ctx.resume();
    resumed.catch(() => {});
    this.onStatus('กำลังเปิดไมค์ที่เลือก…');
    try {
      const input = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          deviceId: this.options.deviceId ? { exact: this.options.deviceId } : undefined,
          channelCount: { ideal: 1 },
          noiseSuppression: this.options.enabled,
          echoCancellation: true,
          autoGainControl: !this.options.enabled,
        },
      });
      if (ticket !== this.generation) { input.getTracks().forEach((t) => t.stop()); return null; }
      this.input = input;
      const raw = input.getAudioTracks()[0];
      if (!raw) throw new Error('MIC_ENDED');
      this.settings = raw.getSettings();
      this.label = raw.label || 'ไมค์ที่เลือก';
      raw.onended = () => { if (ticket === this.generation) { this.close(); this.onEnded(); } };
      if (!ctx.audioWorklet) throw new Error('WORKLET_UNSUPPORTED');
      await Promise.all([resumed, ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url))]);
      if (ticket !== this.generation) return null;
      if (ctx.state !== 'running') throw new Error('AUDIO_SUSPENDED');

      this.source = ctx.createMediaStreamSource(input);
      this.gainNode = ctx.createGain();
      this.gainNode.gain.value = this.options.gain;
      this.high = ctx.createBiquadFilter();
      this.high.type = 'highpass';
      this.high.frequency.value = this.options.enabled ? 110 : 10;
      this.high.Q.value = 0.707;
      this.low = ctx.createBiquadFilter();
      this.low.type = 'lowpass';
      this.low.frequency.value = this.options.enabled ? 7200 : ctx.sampleRate * 0.45;
      this.low.Q.value = 0.707;
      this.gate = new AudioWorkletNode(ctx, 'saiyavet-mic-gate', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 1, channelCountMode: 'explicit', processorOptions: this.options,
      });
      this.gate.port.onmessage = ({ data }) => {
        if (ticket !== this.generation) return;
        const stats = data.stats || data;
        this.meter = stats;
        this.onMeter(stats);
        if (data.type === 'calibration-complete') { this.options.thresholdDb = stats.thresholdDb; this.onCalibration(stats); }
      };
      this.gate.onprocessorerror = () => {
        if (ticket === this.generation) { this.close(); this.onEnded('ระบบกรองเสียงหยุด · เปิดไมค์ใหม่'); }
      };
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 3;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.12;
      this.destination = ctx.createMediaStreamDestination();
      this.source.connect(this.gainNode).connect(this.high).connect(this.low).connect(this.gate).connect(this.limiter).connect(this.destination);
      // Deliberately no connection to ctx.destination: monitoring would feed the room PA.
      this.outputTrack = this.destination.stream.getAudioTracks()[0];
      this.outputTrack.contentHint = 'speech';
      this.configure(this.options);
      this.onStatus(this.describe());
      return this.outputTrack;
    } catch (e) {
      if (ticket === this.generation) this.close();
      throw e;
    }
  }

  describe() {
    const ns = this.settings?.noiseSuppression;
    if (!this.options.enabled) return `รับตรงจาก ${this.label} · ปิดตัวกรองฮอลล์`;
    const extra = ns === true ? ' + ลดเสียงรบกวนของเบราว์เซอร์'
      : ns === false ? ' · ไมค์นี้ไม่เปิดตัวลดเสียงของเบราว์เซอร์'
        : ' · เบราว์เซอร์ไม่รายงานตัวลดเสียงในตัว';
    return `รับตรงจาก ${this.label} · กรองเสียงฮอลล์${extra}`;
  }

  configure(options = {}) {
    Object.assign(this.options, options);
    this.options.gain = Math.max(0.25, Math.min(3, Number(this.options.gain) || 1));
    this.options.thresholdDb = Math.max(-65, Math.min(-15, Number(this.options.thresholdDb) || -50));
    if (this.gainNode) this.gainNode.gain.setTargetAtTime(this.options.gain, this.context.currentTime, 0.025);
    this.gate?.port.postMessage({ type: 'configure', options: this.options });
  }

  calibrate() {
    if (!this.active || !this.options.enabled) return false;
    this.gate.port.postMessage({ type: 'calibrate', seconds: 2 });
    return true;
  }

  close() {
    ++this.generation;
    if (this.gate) {
      this.gate.port.onmessage = null;
      this.gate.onprocessorerror = null;
      this.gate.port.close();
    }
    for (const track of this.input?.getTracks() || []) { track.onended = null; track.stop(); }
    this.destination?.stream.getTracks().forEach((t) => t.stop());
    for (const node of [this.source, this.gainNode, this.high, this.low, this.gate, this.limiter]) {
      try { node?.disconnect(); } catch { /* already disconnected */ }
    }
    const ctx = this.context;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
    this.input = this.context = this.source = this.gainNode = this.high = this.low = this.gate = this.limiter = this.destination = this.outputTrack = null;
    this.meter = null;
  }
}
