// Lantern Tide — a complete one-day-at-a-time fishing game.
// Cast into the feeding ring, wait out the fake nibbles, strike on the bite,
// then play the tension: reel hard, ease off during surges, land the fish.
// Earn coins, fill the species log, buy better tackle, unlock new spots,
// and beat the day's coin goal before dusk. All art is canvas-drawn, all
// sound is synthesized (see audio.js), and nothing is loaded from a network.

import { SPECIES, SPOTS, SHOP, RARITY, rollFish, rollWeight, fishValue } from './species.js';
import { ensureAudio, toggleMute, isMuted, startAmbient, sfx } from './audio.js';

const W = 1280, H = 720;
const WATER_Y = 398;              // the surface line
const DOCK_X = 318;               // end of the dock
const ANGLER = { x: 238, y: WATER_Y - 64 };
const DAY_SECONDS = 240;          // dawn to dusk
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

// ---- deterministic RNG (seeded for screenshot scenes, free-running in play) ----
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
let rand = params.has('seed') ? mulberry32(Number(params.get('seed')) || 1) : Math.random;
const rr = (lo, hi) => lo + rand() * (hi - lo);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---- game state ----
const G = {
  screen: 'title',        // title | play | dayend
  panel: null,            // null | 'log' | 'shop' | 'help'
  paused: false,
  phase: 'idle',          // idle | charging | flying | waiting | bite | reeling | caught | message
  t: 0,                   // global clock for animation
  day: 1, dayT: 0,        // dayT 0..1 dawn..dusk
  coins: 40, earnedToday: 0, lifetimeEarned: 0, goal: 500,
  spot: 0,
  owned: new Set(),
  log: new Map(),         // species id -> { count, bestKg }
  catchesToday: [], bestToday: null,
  power: 0, powerDir: 1,
  ring: { x: 820, r: 74 },          // the feeding ring to land the bobber in
  bobber: { x: 0, y: 0, vx: 0, vy: 0, inRing: false },
  wait: null,             // { fish, biteAt, nibbles:[times], t }
  fight: null,            // { fish, kg, dist, maxDist, tension, strain, slack, surge, surgeT, jump }
  caughtCard: null,
  message: '', messageT: 0,
  holding: false, mouse: { x: W / 2, y: H / 2 },
  particles: [], ripples: [], bubbles: [], birds: [], clouds: [],
  ambientFish: [], shake: 0, flash: 0,
};

function tackle() {
  const o = G.owned;
  return {
    reelSpeed: o.has('rod3') ? 1.7 : o.has('rod2') ? 1.3 : 1,
    safeHigh: o.has('rod3') ? 0.88 : o.has('rod2') ? 0.82 : 0.76,
    biteWindow: o.has('rod3') ? 1.15 : o.has('rod2') ? 1.0 : 0.85,
    luck: o.has('bait3') ? 0.85 : o.has('bait2') ? 0.4 : 0.12,
    biteSpeed: o.has('bait3') ? 0.55 : o.has('bait2') ? 0.75 : 1,
    fakeNibbles: o.has('bait2') || o.has('bait3') ? 0.35 : 1,
    strainLimit: o.has('line2') ? 2.6 : 1.4,
    netBonus: o.has('net') ? 1.25 : 1,
  };
}

function say(text) { statusEl.textContent = text; }
function toast(text, seconds = 2.2) { G.message = text; G.messageT = seconds; say(text); }

function newRing() { G.ring = { x: rr(520, 1140), r: rr(58, 86) }; }

function startDay(day) {
  G.day = day; G.dayT = 0; G.earnedToday = 0; G.catchesToday = []; G.bestToday = null;
  G.goal = 500 + (day - 1) * 300;
  G.phase = 'idle'; G.wait = null; G.fight = null; G.caughtCard = null; G.panel = null;
  G.screen = 'play';
  newRing();
  toast(`Day ${day} — earn ${G.goal} coins before dusk!`, 3);
}

// ---- casting ----
function beginCharge() {
  if (G.phase !== 'idle') return;
  G.phase = 'charging'; G.power = 0; G.powerDir = 1;
}
function releaseCast() {
  if (G.phase !== 'charging') return;
  const dist = 190 + G.power * 720;               // landing distance from the dock edge
  const targetX = clamp(DOCK_X + dist, 430, 1210);
  const from = rodTip();
  const flight = 0.85 + G.power * 0.55;
  G.bobber = {
    x: from.x, y: from.y,
    vx: (targetX - from.x) / flight,
    vy: (WATER_Y - from.y) / flight - 0.5 * 900 * flight,
    inRing: Math.abs(targetX - G.ring.x) <= G.ring.r,
  };
  G.phase = 'flying';
  sfx.cast();
}
function rodTip() {
  const bend = G.phase === 'reeling' ? G.fight.tension * 26 : G.phase === 'charging' ? G.power * 14 : 0;
  const sway = Math.sin(G.t * 1.4) * 3;
  return { x: ANGLER.x + 118 - bend * 0.4, y: ANGLER.y - 96 + bend + sway };
}

function landBobber() {
  G.bobber.y = WATER_Y; G.phase = 'waiting';
  splash(G.bobber.x, WATER_Y, G.bobber.inRing ? 26 : 16);
  sfx.splash();
  const tk = tackle();
  const fish = rollFish(G.spot, tk.luck + (G.bobber.inRing ? 0.25 : 0), rand);
  const base = rr(2.2, 5.2) * tk.biteSpeed * (G.bobber.inRing ? 0.55 : 1);
  const nibbles = [];
  const n = Math.round(rr(0, 2.4) * tk.fakeNibbles);
  for (let i = 0; i < n; i++) nibbles.push(base * rr(0.25, 0.85));
  G.wait = { fish, biteAt: base, nibbles: nibbles.sort((a, b) => a - b), t: 0, nibbled: 0 };
  if (G.bobber.inRing) toast('Right in the feeding ring!', 1.6);
}

function strike() {
  if (G.phase === 'bite') {
    const fish = G.wait.fish;
    const kg = rollWeight(fish, rand);
    const dist = clamp(G.bobber.x - DOCK_X, 120, 900);
    G.fight = {
      fish, kg, dist, maxDist: dist, tension: 0.45, strain: 0, slack: 0,
      surge: 0, surgeT: rr(1.6, 2.6), telegraph: 0, jump: 0, reelTickT: 0,
      x: G.bobber.x, y: WATER_Y + 40 + fish.depth * 190,
    };
    G.phase = 'reeling'; G.wait = null;
    splash(G.bobber.x, WATER_Y, 30); G.shake = 5;
    sfx.hook(); sfx.splash();
    toast('Hooked! Hold to reel — ease off when it surges!', 2.4);
  } else if (G.phase === 'waiting') {
    // Struck at a nibble: the fish spooks and the wait restarts, longer.
    if (rand() < 0.75) {
      toast('Too soon — you spooked it!', 1.8); sfx.escape();
      G.phase = 'idle'; newRing();
    } else {
      G.wait.t = 0; G.wait.biteAt *= 1.5; G.wait.nibbles = [];
      toast('It is still circling…', 1.4);
    }
  }
}

function landFish() {
  const { fish, kg } = G.fight;
  const value = fishValue(fish, kg, tackle().netBonus);
  const entry = G.log.get(fish.id);
  const isNew = !entry;
  G.log.set(fish.id, { count: (entry?.count || 0) + 1, bestKg: Math.max(entry?.bestKg || 0, kg) });
  G.coins += value; G.earnedToday += value; G.lifetimeEarned += value;
  const record = { fish, kg, value };
  G.catchesToday.push(record);
  if (!G.bestToday || value > G.bestToday.value) G.bestToday = record;
  G.caughtCard = { ...record, isNew, t: 0 };
  G.phase = 'caught'; G.fight = null;
  splash(DOCK_X + 30, WATER_Y, 40);
  burst(DOCK_X + 40, WATER_Y - 90, RARITY[fish.rarity].color, fish.rarity >= 3 ? 90 : 42);
  sfx.catchJingle(fish.rarity); sfx.coin();
  say(`Caught a ${fish.name}, ${kg.toFixed(2)} kilograms, worth ${value} coins.`);
  newRing();
}

function loseFish(reason) {
  toast(reason, 2.4);
  G.phase = 'idle'; G.fight = null; G.wait = null;
  newRing();
}

// ---- particles ----
function splash(x, y, n) {
  for (let i = 0; i < n; i++)
    G.particles.push({ x, y, vx: rr(-90, 90), vy: rr(-260, -60), life: rr(.35, .8), t: 0, r: rr(1.5, 3.6), color: '#dff3ff', grav: 700 });
  G.ripples.push({ x, y, r: 6, t: 0 });
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, sp = rr(40, 320);
    G.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90, life: rr(.6, 1.4), t: 0, r: rr(2, 4.5), color, grav: 260 });
  }
}

