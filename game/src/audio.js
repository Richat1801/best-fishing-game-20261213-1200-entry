// Lantern Tide — every sound is synthesized with WebAudio. No audio files, no network.
// The context is created lazily on the first user gesture, as browsers require.

let ctx = null;
let muted = false;
let ambientNodes = null;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); }
  catch { ctx = null; }
  return ctx;
}

export function toggleMute() {
  muted = !muted;
  if (muted) stopAmbient(); else startAmbient();
  return muted;
}
export function isMuted() { return muted; }

function tone(freq, dur, { type = 'sine', gain = 0.12, slideTo = null, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}

function noise(dur, { gain = 0.1, lowpass = 1200, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, (ctx.sampleRate * dur) | 0);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = lowpass;
  const g = ctx.createGain(); g.gain.value = gain;
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start(t0);
}

export const sfx = {
  cast()    { noise(0.35, { gain: 0.06, lowpass: 2400 }); tone(620, 0.3, { type: 'sine', gain: 0.03, slideTo: 180 }); },
  splash()  { noise(0.28, { gain: 0.14, lowpass: 900 }); tone(210, 0.18, { gain: 0.05, slideTo: 90 }); },
  nibble()  { tone(880, 0.07, { type: 'triangle', gain: 0.05 }); },
  bite()    { tone(1245, 0.12, { type: 'triangle', gain: 0.14 }); tone(1660, 0.16, { type: 'triangle', gain: 0.12, delay: 0.09 }); noise(0.2, { gain: 0.1, lowpass: 1400 }); },
  hook()    { tone(340, 0.14, { type: 'square', gain: 0.05, slideTo: 720 }); },
  reelTick(){ tone(1500 + Math.random() * 500, 0.03, { type: 'square', gain: 0.015 }); },
  surge()   { tone(160, 0.4, { type: 'sawtooth', gain: 0.045, slideTo: 90 }); noise(0.35, { gain: 0.07, lowpass: 700 }); },
  snap()    { noise(0.12, { gain: 0.2, lowpass: 4000 }); tone(900, 0.25, { gain: 0.08, slideTo: 120 }); },
  escape()  { tone(520, 0.35, { type: 'triangle', gain: 0.07, slideTo: 240 }); },
  coin()    { tone(1568, 0.09, { type: 'triangle', gain: 0.08 }); tone(2093, 0.16, { type: 'triangle', gain: 0.08, delay: 0.07 }); },
  buy()     { [784, 988, 1175].forEach((f, i) => tone(f, 0.14, { type: 'triangle', gain: 0.09, delay: i * 0.08 })); },
  denied()  { tone(196, 0.18, { type: 'square', gain: 0.05 }); },
  catchJingle(rarity) {
    const base = [523, 587, 659, 784, 880][rarity] || 523;
    [0, 4, 7, 12].forEach((semi, i) =>
      tone(base * Math.pow(2, semi / 12), 0.32, { type: 'triangle', gain: 0.1, delay: i * 0.11 }));
    if (rarity >= 3) [16, 19, 24].forEach((semi, i) =>
      tone(base * Math.pow(2, semi / 12), 0.5, { type: 'sine', gain: 0.09, delay: 0.45 + i * 0.13 }));
  },
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.4, { type: 'triangle', gain: 0.1, delay: i * 0.16 })); },
};

/** Gentle looping water: filtered noise with a slow swell, plus an occasional gull-ish chirp. */
export function startAmbient() {
  if (!ctx || muted || ambientNodes) return;
  const len = ctx.sampleRate * 3;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.2; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 480;
  const g = ctx.createGain(); g.gain.value = 0.05;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.025;
  lfo.connect(lfoGain).connect(g.gain);
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start(); lfo.start();
  ambientNodes = { src, lfo, g };
}

export function stopAmbient() {
  if (!ambientNodes) return;
  try { ambientNodes.src.stop(); ambientNodes.lfo.stop(); } catch { /* already stopped */ }
  ambientNodes = null;
}
