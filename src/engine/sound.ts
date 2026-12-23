export type SoundFeedbackType = 'tap' | 'util' | 'ui' | 'correct' | 'wrong';

const ALL_FEEDBACK_TYPES: SoundFeedbackType[] = [
  'tap',
  'util',
  'ui',
  'correct',
  'wrong',
];

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function softLimit(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  const shaped = Math.tanh(sample);
  if (shaped > 0.96) return 0.96;
  if (shaped < -0.96) return -0.96;
  return shaped;
}

/**
 * Pure deterministic synthesizer for zero-latency pre-rendered AudioBuffers.
 * Calibrated for crisp phone-speaker clarity without harsh clipping.
 */
export function synthesizeFeedbackSamples(
  type: SoundFeedbackType,
  sampleRate = 44100
): Float32Array {
  const sr = Math.max(8000, Math.round(sampleRate));

  if (type === 'tap') {
    const length = Math.max(1, Math.round(sr * 0.038));
    const out = new Float32Array(length);
    const rand = createRng(0x1a2b3c4d);
    let bodyPhase = 0;
    let harmonicPhase = 0;
    let clickPhase = 0;
    let bpPrev = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sr;

      // Sample-0 mechanical click transient (~3.2kHz damped impulse, 0–5ms)
      const noise = rand() * 2 - 1;
      const hpNoise = noise - bpPrev * 0.65;
      bpPrev = noise;
      const clickEnv = Math.exp(-t / 0.0014);
      clickPhase += (2 * Math.PI * 3200) / sr;
      const click = (hpNoise * 0.28 + Math.sin(clickPhase) * 0.34) * clickEnv;

      // Weighty keycap body glide 960 Hz -> 260 Hz with 2nd harmonic
      const bodyFreq = 260 + 700 * Math.exp(-t / 0.0065);
      bodyPhase += (2 * Math.PI * bodyFreq) / sr;
      harmonicPhase += (2 * Math.PI * bodyFreq * 2) / sr;
      const bodyEnv = Math.exp(-t / 0.0115);
      const body =
        (Math.sin(bodyPhase) * 0.48 + Math.sin(harmonicPhase) * 0.14) * bodyEnv;

      // Subtle tail fade over last 2ms to avoid end clicks
      const tailFade = i > length - Math.round(sr * 0.002) ? (length - i) / Math.round(sr * 0.002) : 1;
      out[i] = softLimit((click + body) * tailFade * 0.92);
    }
    return out;
  }

  if (type === 'util') {
    const length = Math.max(1, Math.round(sr * 0.034));
    const out = new Float32Array(length);
    const rand = createRng(0x5d6e7f81);
    let bodyPhase = 0;
    let clickPhase = 0;
    let lpState = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sr;

      // Sample-0 muted click (~2.2kHz impulse, 0–4.5ms)
      const noise = rand() * 2 - 1;
      lpState = lpState * 0.45 + noise * 0.55;
      const clickEnv = Math.exp(-t / 0.0013);
      clickPhase += (2 * Math.PI * 2200) / sr;
      const click = (lpState * 0.2 + Math.sin(clickPhase) * 0.26) * clickEnv;

      // Lower damped body 620 Hz -> 175 Hz
      const bodyFreq = 175 + 445 * Math.exp(-t / 0.007);
      bodyPhase += (2 * Math.PI * bodyFreq) / sr;
      const bodyEnv = Math.exp(-t / 0.011);
      const body = Math.sin(bodyPhase) * 0.46 * bodyEnv;

      const tailFade = i > length - Math.round(sr * 0.002) ? (length - i) / Math.round(sr * 0.002) : 1;
      out[i] = softLimit((click + body) * tailFade * 0.88);
    }
    return out;
  }

  if (type === 'ui') {
    const length = Math.max(1, Math.round(sr * 0.022));
    const out = new Float32Array(length);
    let tonePhase = 0;
    let clickPhase = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sr;

      // Delicate precision tick (~2.9kHz micro-click + 1420 -> 640 Hz resonance)
      const clickEnv = Math.exp(-t / 0.0009);
      clickPhase += (2 * Math.PI * 2900) / sr;
      const click = Math.sin(clickPhase) * 0.16 * clickEnv;

      const freq = 640 + 780 * Math.exp(-t / 0.0045);
      tonePhase += (2 * Math.PI * freq) / sr;
      const env = Math.exp(-t / 0.006);
      const body = Math.sin(tonePhase) * 0.24 * env;

      const tailFade = i > length - Math.round(sr * 0.0015) ? (length - i) / Math.round(sr * 0.0015) : 1;
      out[i] = softLimit((click + body) * tailFade * 0.86);
    }
    return out;
  }

  if (type === 'correct') {
    // Bright crystalline ascending chime: C6 (1046.50 Hz) -> E6 (1318.51 Hz)
    const length = Math.max(1, Math.round(sr * 0.24));
    const out = new Float32Array(length);
    const notes = [
      { freq: 1046.5, start: 0, dur: 0.13, peak: 0.44 },
      { freq: 1318.51, start: 0.05, dur: 0.19, peak: 0.5 },
    ];

    for (const n of notes) {
      const startIdx = Math.round(n.start * sr);
      const noteLen = Math.round(n.dur * sr);
      const endIdx = Math.min(length, startIdx + noteLen);
      const attackSec = 0.0018;

      for (let i = startIdx; i < endIdx; i++) {
        const lt = (i - startIdx) / sr;
        const attack = lt < attackSec ? lt / attackSec : 1;
        const decay = Math.exp(-lt / (n.dur * 0.34));
        const env = attack * decay;

        const w = 2 * Math.PI * n.freq * lt;
        const harmonic =
          Math.sin(w) * 0.72 +
          Math.sin(w * 2) * 0.22 * Math.exp(-lt / (n.dur * 0.22)) +
          Math.sin(w * 3) * 0.08 * Math.exp(-lt / (n.dur * 0.14));

        out[i] += harmonic * n.peak * env;
      }
    }

    const fadeSamples = Math.round(sr * 0.005);
    for (let i = 0; i < length; i++) {
      const tailFade = i > length - fadeSamples ? (length - i) / fadeSamples : 1;
      out[i] = softLimit(out[i] * tailFade);
    }
    return out;
  }

  // 'wrong': calm muted double-thud with speaker-friendly 2nd/3rd overtones
  const length = Math.max(1, Math.round(sr * 0.22));
  const out = new Float32Array(length);
  const pulses = [
    { start: 0, dur: 0.082, f0: 320, f1: 215, peak: 0.5 },
    { start: 0.086, dur: 0.13, f0: 250, f1: 165, peak: 0.52 },
  ];

  for (const p of pulses) {
    const startIdx = Math.round(p.start * sr);
    const pulseLen = Math.round(p.dur * sr);
    const endIdx = Math.min(length, startIdx + pulseLen);
    let phase = 0;
    const attackSec = 0.0022;

    for (let i = startIdx; i < endIdx; i++) {
      const lt = (i - startIdx) / sr;
      const freq = p.f1 + (p.f0 - p.f1) * Math.exp(-lt / (p.dur * 0.45));
      phase += (2 * Math.PI * freq) / sr;

      const attack = lt < attackSec ? lt / attackSec : 1;
      const decay = Math.exp(-lt / (p.dur * 0.42));
      const env = attack * decay;

      const wave =
        Math.sin(phase) * 0.62 +
        Math.sin(phase * 2) * 0.26 * Math.exp(-lt / (p.dur * 0.3)) +
        Math.sin(phase * 3) * 0.12 * Math.exp(-lt / (p.dur * 0.2));

      out[i] += wave * p.peak * env;
    }
  }

  const fadeSamples = Math.round(sr * 0.006);
  for (let i = 0; i < length; i++) {
    const tailFade = i > length - fadeSamples ? (length - i) / fadeSamples : 1;
    out[i] = softLimit(out[i] * tailFade);
  }
  return out;
}