// ---- simulation ----
function initAmbient() {
  G.clouds = Array.from({ length: 7 }, () => ({ x: rr(0, W), y: rr(36, 190), s: rr(.6, 1.5), v: rr(4, 11) }));
  G.birds = Array.from({ length: 5 }, () => ({ x: rr(0, W), y: rr(60, 200), v: rr(18, 34), ph: rr(0, 6) }));
  G.ambientFish = Array.from({ length: 9 }, (_, i) => {
    const sp = SPECIES[(rand() * SPECIES.length) | 0];
    return { sp, x: rr(360, 1240), depth: sp.depth, dir: rand() < .5 ? -1 : 1, v: rr(14, 38), ph: rr(0, 6), scale: rr(.45, .8), seed: i };
  });
  G.bubbles = Array.from({ length: 26 }, () => ({ x: rr(340, 1260), y: rr(WATER_Y + 30, H - 16), r: rr(1.2, 3.4), v: rr(9, 26) }));
}

function update(dt) {
  G.t += dt;
  G.shake = Math.max(0, G.shake - dt * 14);
  G.flash = Math.max(0, G.flash - dt * 2);
  if (G.messageT > 0) G.messageT -= dt;
  for (const c of G.clouds) { c.x += c.v * dt; if (c.x > W + 180) c.x = -180; }
  for (const b of G.birds) { b.x += b.v * dt; if (b.x > W + 40) { b.x = -40; b.y = rr(50, 210); } }
  for (const b of G.bubbles) { b.y -= b.v * dt; b.x += Math.sin(G.t * 2 + b.y * .05) * 6 * dt; if (b.y < WATER_Y + 8) { b.y = H - 14; b.x = rr(340, 1260); } }
  for (const f of G.ambientFish) {
    f.x += f.dir * f.v * dt;
    if (f.x < 350) f.dir = 1; if (f.x > 1250) f.dir = -1;
  }
  G.particles = G.particles.filter(p => (p.t += dt) < p.life);
  for (const p of G.particles) { p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
  G.ripples = G.ripples.filter(r => (r.t += dt) < 1.6);
  if (G.screen !== 'play' || G.paused || G.panel) return;

  // The day clock runs except while admiring a catch.
  if (G.phase !== 'caught') G.dayT += dt / DAY_SECONDS;
  if (G.dayT >= 1) { endDay(); return; }

  const tk = tackle();
  if (G.phase === 'charging') {
    G.power += G.powerDir * dt * 0.85;
    if (G.power >= 1) { G.power = 1; G.powerDir = -1; }
    if (G.power <= 0) { G.power = 0; G.powerDir = 1; }
  } else if (G.phase === 'flying') {
    const b = G.bobber;
    b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.y >= WATER_Y && b.vy > 0) landBobber();
  } else if (G.phase === 'waiting' && G.wait) {
    const w = G.wait; w.t += dt;
    while (w.nibbled < w.nibbles.length && w.t >= w.nibbles[w.nibbled]) {
      w.nibbled++; sfx.nibble();
      G.ripples.push({ x: G.bobber.x, y: WATER_Y, r: 4, t: 0 });
    }
    if (w.t >= w.biteAt) {
      G.phase = 'bite'; w.t = 0;
      splash(G.bobber.x, WATER_Y, 22); G.shake = 4; G.flash = 0.35;
      sfx.bite(); say('A fish is biting — strike now!');
    }
  } else if (G.phase === 'bite' && G.wait) {
    G.wait.t += dt;
    if (G.wait.t > tk.biteWindow) { sfx.escape(); loseFish('It spat the hook and vanished…'); }
  } else if (G.phase === 'reeling' && G.fight) {
    updateFight(dt, tk);
  } else if (G.phase === 'caught' && G.caughtCard) {
    G.caughtCard.t += dt;
  }
}

function updateFight(dt, tk) {
  const f = G.fight;
  // Surge cycle: calm -> telegraph (fish shakes, "!") -> surge (hard pull).
  f.surgeT -= dt;
  if (f.telegraph > 0) {
    f.telegraph -= dt;
    if (f.telegraph <= 0) { f.surge = rr(.7, 1.25); sfx.surge(); splash(f.x, WATER_Y, 18); }
  } else if (f.surge > 0) {
    f.surge -= dt;
  } else if (f.surgeT <= 0) {
    f.telegraph = 0.55; f.surgeT = rr(2.0, 3.4) - f.fish.fight * 0.9;
  }
  const pulling = f.surge > 0 ? 1 : 0;
  if (G.holding) {
    f.dist -= (46 + 58 * tk.reelSpeed) * dt * (pulling ? 0.35 : 1);
    f.tension += dt * (0.34 + f.fish.fight * 0.34 + pulling * 0.75);
    f.reelTickT -= dt;
    if (f.reelTickT <= 0) { f.reelTickT = 0.09; sfx.reelTick(); }
  } else {
    f.tension -= dt * 0.55;
    f.dist += dt * (7 + f.fish.fight * 16 + pulling * 34);   // it wins line back
  }
  f.tension = clamp(f.tension, 0, 1.15);
  f.dist = clamp(f.dist, 0, f.maxDist + 160);
  // Strain: time spent pinned at max tension snaps the line.
  if (f.tension >= 1) { f.strain += dt; if (f.strain > tk.strainLimit) { sfx.snap(); loseFish('The line snapped! Ease off during surges.'); return; } }
  else f.strain = Math.max(0, f.strain - dt * 1.6);
  // Slack: a loose line lets the hook fall out.
  if (f.tension < 0.07) { f.slack += dt; if (f.slack > 1.6) { sfx.escape(); loseFish('Too much slack — the hook slipped free.'); return; } }
  else f.slack = Math.max(0, f.slack - dt * 2);
  // Fish position: drawn toward the dock, rising as it tires.
  const prog = 1 - f.dist / f.maxDist;
  f.x = DOCK_X + 26 + f.dist;
  f.y = lerp(WATER_Y + 46 + f.fish.depth * 185, WATER_Y + 26, prog * prog)
      + Math.sin(G.t * (3 + f.fish.fight * 4)) * (pulling ? 13 : 6);
  if (prog > 0.72 && rand() < dt * 0.55) { f.jump = 1; splash(f.x, WATER_Y, 20); }
  if (f.jump > 0) f.jump = Math.max(0, f.jump - dt * 1.7);
  if (rand() < dt * 6) G.bubbles.push({ x: f.x + rr(-16, 16), y: f.y, r: rr(1.4, 3), v: rr(16, 30) });
  if (f.dist <= 4) landFish();
}

function endDay() {
  G.screen = 'dayend'; G.phase = 'idle'; G.fight = null; G.wait = null;
  if (G.earnedToday >= G.goal) sfx.fanfare();
  say(`Day ${G.day} over. Earned ${G.earnedToday} of ${G.goal} coins.`);
}

// ---- input: mouse and keyboard do the same things ----
function pressAction() {
  ensureAudio(); startAmbient();
  if (G.screen === 'title') { startDay(1); return; }
  if (G.screen === 'dayend') { startDay(G.day + 1); return; }
  if (G.panel) return;
  if (G.phase === 'idle') beginCharge();
  else if (G.phase === 'waiting' || G.phase === 'bite') strike();
  else if (G.phase === 'caught' && G.caughtCard.t > 0.45) { G.phase = 'idle'; G.caughtCard = null; }
}
function releaseAction() {
  if (G.screen !== 'play' || G.panel) return;
  if (G.phase === 'charging') releaseCast();
}

canvas.addEventListener('pointerdown', e => {
  const p = toGame(e); G.mouse = p;
  if (handleClick(p.x, p.y)) return;
  G.holding = true; pressAction();
});
window.addEventListener('pointerup', () => { G.holding = false; releaseAction(); });
canvas.addEventListener('pointermove', e => { G.mouse = toGame(e); });

function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}

window.addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter') { e.preventDefault(); G.holding = true; pressAction(); }
  else if (k === 'l') togglePanel('log');
  else if (k === 'b') togglePanel('shop');
  else if (k === 'h') togglePanel('help');
  else if (k === 'p') { G.paused = !G.paused; toast(G.paused ? 'Paused' : 'Resumed', 1); }
  else if (k === 'm') { ensureAudio(); toast(toggleMute() ? 'Sound off' : 'Sound on', 1); }
  else if (k === 'escape') { G.panel = null; G.paused = false; }
  else if (['1', '2', '3'].includes(k)) switchSpot(Number(k) - 1);
  else if (G.panel === 'shop' && ['4', '5', '6', '7', '8', '9'].includes(k)) buyItem(Number(k) - 4);
});
window.addEventListener('keyup', e => {
  if (e.key === ' ' || e.key === 'Enter') { G.holding = false; releaseAction(); }
});

function togglePanel(name) {
  if (G.screen !== 'play') return;
  G.panel = G.panel === name ? null : name;
  ensureAudio();
}
function switchSpot(i) {
  if (G.phase !== 'idle' && G.phase !== 'charging') { toast('Finish this cast first!', 1.4); return; }
  if (G.lifetimeEarned < SPOTS[i].unlock) {
    toast(`${SPOTS[i].name} unlocks at ${SPOTS[i].unlock} lifetime coins (you: ${G.lifetimeEarned})`, 2.4);
    sfx.denied(); return;
  }
  G.spot = i; G.phase = 'idle'; newRing();
  toast(`${SPOTS[i].name} — ${SPOTS[i].tag}`, 2);
}
function buyItem(i) {
  const item = SHOP[i];
  if (!item || G.owned.has(item.id)) return;
  if (G.coins < item.price) { toast('Not enough coins yet.', 1.6); sfx.denied(); return; }
  G.coins -= item.price; G.owned.add(item.id);
  toast(`Bought ${item.name}!`, 2); sfx.buy();
}

// Clickable regions, rebuilt each frame by the renderer.
let clickZones = [];
function handleClick(x, y) {
  for (const z of clickZones) {
    if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) { z.fn(); return true; }
  }
  return false;
}

// ---- rendering ----
function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
function mix(a, b, t) {
  const A = hexRgb(a), B = hexRgb(b);
  return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], t))).join(',')})`;
}
// Sky keyframes across the day: dawn, morning, noon, afternoon, dusk.
const SKY = [
  { top:'#3d4a7d', mid:'#e88ca0', low:'#ffc98a', sun:'#ffd9a0' },
  { top:'#4a90c4', mid:'#9fd3e8', low:'#e8f4e4', sun:'#fff3c4' },
  { top:'#2f7fc9', mid:'#8fd0f2', low:'#dff6ef', sun:'#fffbe8' },
  { top:'#4a7ab5', mid:'#a8c8e0', low:'#f7e3b0', sun:'#ffe9a8' },
  { top:'#2c2a55', mid:'#b5526e', low:'#ff9a5c', sun:'#ffab63' },
];
function skyAt(t) {
  const x = clamp(t, 0, 0.999) * (SKY.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = SKY[i], b = SKY[Math.min(i + 1, SKY.length - 1)];
  return { top: mix(a.top, b.top, f), mid: mix(a.mid, b.mid, f), low: mix(a.low, b.low, f), sun: mix(a.sun, b.sun, f) };
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, { size = 18, color = '#fff', align = 'left', weight = 600, font = 'system-ui, sans-serif', shadow = true } = {}) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (shadow) { ctx.fillStyle = 'rgba(6,20,36,.55)'; ctx.fillText(str, x + 2, y + 2); }
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawScene() {
  const spot = SPOTS[G.spot];
  const dayT = G.screen === 'title' ? 0.86 : clamp(G.dayT + spot.skyShift * 0.3, 0, 1);
  const sky = skyAt(dayT);
  // Sky
  const g = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  g.addColorStop(0, sky.top); g.addColorStop(0.62, sky.mid); g.addColorStop(1, sky.low);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, WATER_Y + 2);
  // Sun on its arc, with a halo
  const sunX = lerp(180, 1120, dayT), sunY = WATER_Y - 60 - Math.sin(dayT * Math.PI) * 235;
  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 150);
  halo.addColorStop(0, sky.sun); halo.addColorStop(0.25, 'rgba(255,220,150,.45)'); halo.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = halo; ctx.fillRect(sunX - 160, sunY - 160, 320, 320);
  ctx.fillStyle = sky.sun;
  ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, Math.PI * 2); ctx.fill();
  // Clouds
  ctx.fillStyle = 'rgba(255,255,255,.82)';
  for (const c of G.clouds) {
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 58 * c.s, 17 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x - 34 * c.s, c.y + 6 * c.s, 36 * c.s, 13 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x + 38 * c.s, c.y + 5 * c.s, 40 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Birds
  ctx.strokeStyle = 'rgba(30,45,70,.75)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  for (const b of G.birds) {
    const flap = Math.sin(G.t * 7 + b.ph) * 5;
    ctx.beginPath();
    ctx.moveTo(b.x - 11, b.y + flap); ctx.quadraticCurveTo(b.x - 4, b.y - 4, b.x, b.y);
    ctx.quadraticCurveTo(b.x + 4, b.y - 4, b.x + 11, b.y + flap);
    ctx.stroke();
  }
  // Layered hills
  hillLayer(spot.hillFar, WATER_Y - 88, 46, 0.004, 1.7);
  hillLayer(spot.hill, WATER_Y - 34, 34, 0.006, 4.2);
  // Pine silhouettes on the near hill
  ctx.fillStyle = spot.hill;
  for (let i = 0; i < 16; i++) {
    const x = 360 + i * 62 + Math.sin(i * 7.3) * 16;
    const baseY = WATER_Y - 30 + Math.sin(x * 0.006 + 4.2) * 20;
    pine(x, baseY, 34 + (i % 4) * 9);
  }
  drawWater(spot, sky);
  drawDock(spot);
  drawAngler();
}

function hillLayer(color, baseY, amp, freq, phase) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, WATER_Y + 2);
  for (let x = 0; x <= W; x += 16)
    ctx.lineTo(x, baseY + Math.sin(x * freq + phase) * amp * 0.55 + Math.sin(x * freq * 2.7 + phase * 2) * amp * 0.3);
  ctx.lineTo(W, WATER_Y + 2); ctx.closePath(); ctx.fill();
}
function pine(x, baseY, h) {
  ctx.beginPath();
  ctx.moveTo(x, baseY - h); ctx.lineTo(x - h * 0.3, baseY); ctx.lineTo(x + h * 0.3, baseY);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(x - 2, baseY - 4, 4, 8);
}

function drawWater(spot, sky) {
  // Underwater body
  const g = ctx.createLinearGradient(0, WATER_Y, 0, H);
  g.addColorStop(0, spot.waterTop); g.addColorStop(0.45, mix(spot.waterTop, spot.waterDeep, 0.55));
  g.addColorStop(1, spot.waterDeep);
  ctx.fillStyle = g; ctx.fillRect(0, WATER_Y, W, H - WATER_Y);
  // Sun glitter path on the surface
  const dayT = clamp(G.dayT, 0, 1);
  const sunX = lerp(180, 1120, G.screen === 'title' ? 0.86 : dayT);
  ctx.save();
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 46; i++) {
    const y = WATER_Y + 4 + i * 3.4;
    const wob = Math.sin(G.t * 2.2 + i * 1.7) * (10 + i * 1.6);
    const len = 26 + ((i * 37) % 60);
    ctx.fillStyle = i % 3 ? 'rgba(255,235,190,.5)' : 'rgba(255,255,255,.65)';
    ctx.fillRect(sunX + wob - len / 2, y, len, 2.2);
  }
  ctx.restore();
  // Light rays slanting down
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    const x = 430 + i * 150 + Math.sin(G.t * 0.35 + i * 2.1) * 26;
    const grad = ctx.createLinearGradient(x, WATER_Y, x - 90, H);
    grad.addColorStop(0, 'rgba(190,235,255,.13)'); grad.addColorStop(1, 'rgba(190,235,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, WATER_Y); ctx.lineTo(x + 54, WATER_Y); ctx.lineTo(x - 30, H); ctx.lineTo(x - 120, H);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // Sandy floor, rocks, weeds
  ctx.fillStyle = mix(spot.waterDeep, '#c9b183', 0.35);
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 32) ctx.lineTo(x, H - 26 + Math.sin(x * 0.011 + 2) * 9);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 9; i++) {
    const x = 400 + i * 104 + Math.sin(i * 9.1) * 22;
    ctx.fillStyle = 'rgba(40,60,80,.55)';
    ctx.beginPath(); ctx.ellipse(x, H - 30, 30 + (i % 3) * 12, 13, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(46,140,96,.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const x = 356 + i * 43 + Math.sin(i * 5.7) * 12;
    const hgt = 52 + (i % 5) * 17;
    const sway = Math.sin(G.t * 1.3 + i * 1.9) * 9;
    ctx.beginPath(); ctx.moveTo(x, H - 22);
    ctx.quadraticCurveTo(x + sway * 0.4, H - 22 - hgt * 0.6, x + sway, H - 22 - hgt);
    ctx.stroke();
  }
  // Ambient fish silhouettes, then the hooked/waiting fish above them
  for (const f of G.ambientFish) {
    const y = WATER_Y + 52 + f.depth * 205 + Math.sin(G.t * 1.6 + f.ph) * 7;
    drawFish(f.sp, f.x, y, 54 * f.scale, f.dir, Math.sin(G.t * 6 + f.ph) * 0.35, 0.5);
  }
  // Bubbles
  ctx.strokeStyle = 'rgba(220,245,255,.55)'; ctx.lineWidth = 1.2;
  for (const b of G.bubbles) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke(); }
  // Surface wave line
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 14) {
    const y = WATER_Y + Math.sin(x * 0.045 + G.t * 2.6) * 2.4 + Math.sin(x * 0.013 - G.t * 1.4) * 1.8;
    x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
  // Feeding ring
  if (G.screen === 'play' && (G.phase === 'idle' || G.phase === 'charging')) {
    const pulse = 1 + Math.sin(G.t * 3.2) * 0.06;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,214,110,.95)'; ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]); ctx.lineDashOffset = -G.t * 26;
    ctx.beginPath(); ctx.ellipse(G.ring.x, WATER_Y + 5, G.ring.r * pulse, 13 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,214,110,.14)';
    ctx.beginPath(); ctx.ellipse(G.ring.x, WATER_Y + 5, G.ring.r * pulse, 13 * pulse, 0, 0, Math.PI * 2); ctx.fill();
    text('feeding ring', G.ring.x, WATER_Y - 26, { size: 14, color: '#ffe1a0', align: 'center' });
    ctx.restore();
  }
  // Ripples
  for (const r of G.ripples) {
    ctx.strokeStyle = `rgba(230,250,255,${0.55 * (1 - r.t / 1.6)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y + 3, 8 + r.t * 64, 3 + r.t * 13, 0, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawDock(spot) {
  const y = WATER_Y - 14;
  // Posts going into the water
  ctx.fillStyle = mix(spot.dock, '#1c2f42', 0.45);
  for (const x of [36, 128, 222, 300]) ctx.fillRect(x, y, 15, 118);
  // Planks
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = mix(spot.dock, i % 2 ? '#000000' : '#ffffff', 0.09);
    ctx.fillRect(i * 37, y - 12, 34, 15);
  }
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(0, y + 3, DOCK_X + 14, 5);
  // Lantern posts — the bay's namesake, lit brighter as dusk falls
  for (const x of [58, 292]) {
    ctx.fillStyle = '#4a3421'; ctx.fillRect(x, y - 104, 7, 94);
    ctx.fillRect(x - 9, y - 112, 25, 7);
    const glow = 0.35 + clamp(G.dayT, 0, 1) * 0.65;
    const grad = ctx.createRadialGradient(x + 3, y - 88, 2, x + 3, y - 88, 62);
    grad.addColorStop(0, `rgba(255,196,96,${0.75 * glow})`); grad.addColorStop(1, 'rgba(255,196,96,0)');
    ctx.fillStyle = grad; ctx.fillRect(x - 60, y - 152, 128, 128);
    ctx.fillStyle = '#ffca6a'; roundRect(x - 6, y - 100, 19, 25, 5); ctx.fill();
    ctx.strokeStyle = '#5a3d22'; ctx.lineWidth = 2; roundRect(x - 6, y - 100, 19, 25, 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 6, y - 88); ctx.lineTo(x + 13, y - 88); ctx.stroke();
  }
  // Bucket of the day's catch + a coiled rope
  ctx.fillStyle = '#8c4a2f';
  ctx.beginPath(); ctx.moveTo(148, y - 12); ctx.lineTo(156, y - 44); ctx.lineTo(190, y - 44); ctx.lineTo(198, y - 12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a85c38'; ctx.fillRect(154, y - 48, 38, 7);
  if (G.catchesToday.length) {
    const last = G.catchesToday[G.catchesToday.length - 1];
    drawFish(last.fish, 173, y - 52, 40, 1, Math.sin(G.t * 9) * 0.4, 1);
  }
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(96, y - 16, 22, 7, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(96, y - 20, 15, 5, 0, 0, Math.PI * 2); ctx.stroke();
}

function drawAngler() {
  const { x, y } = ANGLER;
  const bob = Math.sin(G.t * 1.8) * 1.6;
  const lean = G.phase === 'reeling' ? G.fight.tension * 9 : G.phase === 'charging' ? -G.power * 7 : 0;
  ctx.save(); ctx.translate(x + lean, y + bob);
  // Legs + boots
  ctx.strokeStyle = '#33455e'; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4, -34); ctx.lineTo(-9, 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(7, -34); ctx.lineTo(15, 22); ctx.stroke();
  ctx.fillStyle = '#5a3d22';
  ctx.fillRect(-19, 20, 19, 8); ctx.fillRect(7, 20, 19, 8);
  // Coat
  ctx.fillStyle = '#d96f4e';
  ctx.beginPath();
  ctx.moveTo(-17, -86); ctx.quadraticCurveTo(2, -96, 19, -84);
  ctx.lineTo(23, -30); ctx.quadraticCurveTo(2, -22, -20, -30);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#b8552f'; ctx.fillRect(-19, -44, 41, 7);
  // Scarf
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath(); ctx.ellipse(2, -88, 15, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-12, -86); ctx.quadraticCurveTo(-26 - Math.sin(G.t * 3) * 4, -66, -18, -52);
  ctx.lineTo(-7, -58); ctx.quadraticCurveTo(-10, -72, -6, -84); ctx.closePath(); ctx.fill();
  // Head + hat
  ctx.fillStyle = '#f2c49b';
  ctx.beginPath(); ctx.arc(4, -104, 15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2e2a26';
  ctx.beginPath(); ctx.arc(11, -106, 2.2, 0, Math.PI * 2); ctx.fill();   // eye
  ctx.strokeStyle = '#b97a4e'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(9, -97, 5, 0.15 * Math.PI, 0.75 * Math.PI); ctx.stroke();
  ctx.fillStyle = '#3f6b52';
  ctx.beginPath(); ctx.ellipse(3, -116, 25, 6.5, -0.06, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(3, -117, 14, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#f2c14e'; ctx.fillRect(-11, -121, 28, 5);
  // Arms to the rod grip
  const grip = { x: 44, y: -62 };
  ctx.strokeStyle = '#d96f4e'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(12, -80); ctx.quadraticCurveTo(30, -66, grip.x, grip.y); ctx.stroke();
  ctx.strokeStyle = '#c25f3d';
  ctx.beginPath(); ctx.moveTo(8, -74); ctx.quadraticCurveTo(24, -54, grip.x - 12, grip.y + 9); ctx.stroke();
  ctx.fillStyle = '#f2c49b';
  ctx.beginPath(); ctx.arc(grip.x, grip.y, 6, 0, Math.PI * 2); ctx.fill();
  // Rod, bending under load
  const tip = rodTip();
  const localTip = { x: tip.x - (x + lean), y: tip.y - (y + bob) };
  const bend = G.phase === 'reeling' ? G.fight.tension : G.phase === 'charging' ? G.power * 0.5 : 0.08;
  ctx.strokeStyle = G.owned.has('rod3') ? '#2b2f3a' : G.owned.has('rod2') ? '#8a6b3a' : '#6b4a2a';
  ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.moveTo(grip.x - 16, grip.y + 12);
  ctx.quadraticCurveTo(lerp(grip.x, localTip.x, 0.55), lerp(grip.y, localTip.y, 0.55) - 16 + bend * 30, localTip.x, localTip.y);
  ctx.stroke();
  // Reel
  ctx.fillStyle = '#c8ccd4';
  ctx.beginPath(); ctx.arc(grip.x - 4, grip.y + 13, 8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#7a7f8c'; ctx.lineWidth = 2;
  const spin = G.phase === 'reeling' && G.holding ? G.t * 22 : 0.6;
  ctx.beginPath(); ctx.moveTo(grip.x - 4, grip.y + 13);
  ctx.lineTo(grip.x - 4 + Math.cos(spin) * 11, grip.y + 13 + Math.sin(spin) * 11); ctx.stroke();
  ctx.restore();
}

// ---- drawing a fish: one painter, twelve personalities ----
function drawFish(sp, x, y, len, dir, wag, alpha = 1) {
  const hgt = len * (sp.pattern === 'eel' ? 0.2 : 0.42);
  ctx.save();
  ctx.translate(x, y); ctx.scale(dir, 1); ctx.globalAlpha = alpha;
  ctx.rotate(Math.sin(wag) * 0.05);
  const tailWag = Math.sin(wag * 2.2) * len * 0.09;
  // Tail fin
  ctx.fillStyle = sp.fin;
  ctx.beginPath();
  ctx.moveTo(-len * 0.42, 0);
  ctx.quadraticCurveTo(-len * 0.66, -hgt * 0.85 + tailWag, -len * 0.62, tailWag * 0.4);
  ctx.quadraticCurveTo(-len * 0.66, hgt * 0.85 + tailWag, -len * 0.42, 0);
  ctx.fill();
  // Body: a plump teardrop, nose to the right
  const bodyGrad = ctx.createLinearGradient(0, -hgt / 2, 0, hgt / 2);
  bodyGrad.addColorStop(0, sp.body); bodyGrad.addColorStop(0.62, sp.body); bodyGrad.addColorStop(1, sp.belly);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(len * 0.52, 0);
  ctx.quadraticCurveTo(len * 0.28, -hgt * 0.62, -len * 0.12, -hgt * 0.5);
  ctx.quadraticCurveTo(-len * 0.48, -hgt * 0.34, -len * 0.46, 0);
  ctx.quadraticCurveTo(-len * 0.48, hgt * 0.34, -len * 0.12, hgt * 0.5);
  ctx.quadraticCurveTo(len * 0.28, hgt * 0.62, len * 0.52, 0);
  ctx.fill();
  // Dorsal + pectoral fins
  ctx.fillStyle = sp.fin;
  ctx.beginPath();
  ctx.moveTo(-len * 0.18, -hgt * 0.46);
  ctx.quadraticCurveTo(len * 0.02, -hgt * 0.95, len * 0.2, -hgt * 0.42);
  ctx.quadraticCurveTo(0, -hgt * 0.34, -len * 0.18, -hgt * 0.46);
  ctx.fill();
  ctx.save(); ctx.translate(len * 0.14, hgt * 0.18); ctx.rotate(0.7 + Math.sin(wag * 2.2) * 0.25);
  ctx.beginPath(); ctx.ellipse(0, hgt * 0.22, len * 0.07, hgt * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Patterns, clipped to the body
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(len * 0.52, 0);
  ctx.quadraticCurveTo(len * 0.28, -hgt * 0.62, -len * 0.12, -hgt * 0.5);
  ctx.quadraticCurveTo(-len * 0.48, -hgt * 0.34, -len * 0.46, 0);
  ctx.quadraticCurveTo(-len * 0.48, hgt * 0.34, -len * 0.12, hgt * 0.5);
  ctx.quadraticCurveTo(len * 0.28, hgt * 0.62, len * 0.52, 0);
  ctx.clip();
  if (sp.pattern === 'bars') {
    ctx.fillStyle = 'rgba(90,40,20,.45)';
    for (let i = 0; i < 4; i++) ctx.fillRect(-len * 0.3 + i * len * 0.17, -hgt / 2, len * 0.07, hgt);
  } else if (sp.pattern === 'spots') {
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (let i = 0; i < 9; i++) {
      const sx = -len * 0.36 + (i % 5) * len * 0.17, sy = (i % 3 - 1) * hgt * 0.24;
      ctx.beginPath(); ctx.arc(sx, sy, len * 0.035, 0, Math.PI * 2); ctx.fill();
    }
  } else if (sp.pattern === 'patches') {
    ctx.fillStyle = sp.fin;
    for (const [px, py, pr] of [[-0.22, -0.16, 0.16], [0.08, 0.12, 0.2], [0.3, -0.2, 0.12]]) {
      ctx.beginPath(); ctx.ellipse(len * px, hgt * py, len * pr, hgt * pr * 1.5, 0.4, 0, Math.PI * 2); ctx.fill();
    }
  } else if (sp.pattern === 'armor') {
    ctx.strokeStyle = 'rgba(40,45,55,.5)'; ctx.lineWidth = Math.max(1.4, len * 0.02);
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(-len * 0.34 + i * len * 0.16, -hgt * 0.5);
      ctx.quadraticCurveTo(-len * 0.26 + i * len * 0.16, 0, -len * 0.34 + i * len * 0.16, hgt * 0.5);
      ctx.stroke();
    }
  } else if (sp.pattern === 'glow' || sp.pattern === 'crown') {
    ctx.fillStyle = sp.pattern === 'crown' ? '#fff3c4' : '#aee6ff';
    for (let i = 0; i < 6; i++) {
      const gx = -len * 0.36 + i * len * 0.15;
      const grad = ctx.createRadialGradient(gx, hgt * 0.16, 0, gx, hgt * 0.16, len * 0.09);
      grad.addColorStop(0, 'rgba(255,240,180,.95)'); grad.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(gx, hgt * 0.16, len * 0.09, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Gill curve + scale sheen
  ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = Math.max(1.2, len * 0.018);
  ctx.beginPath(); ctx.arc(len * 0.3, 0, hgt * 0.42, -1.15, 1.15); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.beginPath(); ctx.ellipse(len * 0.05, -hgt * 0.3, len * 0.3, hgt * 0.13, -0.12, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Whiskers / crown / lantern lure
  if (sp.pattern === 'whiskers') {
    ctx.strokeStyle = sp.belly; ctx.lineWidth = Math.max(1.4, len * 0.022); ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(len * 0.48, hgt * 0.1 * s);
      ctx.quadraticCurveTo(len * 0.72, hgt * 0.34 * s, len * 0.62, hgt * 0.62 * s); ctx.stroke();
    }
  }
  if (sp.pattern === 'crown') {
    ctx.fillStyle = '#ffd94d'; ctx.strokeStyle = '#c98a1e'; ctx.lineWidth = 1.6;
    const cx = len * 0.3, cy = -hgt * 0.52, cw = len * 0.3, ch = len * 0.2;
    ctx.beginPath();
    ctx.moveTo(cx - cw / 2, cy); ctx.lineTo(cx - cw / 2, cy - ch * 0.7); ctx.lineTo(cx - cw / 6, cy - ch * 0.3);
    ctx.lineTo(cx, cy - ch); ctx.lineTo(cx + cw / 6, cy - ch * 0.3); ctx.lineTo(cx + cw / 2, cy - ch * 0.7);
    ctx.lineTo(cx + cw / 2, cy); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  if (sp.pattern === 'glow') {
    ctx.strokeStyle = sp.belly; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(len * 0.42, -hgt * 0.3);
    ctx.quadraticCurveTo(len * 0.62, -hgt * 0.85, len * 0.78, -hgt * 0.7); ctx.stroke();
    const grad = ctx.createRadialGradient(len * 0.78, -hgt * 0.68, 0, len * 0.78, -hgt * 0.68, len * 0.22);
    grad.addColorStop(0, 'rgba(190,240,255,.95)'); grad.addColorStop(1, 'rgba(190,240,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(len * 0.78, -hgt * 0.68, len * 0.22, 0, Math.PI * 2); ctx.fill();
  }
  // Eye + mouth
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(len * 0.36, -hgt * 0.14, Math.max(2.4, len * 0.055), 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#16222e';
  ctx.beginPath(); ctx.arc(len * 0.375, -hgt * 0.14, Math.max(1.3, len * 0.03), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(20,30,40,.55)'; ctx.lineWidth = Math.max(1.2, len * 0.016);
  ctx.beginPath(); ctx.arc(len * 0.5, hgt * 0.05, len * 0.05, 0.4, 2.2); ctx.stroke();
  ctx.restore();
}

// ---- line, bobber, hooked fish ----
function drawTackle() {
  if (G.screen !== 'play') return;
  const tip = rodTip();
  ctx.lineCap = 'round';
  if (G.phase === 'idle' || G.phase === 'charging') {
    // Line dangles from the tip; while charging, show the predicted landing arc.
    const dangle = { x: tip.x + 6 + Math.sin(G.t * 2) * 4, y: tip.y + 92 };
    ctx.strokeStyle = 'rgba(240,248,255,.85)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo(tip.x + 16, tip.y + 52, dangle.x, dangle.y); ctx.stroke();
    drawBobber(dangle.x, dangle.y);
    if (G.phase === 'charging') {
      const targetX = clamp(DOCK_X + 190 + G.power * 720, 430, 1210);
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.setLineDash([3, 9]); ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const x = lerp(tip.x, targetX, t);
        const y = lerp(tip.y, WATER_Y, t) - Math.sin(t * Math.PI) * (120 + G.power * 130);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = Math.abs(targetX - G.ring.x) <= G.ring.r ? '#ffd66e' : 'rgba(255,255,255,.8)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(targetX, WATER_Y + 5, 20, 6, 0, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (G.phase === 'flying') {
    ctx.strokeStyle = 'rgba(240,248,255,.85)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + G.bobber.x) / 2, Math.min(tip.y, G.bobber.y) - 30, G.bobber.x, G.bobber.y);
    ctx.stroke();
    drawBobber(G.bobber.x, G.bobber.y);
  } else if (G.phase === 'waiting' || G.phase === 'bite') {
    const dip = G.phase === 'bite' ? 13 : Math.sin(G.t * 2.4) * 2.5
      + (G.wait && G.wait.nibbled && G.t % 1 < 0.12 ? 5 : 0);
    const bx = G.bobber.x, by = WATER_Y + dip;
    ctx.strokeStyle = 'rgba(240,248,255,.9)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + bx) / 2, Math.max(tip.y, WATER_Y) - 46, bx, by - 8);
    ctx.stroke();
    drawBobber(bx, by);
    // The interested fish circling below, closing in as the bite nears.
    if (G.wait) {
      const near = clamp(G.wait.t / Math.max(0.01, G.wait.biteAt), 0, 1);
      const orbit = lerp(150, 34, near);
      const fx = bx + Math.cos(G.t * 1.1) * orbit;
      const fy = WATER_Y + 44 + G.wait.fish.depth * 150 + Math.sin(G.t * 1.7) * 8;
      drawFish(G.wait.fish, fx, fy, 66 + G.wait.fish.rarity * 9, Math.cos(G.t * 1.1) > 0 ? -1 : 1, G.t * 5, 0.82);
      // Hook + bait under the bobber
      ctx.strokeStyle = 'rgba(240,248,255,.65)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(bx, by + 6); ctx.lineTo(bx, fy - 26); ctx.stroke();
      ctx.fillStyle = '#e8b04b';
      ctx.beginPath(); ctx.arc(bx, fy - 22, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    if (G.phase === 'bite') {
      const pop = 1 + Math.sin(G.t * 18) * 0.14;
      ctx.save(); ctx.translate(bx, WATER_Y - 66); ctx.scale(pop, pop);
      ctx.fillStyle = '#ffcf4d';
      ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c98a1e'; ctx.lineWidth = 3; ctx.stroke();
      text('!', 0, 2, { size: 40, color: '#7a4a00', align: 'center', weight: 900, shadow: false });
      ctx.restore();
      text('STRIKE!  (Space / click)', bx, WATER_Y - 112, { size: 25, color: '#ffe9a8', align: 'center', weight: 900 });
    }
  } else if (G.phase === 'reeling' && G.fight) {
    const f = G.fight;
    const jumpY = f.jump > 0 ? Math.sin(f.jump * Math.PI) * -86 : 0;
    const fx = f.x, fy = f.y + jumpY;
    // Taut line, colour shifting with tension
    ctx.strokeStyle = f.tension > 0.92 ? '#ff7a6e' : f.tension > tackle().safeHigh ? '#ffd66e' : 'rgba(240,248,255,.92)';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    const sag = (1 - f.tension) * 60;
    ctx.quadraticCurveTo((tip.x + fx) / 2, (tip.y + fy) / 2 + sag, fx + 26, fy - 6);
    ctx.stroke();
    const len = 74 + f.fish.rarity * 13 + clamp(f.kg, 0, 8) * 4;
    drawFish(f.fish, fx, fy, len, -1, G.t * (f.surge > 0 ? 13 : 7), 1);
    if (f.telegraph > 0) {
      text('!', fx, fy - 62, { size: 38, color: '#ffb04d', align: 'center', weight: 900 });
      text('it is about to surge…', fx, fy - 92, { size: 16, color: '#ffe1b0', align: 'center' });
    } else if (f.surge > 0) {
      text('SURGE — ease off!', fx, fy - 66, { size: 21, color: '#ff9a7a', align: 'center', weight: 900 });
    }
  }
  // Particles above everything in the scene
  for (const p of G.particles) {
    ctx.globalAlpha = 1 - p.t / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawBobber(x, y) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = '#e84c3d';
  ctx.beginPath(); ctx.arc(0, 0, 9, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#f7f3e8';
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI); ctx.fill();
  ctx.strokeStyle = 'rgba(90,40,30,.6)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffd94d'; ctx.fillRect(-1.6, -17, 3.2, 9);
  ctx.restore();
}

// ---- HUD and panels ----
function panel(x, y, w, h, fill = 'rgba(10,26,44,.88)') {
  ctx.fillStyle = fill; roundRect(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(160,210,240,.35)'; ctx.lineWidth = 1.6; roundRect(x, y, w, h, 16); ctx.stroke();
}
function coinIcon(x, y, r = 11) {
  const grad = ctx.createRadialGradient(x - r * .35, y - r * .35, 1, x, y, r);
  grad.addColorStop(0, '#ffeeb0'); grad.addColorStop(1, '#e8a81e');
  ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#b97e10'; ctx.lineWidth = 1.6; ctx.stroke();
  text('¢', x, y + 1, { size: r * 1.15, color: '#8a5c00', align: 'center', weight: 900, shadow: false });
}
function button(x, y, w, h, label, fn, { active = false, size = 16 } = {}) {
  const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
  ctx.fillStyle = active ? 'rgba(255,196,80,.92)' : hover ? 'rgba(70,130,175,.95)' : 'rgba(16,42,68,.88)';
  roundRect(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = active ? '#c98a1e' : 'rgba(160,210,240,.45)'; ctx.lineWidth = 1.6;
  roundRect(x, y, w, h, 10); ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, { size, color: active ? '#5c3a00' : '#eaf6ff', align: 'center', weight: 750, shadow: false });
  clickZones.push({ x, y, w, h, fn });
}

function drawHUD() {
  if (G.screen !== 'play') return;
  // Top-left: day, clock arc, goal progress
  panel(16, 14, 376, 92);
  text(`Day ${G.day} · ${SPOTS[G.spot].name}`, 34, 36, { size: 20, weight: 850 });
  const clockNames = ['Dawn', 'Morning', 'Midday', 'Afternoon', 'Dusk'];
  const goalT = clamp(G.earnedToday / G.goal, 0, 1);
  text(`${clockNames[clamp(Math.floor(G.dayT * 5), 0, 4)]} · Goal ${G.earnedToday} / ${G.goal} coins`,
    34, 64, { size: 15.5, color: goalT >= 1 ? '#9fe8a8' : '#ffe1a0', weight: 750 });
  // Sun-path progress along the bottom of the panel
  ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(34, 90); ctx.lineTo(374, 90); ctx.stroke();
  ctx.strokeStyle = '#ffc857';
  ctx.beginPath(); ctx.moveTo(34, 90); ctx.lineTo(34 + 340 * clamp(G.dayT, 0, 1), 90); ctx.stroke();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(34 + 340 * clamp(G.dayT, 0, 1), 90, 6, 0, Math.PI * 2); ctx.fill();
  // Top-right: coins, catches, buttons
  panel(W - 356, 14, 340, 86);
  coinIcon(W - 322, 40, 13);
  text(`${G.coins}`, W - 300, 41, { size: 24, weight: 900, color: '#ffe9a8' });
  text(`caught today: ${G.catchesToday.length}`, W - 300, 72, { size: 15, color: '#bcd9ee' });
  const speciesFound = G.log.size;
  text(`log ${speciesFound}/${SPECIES.length}`, W - 150, 72, { size: 15, color: '#bcd9ee' });
  button(W - 196, 24, 78, 34, 'Log (L)', () => togglePanel('log'), { active: G.panel === 'log' });
  button(W - 108, 24, 84, 34, 'Shop (B)', () => togglePanel('shop'), { active: G.panel === 'shop' });
  // Spot tabs, bottom-left above the dock
  SPOTS.forEach((s, i) => {
    const locked = G.lifetimeEarned < s.unlock;
    button(16 + i * 168, H - 52, 158, 38,
      locked ? `🔒 ${s.name}` : `${i + 1} · ${s.name}`,
      () => switchSpot(i), { active: G.spot === i, size: 14.5 });
  });
  text('H help · P pause · M sound', W - 18, H - 32, { size: 14, color: 'rgba(220,240,255,.75)', align: 'right' });

  // Context prompt, bottom centre
  const prompts = {
    idle: 'Hold SPACE or mouse to charge your cast — land in the golden ring!',
    charging: 'Release to cast!',
    flying: '…',
    waiting: 'Wait for the bite… nibbles are fakes. Strike on the !',
    bite: 'STRIKE NOW!',
    reeling: G.holding ? 'Reeling… watch the tension!' : 'Hold to reel — keep tension in the green',
    caught: 'Click or press SPACE to cast again',
  };
  if (!G.panel) {
    const p = prompts[G.phase];
    ctx.font = '700 19px system-ui, sans-serif';
    const w = ctx.measureText(p).width + 44;
    panel(W / 2 + 118 - w / 2, H - 58, w, 42, 'rgba(8,22,40,.82)');
    text(p, W / 2 + 118, H - 36, { size: 19, align: 'center', color: G.phase === 'bite' ? '#ffd66e' : '#eaf6ff' });
  }
  // Cast power meter
  if (G.phase === 'charging') {
    const x = W / 2 - 210, y = 128, w = 420;
    panel(x - 14, y - 30, w + 28, 62);
    text('CAST POWER', W / 2, y - 12, { size: 14, align: 'center', color: '#bcd9ee', weight: 800 });
    ctx.fillStyle = 'rgba(255,255,255,.16)'; roundRect(x, y, w, 18, 9); ctx.fill();
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, '#6fd67e'); grad.addColorStop(0.65, '#ffc857'); grad.addColorStop(1, '#ff7a5c');
    ctx.fillStyle = grad; roundRect(x, y, w * G.power, 18, 9); ctx.fill();
    // Golden band = the power that lands in the ring
    const ringPower = clamp(((G.ring.x - DOCK_X) - 190) / 720, 0, 1);
    const bandW = (G.ring.r * 2 / 720) * w;
    ctx.strokeStyle = '#ffd66e'; ctx.lineWidth = 3;
    roundRect(x + ringPower * w - bandW / 2, y - 3, bandW, 24, 8); ctx.stroke();
  }
  // Tension meter while reeling
  if (G.phase === 'reeling' && G.fight) drawTension();
  if (G.messageT > 0 && G.phase !== 'caught') {
    ctx.font = '800 22px system-ui, sans-serif';
    const w = ctx.measureText(G.message).width + 48;
    ctx.globalAlpha = clamp(G.messageT, 0, 1);
    panel(W / 2 - w / 2, 118, w, 46, 'rgba(8,22,40,.85)');
    text(G.message, W / 2, 142, { size: 22, align: 'center', color: '#ffe9a8' });
    ctx.globalAlpha = 1;
  }
  if (G.paused) {
    ctx.fillStyle = 'rgba(4,12,24,.55)'; ctx.fillRect(0, 0, W, H);
    text('Paused', W / 2, H / 2 - 16, { size: 54, align: 'center', weight: 900 });
    text('Press P to resume', W / 2, H / 2 + 34, { size: 20, align: 'center', color: '#bcd9ee' });
  }
}

function drawTension() {
  const f = G.fight, tk = tackle();
  const x = W / 2 - 260, y = 122, w = 520;
  panel(x - 18, y - 38, w + 36, 104);
  text(`${f.fish.name} · ${f.kg.toFixed(2)} kg`, W / 2, y - 18, { size: 19, align: 'center', weight: 850, color: RARITY[f.fish.rarity].color });
  // Tension bar with safe zone
  ctx.fillStyle = 'rgba(255,255,255,.14)'; roundRect(x, y, w, 22, 11); ctx.fill();
  ctx.fillStyle = 'rgba(111,214,126,.5)';
  ctx.fillRect(x + w * 0.14, y, w * (tk.safeHigh - 0.14), 22);
  ctx.fillStyle = 'rgba(255,122,92,.55)';
  ctx.fillRect(x + w * tk.safeHigh, y, w * (1 - tk.safeHigh), 22);
  const tx = x + clamp(f.tension, 0, 1) * w;
  ctx.fillStyle = f.tension >= 1 ? '#ff5545' : f.tension > tk.safeHigh ? '#ffb04d' : '#ffffff';
  roundRect(tx - 5, y - 5, 10, 32, 5); ctx.fill();
  text('slack', x + 26, y + 11, { size: 12.5, align: 'center', color: '#dceeff' });
  text('SAFE', x + w * (0.14 + tk.safeHigh) / 2, y + 11, { size: 13, align: 'center', weight: 850, color: '#dfffe2' });
  text('SNAP!', x + w * (tk.safeHigh + 1) / 2, y + 11, { size: 13, align: 'center', weight: 850, color: '#ffe2da' });
  // Strain / slack warnings
  if (f.strain > 0.15) text(`LINE STRAINING ${(f.strain / tk.strainLimit * 100) | 0}%`, W / 2, y + 42, { size: 16, align: 'center', color: '#ff8a7a', weight: 900 });
  else if (f.slack > 0.15) text('TOO SLACK — REEL!', W / 2, y + 42, { size: 16, align: 'center', color: '#ffd66e', weight: 900 });
  // Distance-to-dock progress
  const prog = clamp(1 - f.dist / f.maxDist, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,.14)'; roundRect(x, y + 52, w, 10, 5); ctx.fill();
  ctx.fillStyle = '#5fb6e8'; roundRect(x, y + 52, w * prog, 10, 5); ctx.fill();
  text('🎣', x + w * prog, y + 57, { size: 15, align: 'center', shadow: false });
}

function drawCaughtCard() {
  if (G.phase !== 'caught' || !G.caughtCard) return;
  const c = G.caughtCard, sp = c.fish, rar = RARITY[sp.rarity];
  const pop = clamp(c.t / 0.35, 0, 1);
  const scale = 0.8 + 0.2 * (1 - Math.pow(1 - pop, 3));
  ctx.save(); ctx.translate(W / 2, 300); ctx.scale(scale, scale);
  panel(-300, -168, 600, 336, 'rgba(9,24,42,.93)');
  ctx.strokeStyle = rar.color; ctx.lineWidth = 3; roundRect(-300, -168, 600, 336, 16); ctx.stroke();
  text(c.isNew ? '★ NEW SPECIES! ★' : 'CAUGHT!', 0, -132, { size: 30, align: 'center', weight: 900, color: rar.color });
  // The fish, big and proud, over a little water disc
  const grad = ctx.createRadialGradient(0, -34, 8, 0, -34, 150);
  grad.addColorStop(0, 'rgba(90,180,220,.5)'); grad.addColorStop(1, 'rgba(90,180,220,0)');
  ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(0, -34, 150, 0, Math.PI * 2); ctx.fill();
  drawFish(sp, 0, -26, 205 + sp.rarity * 12, 1, G.t * 6, 1);
  text(sp.name, 0, 52, { size: 34, align: 'center', weight: 900 });
  text('★'.repeat(rar.stars) + '☆'.repeat(5 - rar.stars) + `  ${rar.name}`, 0, 86, { size: 19, align: 'center', color: rar.color, weight: 800 });
  text(`"${sp.blurb}"`, 0, 114, { size: 16.5, align: 'center', color: '#bcd9ee', font: 'Georgia, serif', weight: 500 });
  coinIcon(-96, 146, 13);
  text(`${c.kg.toFixed(2)} kg   ·   +${c.value} coins   ·   today ${G.earnedToday}/${G.goal}`, 14, 147,
    { size: 21, align: 'center', weight: 850, color: '#ffe9a8' });
  ctx.restore();
}

function drawLogPanel() {
  ctx.fillStyle = 'rgba(4,12,24,.62)'; ctx.fillRect(0, 0, W, H);
  panel(150, 66, W - 300, H - 132, 'rgba(9,24,42,.96)');
  text('📖  Species Log', W / 2, 104, { size: 32, align: 'center', weight: 900 });
  text(`${G.log.size} of ${SPECIES.length} species found · lifetime earnings ${G.lifetimeEarned} coins`,
    W / 2, 136, { size: 16, align: 'center', color: '#bcd9ee' });
  const cols = 3, cw = (W - 360) / cols, ch = 118;
  SPECIES.forEach((sp, i) => {
    const x = 180 + (i % cols) * cw, y = 158 + Math.floor(i / cols) * ch;
    const entry = G.log.get(sp.id);
    ctx.fillStyle = entry ? 'rgba(46,92,130,.5)' : 'rgba(255,255,255,.05)';
    roundRect(x + 6, y + 5, cw - 12, ch - 10, 12); ctx.fill();
    if (entry) {
      drawFish(sp, x + 68, y + 44, 92, 1, G.t * 4 + i, 1);
      text(sp.name, x + 128, y + 30, { size: 17, weight: 850, color: RARITY[sp.rarity].color });
      text('★'.repeat(RARITY[sp.rarity].stars), x + 128, y + 53, { size: 14, color: RARITY[sp.rarity].color });
      text(`×${entry.count} · best ${entry.bestKg.toFixed(2)} kg`, x + 128, y + 76, { size: 14.5, color: '#dceeff' });
    } else {
      drawFish(sp, x + 68, y + 44, 92, 1, 0, 0.16);
      text('???', x + 128, y + 30, { size: 19, weight: 850, color: '#7d94a9' });
      text(RARITY[sp.rarity].name, x + 128, y + 54, { size: 13.5, color: '#7d94a9' });
      text(sp.spots.map(s => SPOTS[s].name.replace(' Dock', '').replace(' Bend', '').replace(' Pier', '')).join(' · '),
        x + 128, y + 76, { size: 13.5, color: '#7d94a9' });
    }
  });
  button(W / 2 - 80, H - 118, 160, 40, 'Close (L)', () => { G.panel = null; });
}

function drawShopPanel() {
  ctx.fillStyle = 'rgba(4,12,24,.62)'; ctx.fillRect(0, 0, W, H);
  panel(240, 66, W - 480, H - 132, 'rgba(9,24,42,.96)');
  text('🛒  Tackle Shop', W / 2, 104, { size: 32, align: 'center', weight: 900 });
  coinIcon(W / 2 - 92, 138, 12);
  text(`${G.coins} coins — better tackle, bigger fish`, W / 2 + 14, 139, { size: 17, align: 'center', color: '#ffe9a8' });
  SHOP.forEach((item, i) => {
    const x = 282, y = 166 + i * 72, w = W - 564;
    const owned = G.owned.has(item.id);
    const afford = G.coins >= item.price;
    ctx.fillStyle = owned ? 'rgba(80,160,100,.22)' : 'rgba(46,92,130,.45)';
    roundRect(x, y, w, 62, 12); ctx.fill();
    text(item.name, x + 22, y + 21, { size: 19, weight: 850, color: owned ? '#9fe8a8' : '#fff' });
    text(item.desc, x + 22, y + 44, { size: 15, color: '#bcd9ee' });
    if (owned) text('OWNED ✓', x + w - 24, y + 31, { size: 17, align: 'right', weight: 900, color: '#9fe8a8' });
    else button(x + w - 150, y + 12, 128, 38, `Buy · ${item.price}¢`, () => buyItem(i),
      { active: afford, size: 16 });
  });
  button(W / 2 - 80, H - 118, 160, 40, 'Close (B)', () => { G.panel = null; });
}

function drawHelpPanel() {
  ctx.fillStyle = 'rgba(4,12,24,.62)'; ctx.fillRect(0, 0, W, H);
  panel(300, 92, W - 600, H - 184, 'rgba(9,24,42,.96)');
  text('How to fish', W / 2, 134, { size: 32, align: 'center', weight: 900 });
  const lines = [
    ['1 · CAST', 'Hold SPACE / mouse to charge, release to cast.', 'Land in the golden feeding ring for fast, lucky bites.'],
    ['2 · WAIT', 'Fish circle the bait. Small dips are fake nibbles —', 'strike (SPACE / click) only on the big !'],
    ['3 · REEL', 'Hold to reel, release to ease tension.', 'Keep the needle in the green. Ease off on surges,', 'never let the line go slack or pin at SNAP.'],
    ['4 · EARN', 'Beat the coin goal before dusk. Spend coins in the', 'shop (B), fill the log (L), unlock Mangrove Bend', 'and Lantern Pier — the Lantern King waits there.'],
  ];
  let y = 178;
  for (const [head, ...rest] of lines) {
    text(head, 356, y, { size: 19, weight: 900, color: '#ffc857' });
    rest.forEach((line, i) => text(line, 492, y + i * 24, { size: 17, color: '#eaf6ff' }));
    y += 30 + rest.length * 24;
  }
  button(W / 2 - 80, H - 150, 160, 40, 'Close (H)', () => { G.panel = null; });
}

function drawTitle() {
  // A hero fish leaping through the dusk light
  const leap = Math.sin(G.t * 1.5) * 0.5 + 0.5;
  drawFish(SPECIES[9], 1062, WATER_Y - 66 - leap * 74, 178, -1, G.t * 7, 1);
  splashQuiet(1062, WATER_Y);
  ctx.save();
  text('LANTERN TIDE', W / 2, 148, { size: 92, align: 'center', weight: 900, font: 'Georgia, serif', color: '#fff7e0' });
  text('— a day of fishing on the glowing bay —', W / 2, 206, { size: 24, align: 'center', color: '#ffe1a0', font: 'Georgia, serif', weight: 500 });
  panel(W / 2 - 330, 238, 660, 158, 'rgba(8,22,40,.78)');
  const rows = [
    '🎣  Hold & release to cast into the golden feeding ring',
    '❗  Wait out the fake nibbles — strike on the bite',
    '🌀  Reel with care: green tension lands fish, red snaps lines',
    '🏆  Beat the daily coin goal, fill the log, find the Lantern King',
  ];
  rows.forEach((r, i) => text(r, W / 2, 272 + i * 34, { size: 19.5, align: 'center', color: '#eaf6ff' }));
  const pulse = 1 + Math.sin(G.t * 3.4) * 0.035;
  ctx.translate(W / 2, 462); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#ffc857'; roundRect(-190, -32, 380, 64, 16); ctx.fill();
  ctx.strokeStyle = '#c98a1e'; ctx.lineWidth = 3; roundRect(-190, -32, 380, 64, 16); ctx.stroke();
  text('▶  START FISHING', 0, 2, { size: 27, align: 'center', weight: 900, color: '#5c3a00', shadow: false });
  ctx.restore();
  text('Mouse or SPACE to play · L log · B shop · H help · M sound', W / 2, H - 34,
    { size: 16, align: 'center', color: 'rgba(230,245,255,.85)' });
}
function splashQuiet(x, y) {
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const r = 26 + i * 30 + Math.sin(G.t * 2.4 + i) * 5;
    ctx.beginPath(); ctx.ellipse(x, y + 4, r, r * 0.22, 0, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawDayEnd() {
  ctx.fillStyle = 'rgba(6,14,30,.58)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 340, 96, 680, 500, 'rgba(9,24,42,.95)');
  const won = G.earnedToday >= G.goal;
  text(won ? '🌅  Goal beaten!' : '🌙  Dusk falls…', W / 2, 152, { size: 44, align: 'center', weight: 900, color: won ? '#9fe8a8' : '#ffe1a0' });
  text(`Day ${G.day} on the bay`, W / 2, 192, { size: 19, align: 'center', color: '#bcd9ee' });
  const rows = [
    ['Coins earned', `${G.earnedToday} / ${G.goal}`],
    ['Fish caught', `${G.catchesToday.length}`],
    ['Species in log', `${G.log.size} / ${SPECIES.length}`],
    ['Wallet', `${G.coins} coins`],
  ];
  rows.forEach(([k, v], i) => {
    text(k, W / 2 - 240, 248 + i * 42, { size: 20, color: '#bcd9ee' });
    text(v, W / 2 + 240, 248 + i * 42, { size: 21, align: 'right', weight: 850, color: '#ffe9a8' });
  });
  if (G.bestToday) {
    text('Best catch of the day', W / 2, 432, { size: 16, align: 'center', color: '#bcd9ee', weight: 800 });
    drawFish(G.bestToday.fish, W / 2 - 150, 478, 150, 1, G.t * 5, 1);
    text(`${G.bestToday.fish.name} · ${G.bestToday.kg.toFixed(2)} kg · ${G.bestToday.value}¢`,
      W / 2 + 40, 478, { size: 21, weight: 850, color: RARITY[G.bestToday.fish.rarity].color });
  } else {
    text('No fish today — the bay keeps its secrets.', W / 2, 466, { size: 18, align: 'center', color: '#bcd9ee' });
  }
  const pulse = 1 + Math.sin(G.t * 3.4) * 0.03;
  ctx.save(); ctx.translate(W / 2, 548); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#ffc857'; roundRect(-200, -28, 400, 56, 14); ctx.fill();
  text(`▶  FISH DAY ${G.day + 1}  (goal ${500 + G.day * 300}¢)`, 0, 1, { size: 22, align: 'center', weight: 900, color: '#5c3a00', shadow: false });
  ctx.restore();
}

function render() {
  clickZones = [];
  ctx.save();
  if (G.shake > 0) ctx.translate(rr(-G.shake, G.shake), rr(-G.shake, G.shake));
  drawScene();
  drawTackle();
  ctx.restore();
  if (G.flash > 0) { ctx.fillStyle = `rgba(255,240,200,${G.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
  if (G.screen === 'title') drawTitle();
  else if (G.screen === 'dayend') { drawHUD(); drawDayEnd(); }
  else {
    drawHUD();
    drawCaughtCard();
    if (G.panel === 'log') drawLogPanel();
    else if (G.panel === 'shop') drawShopPanel();
    else if (G.panel === 'help') drawHelpPanel();
  }
}

// ---- screenshot scenes (?shot=title|reel|catch|log): staged through the real state ----
function stageShot(name) {
  G.t = 12.4;
  if (name === 'title') { G.screen = 'title'; G.dayT = 0.86; return; }
  startDay(2);
  G.coins = 486; G.earnedToday = 372; G.lifetimeEarned = 1140; G.dayT = 0.42;
  G.owned = new Set(['rod2', 'bait2']);
  const seedLog = [['sardine', 6, .36], ['perch', 4, .92], ['mullet', 3, 1.3], ['bream', 3, 1.8],
    ['catfish', 2, 3.4], ['koi', 1, 1.9], ['pike', 2, 4.1], ['lantern', 1, .9], ['opah', 1, 3.8]];
  for (const [id, count, best] of seedLog) G.log.set(id, { count, bestKg: best });
  G.catchesToday = [{ fish: SPECIES[5], kg: 1.9, value: 210 }, { fish: SPECIES[3], kg: 1.4, value: 96 }];
  if (name === 'reel') {
    G.spot = 2; G.dayT = 0.78; G.phase = 'reeling'; G.holding = true;
    const fish = SPECIES[9];   // Sunset Opah, mid-fight at dusk on Lantern Pier
    G.fight = { fish, kg: 4.62, dist: 330, maxDist: 640, tension: 0.63, strain: 0, slack: 0,
      surge: 0, surgeT: 9, telegraph: 0.4, jump: 0.55, reelTickT: 0, x: DOCK_X + 356, y: WATER_Y + 96 };
    G.message = ''; G.messageT = 0;
  } else if (name === 'catch') {
    G.spot = 1; G.dayT = 0.3; G.phase = 'caught';
    G.caughtCard = { fish: SPECIES[11], kg: 9.84, value: 1284, isNew: true, t: 1 };
    G.earnedToday = 810; G.coins = 1496;
    burst(W / 2, 260, '#ffc857', 70);
    G.message = ''; G.messageT = 0;
  } else if (name === 'log') {
    G.spot = 0; G.dayT = 0.55; G.panel = 'log'; G.phase = 'idle';
    G.message = ''; G.messageT = 0;
  } else if (name === 'shop') {
    G.panel = 'shop'; G.phase = 'idle'; G.message = ''; G.messageT = 0;
  }
}

// ---- boot + main loop (fixed timestep, render each frame) ----
function fitCanvas() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();
initAmbient();
if (shotName) stageShot(shotName);

let last = performance.now(), acc = 0;
const STEP = 1 / 60;
function frame(now) {
  acc += Math.min(0.1, (now - last) / 1000);
  last = now;
  while (acc >= STEP) {
    if (!shotName) update(STEP);
    else { G.t += STEP; for (const p of G.particles) { p.t += STEP; p.vy += p.grav * STEP; p.x += p.vx * STEP; p.y += p.vy * STEP; } }
    acc -= STEP;
  }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
say('Lantern Tide. Press Space or click to start fishing.');