let audioCtx: AudioContext | null = null;
let masterInput: AudioNode | null = null;
let bufferCache: Partial<Record<SoundFeedbackType, AudioBuffer>> = {};
let keepAliveWanted = false;
let keepAliveSource: AudioBufferSourceNode | null = null;
let keepAliveBuffer: AudioBuffer | null = null;
let visibilityListenerInstalled = false;

function getAudioContextConstructor(): (new (options?: AudioContextOptions) => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  return Ctx ?? null;
}

function buildBuffers(ctx: AudioContext): void {
  bufferCache = {};
  for (const type of ALL_FEEDBACK_TYPES) {
    const samples = synthesizeFeedbackSamples(type, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    bufferCache[type] = buffer;
  }
}

function stopKeepAliveNode(): void {
  if (!keepAliveSource) return;
  try {
    keepAliveSource.stop();
    keepAliveSource.disconnect();
  } catch {
    // Already stopped
  }
  keepAliveSource = null;
}

function syncKeepAliveNode(): void {
  const hidden = typeof document !== 'undefined' && document.hidden;
  if (!keepAliveWanted || hidden) {
    stopKeepAliveNode();
    return;
  }
  const ctx = ensureAudioContext();
  if (!ctx || keepAliveSource) return;

  try {
    if (!keepAliveBuffer) {
      const length = Math.max(1, ctx.sampleRate);
      keepAliveBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = keepAliveBuffer.getChannelData(0);
      // Imperceptible alternating ±1e-5 signal prevents Android AudioTrack standby
      for (let i = 0; i < length; i++) {
        data[i] = i % 2 === 0 ? 1e-5 : -1e-5;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = keepAliveBuffer;
    src.loop = true;
    src.connect(ctx.destination);
    src.start();
    keepAliveSource = src;
  } catch {
    keepAliveSource = null;
  }
}

function ensureVisibilityListener(): void {
  if (visibilityListenerInstalled || typeof document === 'undefined') return;
  visibilityListenerInstalled = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopKeepAliveNode();
    } else if (keepAliveWanted) {
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      syncKeepAliveNode();
    }
  });
}

function ensureAudioContext(): AudioContext | null {
  const Ctx = getAudioContextConstructor();
  if (!Ctx) return null;

  try {
    if (!audioCtx) {
      try {
        audioCtx = new Ctx({ latencyHint: 'interactive' });
      } catch {
        audioCtx = new Ctx();
      }

      // Shared DynamicsCompressor soft-limiter master bus
      if (typeof audioCtx.createDynamicsCompressor === 'function') {
        const compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.value = -10;
        compressor.knee.value = 12;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.002;
        compressor.release.value = 0.06;

        const masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.95;

        compressor.connect(masterGain);
        masterGain.connect(audioCtx.destination);
        masterInput = compressor;
      } else {
        const masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.95;
        masterGain.connect(audioCtx.destination);
        masterInput = masterGain;
      }

      buildBuffers(audioCtx);
      keepAliveBuffer = null;
    }

    ensureVisibilityListener();
    return audioCtx;
  } catch {
    return null;
  }
}

function getReadyAudio(): AudioContext | null {
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * Pre-creates AudioContext, pre-renders all feedback AudioBuffers,
 * and resumes suspended audio on first user gesture to eliminate lag.
 */
export function warmUpAudio(): void {
  try {
    getReadyAudio();
    if (keepAliveWanted) {
      syncKeepAliveNode();
    }
  } catch {
    // Safe no-op in non-browser or restricted environments
  }
}

/**
 * Maintains an imperceptible keep-alive buffer during active drills
 * so mobile Audio HAL hardware never drops into standby mid-session.
 */
export function setAudioKeepAlive(active: boolean): void {
  keepAliveWanted = active;
  if (typeof document === 'undefined') return;
  ensureVisibilityListener();
  syncKeepAliveNode();
}

/**
 * Low-latency pre-rendered Web Audio API feedback player:
 * - tap: crisp mechanical keycap click + weighty body (~38ms)
 * - util: deeper damped backspace/clear click (~34ms)
 * - ui: delicate precision tick for nav/tab/button controls (~22ms)
 * - correct: crystalline ascending C6 -> E6 harmonic chime (~240ms)
 * - wrong: muted phone-speaker-friendly double thud (~220ms)
 */
export function playFeedbackTone(
  type: SoundFeedbackType,
  enabled: boolean
): void {
  if (!enabled) return;
  const ctx = getReadyAudio();
  if (!ctx || !masterInput) return;

  try {
    const buffer = bufferCache[type];
    if (!buffer) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (type === 'tap') {
      src.playbackRate.value = 0.975 + Math.random() * 0.05;
    } else if (type === 'util') {
      src.playbackRate.value = 0.98 + Math.random() * 0.04;
    }

    src.connect(masterInput);
    src.start(ctx.currentTime);
  } catch {
    // Ignore audio context autoplay or lifecycle errors
  }
}
