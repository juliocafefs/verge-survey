// Verge Survey — a space exploration game about charting a fictional
// 44-system expanse, living off what its planets offer, and bringing five
// ancient beacons home. Canvas renders the chart and the systems; the DOM
// carries the HUD, the system panel and the expedition log.

import { Rng, hashSeed, mulberry32 } from './rng.js';
import { generateSector, PLANET_TYPES, WORLD_W, WORLD_H, BEACON_COUNT } from './world.js';
import { SoundBank } from './audio.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');
const sound = new SoundBank();

let VW = 0;
let VH = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  VW = window.innerWidth;
  VH = window.innerHeight;
  canvas.width = Math.round(VW * dpr);
  canvas.height = Math.round(VH * dpr);
  canvas.style.width = VW + 'px';
  canvas.style.height = VH + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- state

let S = null;

function newExpedition(seed) {
  const sector = generateSector(new Rng(hashSeed('verge-sector-' + seed)));
  const homeSys = sector.systems[sector.home];
  homeSys.visited = true;
  homeSys.charted = true;
  S = {
    seed,
    sector,
    rng: new Rng(hashSeed('verge-luck-' + seed)),
    view: 'map',
    current: sector.home,
    selected: sector.home,
    focusPlanet: 0,
    fuel: 60,
    samples: 0,
    alloys: 12,
    hull: 100,
    sol: 1,
    solMax: 90,
    beacons: 0,
    chartedCount: 1,
    upgrades: { engine: 0, scanner: 0, hold: 0 },
    cam: { x: homeSys.x, y: homeSys.y, z: 0.5 },
    camGoal: { x: homeSys.x, y: homeSys.y, z: 0.5 },
    ship: { x: homeSys.x, y: homeSys.y, angle: 0 },
    flight: null,
    particles: [],
    logEntries: [],
    eventOpen: false,
    lastEvent: -1,
    ping: null,
    over: false,
    started: false,
  };
  addLog(`The <b>Wayfinder</b> leaves Meridian Anchorage. The Verge is uncharted; the beacons are waiting.`, 'gold');
}

// ---------------------------------------------------------------- scoring

function jumpCost(from, to) {
  const a = S.sector.systems[from];
  const b = S.sector.systems[to];
  const dist = Math.hypot(a.x - b.x, a.y - b.y);
  const factor = Math.pow(0.82, S.upgrades.engine);
  return Math.max(2, Math.round((dist / 36) * factor));
}

function score() {
  if (!S) return 0;
  return S.samples * 2 + S.beacons * 400 + S.chartedCount * 15 + S.fuel * 3 + Math.round(S.hull) * 2;
}

function cheapestJump() {
  const here = S.sector.adjacency[S.current];
  if (!here.length) return Infinity;
  return Math.min(...here.map((id) => jumpCost(S.current, id)));
}

// ---------------------------------------------------------------- backdrop

let backdrop = null;
let glowSprites = new Map();

function buildBackdrop() {
  const rng = new Rng(20261204);
  backdrop = document.createElement('canvas');
  backdrop.width = WORLD_W / 2;
  backdrop.height = WORLD_H / 2;
  const b = backdrop.getContext('2d');
  const grad = b.createLinearGradient(0, 0, WORLD_W / 2, WORLD_H / 2);
  grad.addColorStop(0, '#050a14');
  grad.addColorStop(0.5, '#071120');
  grad.addColorStop(1, '#04060d');
  b.fillStyle = grad;
  b.fillRect(0, 0, backdrop.width, backdrop.height);
  const nebula = ['rgba(45,212,191,', 'rgba(167,139,250,', 'rgba(251,191,36,', 'rgba(251,113,133,', 'rgba(59,130,246,'];
  for (let i = 0; i < 30; i++) {
    const x = rng.range(0, backdrop.width);
    const y = rng.range(0, backdrop.height);
    const r = rng.range(120, 380);
    const g = b.createRadialGradient(x, y, 0, x, y, r);
    const c = rng.pick(nebula);
    g.addColorStop(0, c + rng.range(0.05, 0.13).toFixed(3) + ')');
    g.addColorStop(1, c + '0)');
    b.fillStyle = g;
    b.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 1100; i++) {
    const x = rng.range(0, backdrop.width);
    const y = rng.range(0, backdrop.height);
    const r = rng.range(0.4, 1.5);
    b.globalAlpha = rng.range(0.25, 0.95);
    b.fillStyle = rng.chance(0.12) ? '#bae6fd' : rng.chance(0.1) ? '#fde68a' : '#ffffff';
    b.beginPath();
    b.arc(x, y, r, 0, Math.PI * 2);
    b.fill();
  }
  b.globalAlpha = 1;
  glowSprites = new Map();
  for (const color of ['#fbbf24', '#93c5fd', '#f87171', '#6ee7b7', '#c4b5fd', '#e7e5e4']) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g2 = c.getContext('2d');
    const rg = g2.createRadialGradient(48, 48, 0, 48, 48, 48);
    rg.addColorStop(0, color + 'cc');
    rg.addColorStop(0.35, color + '44');
    rg.addColorStop(1, color + '00');
    g2.fillStyle = rg;
    g2.fillRect(0, 0, 96, 96);
    glowSprites.set(color, c);
  }
}
buildBackdrop();

// ---------------------------------------------------------------- drawing

function worldToScreen(x, y) {
  return {
    x: (x - S.cam.x) * S.cam.z + VW / 2,
    y: (y - S.cam.y) * S.cam.z + VH / 2,
  };
}

function drawShip(x, y, angle, scale, flame) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  if (flame > 0) {
    const f = 10 + Math.sin(performance.now() / 37) * 3.5;
    const fg = ctx.createLinearGradient(-8, 0, -8 - f * flame, 0);
    fg.addColorStop(0, 'rgba(125,211,252,0.95)');
    fg.addColorStop(1, 'rgba(59,130,246,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-8, -3.4);
    ctx.lineTo(-8 - f * flame, 0);
    ctx.lineTo(-8, 3.4);
    ctx.closePath();
    ctx.fill();
  }
  const body = ctx.createLinearGradient(0, -7, 0, 7);
  body.addColorStop(0, '#f8fafc');
  body.addColorStop(0.55, '#94a3b8');
  body.addColorStop(1, '#475569');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(15, 0);
  ctx.lineTo(2, -4.6);
  ctx.lineTo(-9, -8.5);
  ctx.lineTo(-6, -2.6);
  ctx.lineTo(-6, 2.6);
  ctx.lineTo(-9, 8.5);
  ctx.lineTo(2, 4.6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0ea5e9';
  ctx.beginPath();
  ctx.arc(5.5, 0, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMap(now) {
  const { systems, lanes, adjacency } = S.sector;
  ctx.fillStyle = '#04070d';
  ctx.fillRect(0, 0, VW, VH);
  const tl = worldToScreen(0, 0);
  ctx.drawImage(backdrop, tl.x, tl.y, WORLD_W * S.cam.z, WORLD_H * S.cam.z);

  // Lanes.
  for (const [a, b] of lanes) {
    const A = systems[a];
    const B = systems[b];
    const pa = worldToScreen(A.x, A.y);
    const pb = worldToScreen(B.x, B.y);
    const active = a === S.current || b === S.current;
    ctx.strokeStyle = active ? 'rgba(45,212,191,0.5)' : 'rgba(125,211,252,0.16)';
    ctx.lineWidth = active ? 1.6 : 1;
    ctx.setLineDash([5, 7]);
    ctx.lineDashOffset = -now / 60;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Beacon ping.
  if (S.ping && S.sol <= S.ping.until) {
    const target = systems[S.ping.sys];
    const p = worldToScreen(target.x, target.y);
    const r = 18 + ((now / 700) % 1) * 30;
    ctx.strokeStyle = 'rgba(251,191,36,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Systems.
  for (const sys of systems) {
    const p = worldToScreen(sys.x, sys.y);
    if (p.x < -60 || p.y < -60 || p.x > VW + 60 || p.y > VH + 60) continue;
    const glow = glowSprites.get(sys.star.color);
    const gs = sys.star.r * 9 * Math.max(0.6, S.cam.z);
    ctx.drawImage(glow, p.x - gs / 2, p.y - gs / 2, gs, gs);
    ctx.fillStyle = sys.star.core;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2.4, sys.star.r * S.cam.z * 0.8), 0, Math.PI * 2);
    ctx.fill();
    if (sys.id === S.current) {
      ctx.strokeStyle = 'rgba(45,212,191,0.95)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 15, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (sys.id === S.selected && sys.id !== S.current) {
      ctx.strokeStyle = 'rgba(251,191,36,0.9)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (sys.visited) {
      sys.planets.forEach((pl, i) => {
        ctx.fillStyle = PLANET_TYPES[pl.type].base;
        ctx.beginPath();
        ctx.arc(p.x - 12 + i * 8, p.y + 13, 2.1, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    if (sys.outpost) {
      ctx.fillStyle = '#fbbf24';
      ctx.save();
      ctx.translate(p.x + 13, p.y - 13);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();
    }
    if (S.cam.z > 0.38 || sys.visited || sys.id === S.selected || sys.id === S.current) {
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = sys.id === S.current ? '#a7f3ea' : 'rgba(219,234,244,0.75)';
      ctx.fillText(sys.name, p.x, p.y + 30);
    }
  }

  // Particles (engine sparks while flying).
  for (const pt of S.particles) {
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The ship.
  const sp = worldToScreen(S.ship.x, S.ship.y);
  drawShip(sp.x, sp.y, S.ship.angle, Math.max(0.55, S.cam.z), S.flight ? 1 : 0.25);
}

function planetFeatures(pl, x, y, r) {
  const rand = mulberry32(pl.seed);
  const spec = PLANET_TYPES[pl.type];
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  if (pl.type === 'gas') {
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? spec.band : spec.deep;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(x - r, y - r + ((i + rand() * 0.5) * (2 * r)) / 6, 2 * r, r / 3.4);
    }
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.25, y + r * 0.18, r * 0.3, r * 0.13, -0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (pl.type === 'ocean') {
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = spec.glow;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(x + (rand() - 0.5) * r * 1.2, y + (rand() - 0.5) * r * 1.2, r * rand(0.2, 0.42), r * rand(0.1, 0.2), rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (pl.type === 'jungle' || pl.type === 'desert') {
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = pl.type === 'jungle' ? '#052e16' : '#92400e';
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.arc(x + (rand() - 0.5) * r * 1.5, y + (rand() - 0.5) * r * 1.5, r * rand(0.12, 0.3), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (pl.type === 'ice') {
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.82, r * 0.62, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#0369a1';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(x - r + rand() * r, y - r * 0.3 + rand() * r);
      ctx.lineTo(x - r * 0.2 + rand() * r, y + rand() * r * 0.6);
      ctx.stroke();
    }
  } else if (pl.type === 'volcanic') {
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      let cx = x + (rand() - 0.5) * r;
      let cy = y + (rand() - 0.5) * r;
      ctx.moveTo(cx, cy);
      for (let j = 0; j < 3; j++) {
        cx += (rand() - 0.5) * r * 0.5;
        cy += rand() * r * 0.3;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  } else if (pl.type === 'crystal') {
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = '#f5f3ff';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      const a = rand() * Math.PI * 2;
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      ctx.stroke();
    }
  } else {
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = '#292524';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(x + (rand() - 0.5) * r * 1.4, y + (rand() - 0.5) * r * 1.4, r * rand(0.08, 0.2), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawSystem(now) {
  const sys = S.sector.systems[S.current];
  ctx.fillStyle = '#04070d';
  ctx.fillRect(0, 0, VW, VH);
  // Drifting starfield behind the system.
  const rng = mulberry32(777);
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 260; i++) {
    const x = (rng() * VW + now / (60 + (i % 5) * 30)) % VW;
    const y = rng() * VH;
    ctx.globalAlpha = 0.25 + (i % 7) / 12;
    ctx.fillRect(x, y, i % 9 === 0 ? 2 : 1, i % 9 === 0 ? 2 : 1);
  }
  ctx.globalAlpha = 1;

  const cx = VW * 0.36;
  const cy = VH * 0.54;
  const glow = glowSprites.get(sys.star.color);
  ctx.drawImage(glow, cx - 190, cy - 190, 380, 380);
  const sg = ctx.createRadialGradient(cx - 14, cy - 14, 4, cx, cy, 56);
  sg.addColorStop(0, sys.star.core);
  sg.addColorStop(0.7, sys.star.color);
  sg.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(cx, cy, 54, 0, Math.PI * 2);
  ctx.fill();

  sys.planets.forEach((pl, idx) => {
    ctx.strokeStyle = 'rgba(125,211,252,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, pl.orbit * 1.55, 0, Math.PI * 2);
    ctx.stroke();
    const x = cx + Math.cos(pl.angle) * pl.orbit * 1.55;
    const y = cy + Math.sin(pl.angle) * pl.orbit * 1.55 * 0.92;
    const r = pl.size * 1.35;
    const spec = PLANET_TYPES[pl.type];
    const pg = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.15, x, y, r);
    pg.addColorStop(0, spec.glow);
    pg.addColorStop(0.45, spec.base);
    pg.addColorStop(1, spec.deep);
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    planetFeatures(pl, x, y, r);
    // Night side.
    const ng = ctx.createRadialGradient(x + r * 0.7, y + r * 0.5, r * 0.2, x, y, r * 1.6);
    ng.addColorStop(0, 'rgba(0,0,10,0.42)');
    ng.addColorStop(0.55, 'rgba(0,0,10,0)');
    ctx.fillStyle = ng;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = spec.glow + '55';
    ctx.stroke();
    if (idx === S.focusPlanet) {
      ctx.strokeStyle = 'rgba(251,191,36,0.85)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(x, y, r + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (pl.beaconHere && !pl.beaconTaken) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('◈', x, y - r - 10);
    }
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(232,241,248,0.88)';
    ctx.fillText(pl.name, x, y + r + 17);
    ctx.fillStyle = 'rgba(157,184,201,0.8)';
    ctx.font = '10.5px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(spec.label + (pl.scanned ? ' · ' + pl.traits.join(', ') : ' · unscanned'), x, y + r + 31);
    pl._sx = x;
    pl._sy = y;
    pl._sr = r;
  });

  // The Wayfinder holding orbit.
  const sx = cx + Math.cos(now / 2600) * 105;
  const sy = cy + Math.sin(now / 2600) * 96;
  drawShip(sx, sy, now / 2600 + Math.PI / 2, 0.8, 0.3);
}

function frame(now) {
  if (!S) return;
  const dt = Math.min(50, now - (frame.last || now));
  frame.last = now;
  // Camera easing (chart view).
  S.cam.x += (S.camGoal.x - S.cam.x) * 0.09;
  S.cam.y += (S.camGoal.y - S.cam.y) * 0.09;
  S.cam.z += (S.camGoal.z - S.cam.z) * 0.12;

  if (S.flight) {
    const f = S.flight;
    f.t += dt / f.dur;
    const k = f.t >= 1 ? 1 : 1 - Math.pow(1 - f.t, 3);
    S.ship.x = f.fromX + (f.toX - f.fromX) * k;
    S.ship.y = f.fromY + (f.toY - f.fromY) * k;
    S.ship.angle = Math.atan2(f.toY - f.fromY, f.toX - f.fromX);
    S.camGoal.x = S.ship.x;
    S.camGoal.y = S.ship.y;
    if (Math.random() < 0.7) {
      S.particles.push({
        x: S.ship.x - Math.cos(S.ship.angle) * 14 + (Math.random() - 0.5) * 6,
        y: S.ship.y - Math.sin(S.ship.angle) * 14 + (Math.random() - 0.5) * 6,
        r: 1 + Math.random() * 2,
        life: 1,
        color: '#7dd3fc',
      });
    }
    if (f.t >= 1) {
      const dest = f.to;
      S.flight = null;
      arrive(dest);
    }
  }
  for (const pt of S.particles) pt.life -= dt / 700;
  S.particles = S.particles.filter((p) => p.life > 0);
  if (S.view === 'system') {
    for (const pl of S.sector.systems[S.current].planets) pl.angle += pl.speed * dt * 0.06;
  }

  if (S.view === 'map') drawMap(now);
  else drawSystem(now);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- DOM & log

const $ = (id) => document.getElementById(id);
const panel = $('panel');
const logEl = $('log');
let toastTimer = null;

function addLog(html, cls = '') {
  S.logEntries.unshift({ sol: S.sol, html, cls });
  if (S.logEntries.length > 42) S.logEntries.pop();
  logEl.innerHTML = S.logEntries
    .map((e) => `<li class="${e.cls}"><b>Sol ${e.sol}</b> — ${e.html}</li>`)
    .join('');
}

function showToast(text) {
  const toast = $('toast');
  toast.textContent = text;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3400);
}

function refreshHud() {
  $('resSol').textContent = `${Math.min(S.sol, S.solMax)} / ${S.solMax}`;
  $('resFuel').textContent = S.fuel;
  $('resSamples').textContent = S.samples;
  $('resAlloys').textContent = S.alloys;
  $('resHull').textContent = Math.round(S.hull) + '%';
  $('resBeacons').textContent = `${S.beacons} / ${BEACON_COUNT}`;
  $('resScore').textContent = score().toLocaleString('en-US');
  $('resHull').parentElement.classList.toggle('warn', S.hull <= 30);
  $('resFuel').parentElement.classList.toggle('warn', S.fuel < cheapestJump());
  $('btnPulse').disabled = S.fuel < 4 || S.beacons >= BEACON_COUNT || S.over;
}

function setView(view) {
  S.view = view;
  const sys = S.sector.systems[S.current];
  $('viewLabel').textContent = view === 'map' ? 'Sector chart — the Verge' : sys.name + ' system';
  renderPanel();
}

function refreshAll() {
  refreshHud();
  renderPanel();
}

// ---------------------------------------------------------------- panel

function planetCard(pl, idx) {
  const spec = PLANET_TYPES[pl.type];
  const acts = [];
  if (!pl.scanned) {
    acts.push(`<button class="abtn" data-act="scan" data-i="${idx}">Scan · 1 sol</button>`);
  } else {
    if (!pl.surveyed) acts.push(`<button class="abtn" data-act="survey" data-i="${idx}">Survey · 1 sol</button>`);
    if (!pl.extracted && (pl.yields.fuel > 0 || pl.yields.alloys > 0)) {
      acts.push(`<button class="abtn" data-act="extract" data-i="${idx}">Extract · 1 sol</button>`);
    }
    if (pl.beaconHere && !pl.beaconTaken) {
      acts.push(`<button class="abtn" data-act="beacon" data-i="${idx}" style="border-color:rgba(251,191,36,.7);color:#fbbf24">Recover beacon · 1 sol</button>`);
    }
    if (pl.surveyed) acts.push(`<span class="abtn done">Surveyed ✓</span>`);
    if (pl.extracted) acts.push(`<span class="abtn done">Extracted ✓</span>`);
  }
  let detail;
  if (!pl.scanned) {
    detail = 'Unscanned. Long-range optics show colour and weather, nothing more.';
  } else {
    const bits = [`Traits: ${pl.traits.join(', ')}`, `Hazard ${Math.round(pl.hazard * 100)}%`];
    if (!pl.surveyed) bits.push(`Survey yield ≈ ${pl.yields.samples} samples`);
    const rich = [];
    if (pl.yields.fuel > 0) rich.push(`fuel ${pl.yields.fuel}`);
    if (pl.yields.alloys > 0) rich.push(`alloys ${pl.yields.alloys}`);
    if (rich.length && !pl.extracted) bits.push('Extract: ' + rich.join(' · '));
    if (pl.beaconHere && !pl.beaconTaken) bits.push('A Verge Beacon sleeps here, humming an ancient signal.');
    detail = bits.join('. ') + '.';
  }
  return `<div class="planet" data-planet="${idx}">
    <h3><span class="dot" style="background:${spec.base}"></span>${pl.name}</h3>
    <p>${spec.label}. ${detail}</p>
    <div class="acts">${acts.join('')}</div>
  </div>`;
}

const UPGRADE_INFO = {
  engine: { label: 'Engine tuning', costs: [8, 14, 22], blurb: '−18% jump fuel per level' },
  scanner: { label: 'Deep scanner', costs: [8, 14, 22], blurb: '+50% survey samples, safer landings' },
  hold: { label: 'Survey hold', costs: [6, 12, 20], blurb: '+25% samples per level' },
};

function outpostHtml(sys) {
  const rows = [];
  rows.push(`<button class="abtn" data-act="refuel" ${S.alloys < 4 ? 'disabled' : ''}>Refuel +10 · 4 alloys</button>`);
  rows.push(`<button class="abtn" data-act="repair" ${S.alloys < 5 || S.hull >= 100 ? 'disabled' : ''}>Repair +25 hull · 5 alloys</button>`);
  const ups = Object.entries(UPGRADE_INFO)
    .map(([key, info]) => {
      const lvl = S.upgrades[key];
      if (lvl >= 3) return `<button class="abtn done" disabled>${info.label} · max</button>`;
      const cost = info.costs[lvl];
      return `<button class="abtn" data-act="upgrade" data-k="${key}" ${S.alloys < cost ? 'disabled' : ''}>${info.label} ${lvl + 1} · ${cost} alloys</button>`;
    })
    .join('');
  return `<div class="svc"><h3>${sys.id === S.sector.home ? 'MERIDIAN ANCHORAGE' : 'OUTPOST'} SERVICES</h3>
    <div class="row">${rows.join('')}</div>
    <div class="row">${ups}</div>
    <p style="font-size:11.5px;color:var(--dim)">Engine tuning cuts jump fuel · Deep scanner enriches and safeguards surveys · Survey hold multiplies samples.</p></div>`;
}

function renderPanel() {
  if (!S) return;
  const sys = S.sector.systems[S.selected];
  const here = S.selected === S.current;
  if (here) {
    const tags = [];
    if (sys.outpost) tags.push('<span class="tag gold">Outpost</span>');
    if (sys.beacon && sys.planets.some((p) => p.beaconHere && !p.beaconTaken)) tags.push('<span class="tag gold">Ancient signal</span>');
    tags.push(`<span class="tag">${sys.star.label}</span>`);
    tags.push(`<span class="tag">${sys.planets.length} planets</span>`);
    panel.innerHTML = `<h2>${sys.name}</h2>
      <p class="sub">${here ? 'The Wayfinder is in this system.' : ''} Charted on Sol ${sys.chartSol || S.sol}.</p>
      <div>${tags.join('')}</div>
      ${sys.planets.map((pl, i) => planetCard(pl, i)).join('')}
      ${sys.outpost ? outpostHtml(sys) : ''}
      ${S.view === 'system' ? '<button class="abtn" data-act="tochart">Return to the sector chart (Esc)</button>' : '<button class="abtn" data-act="enter">Enter the system</button>'}`;
  } else {
    const adjacent = S.sector.adjacency[S.current].includes(sys.id);
    const cost = adjacent ? jumpCost(S.current, sys.id) : null;
    panel.innerHTML = `<h2>${sys.name}</h2>
      <p class="sub">${sys.star.label} · ${sys.charted ? 'Charted' : 'Uncharted'} · ${sys.planets.length} planet${sys.planets.length === 1 ? '' : 's'}${sys.outpost ? ' · Outpost' : ''}</p>
      ${adjacent
        ? `<p style="font-size:13px;margin-bottom:9px">Jump cost: <b>${cost} fuel</b> and 1 sol.</p>
           <button class="abtn" data-act="jump" ${S.fuel < cost || S.flight ? 'disabled' : ''}>Jump to ${sys.name}</button>`
        : '<p style="font-size:13px">No jump lane runs there from your position. Chart a route through neighbouring systems.</p>'}
      <p style="font-size:12px;color:var(--dim);margin-top:9px">Double-click a linked system to jump straight to it.</p>`;
  }
}

panel.addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-act]');
  const card = ev.target.closest('[data-planet]');
  if (card && !btn) {
    S.focusPlanet = Number(card.dataset.planet);
    renderPanel();
    return;
  }
  if (!btn || btn.disabled) return;
  const sys = S.sector.systems[S.current];
  const i = Number(btn.dataset.i);
  const act = btn.dataset.act;
  sound.unlock();
  if (act === 'scan') actScan(sys.planets[i]);
  else if (act === 'survey') actSurvey(sys.planets[i]);
  else if (act === 'extract') actExtract(sys.planets[i]);
  else if (act === 'beacon') actBeacon(sys.planets[i]);
  else if (act === 'refuel') svcTrade(4, () => { S.fuel += 10; addLog('Topped up the tanks at the outpost. <b>+10 fuel</b>.'); sound.coin(); });
  else if (act === 'repair') svcTrade(5, () => { S.hull = Math.min(100, S.hull + 25); addLog('Yard crews patch the hull. <b>+25 hull</b>.'); sound.coin(); });
  else if (act === 'upgrade') svcUpgrade(btn.dataset.k);
  else if (act === 'jump') doJump(S.selected);
  else if (act === 'enter') { sound.click(); setView('system'); }
  else if (act === 'tochart') { sound.click(); setView('map'); }
});

// ---------------------------------------------------------------- actions

function svcTrade(cost, apply) {
  if (S.alloys < cost) {
    sound.denied();
    return;
  }
  S.alloys -= cost;
  apply();
  refreshAll();
}

function svcUpgrade(kind) {
  const info = UPGRADE_INFO[kind];
  const lvl = S.upgrades[kind];
  if (lvl >= 3) return;
  svcTrade(info.costs[lvl], () => {
    S.upgrades[kind] = lvl + 1;
    addLog(`<b>${info.label}</b> raised to level ${lvl + 1} — ${info.blurb}.`, 'gold');
    sound.discovery();
  });
}

function advanceSol(n = 1) {
  S.sol += n;
  checkEnd();
}

function checkEnd() {
  if (S.over) return;
  if (S.hull <= 0) return endExpedition('wreck');
  if (S.sol > S.solMax) return endExpedition('time');
  const atOutpost = S.sector.systems[S.current].outpost;
  if (S.fuel < cheapestJump() && !(atOutpost && S.alloys >= 4)) return endExpedition('stranded');
}

function actScan(pl) {
  pl.scanned = true;
  sound.scan();
  addLog(`Scanned <b>${pl.name}</b> — ${PLANET_TYPES[pl.type].label.toLowerCase()}, traits: ${pl.traits.join(', ').toLowerCase()}.`);
  if (pl.beaconHere && !pl.beaconTaken) {
    addLog(`The scan locks onto something impossible: a <b>Verge Beacon</b> sleeps on ${pl.name}.`, 'gold');
    showToast('Beacon signal found on ' + pl.name);
    sound.beacon();
  }
  advanceSol(1);
  refreshAll();
}

function actSurvey(pl) {
  const mult = (1 + 0.5 * S.upgrades.scanner) * (1 + 0.25 * S.upgrades.hold);
  const gained = Math.round(pl.yields.samples * mult);
  pl.surveyed = true;
  S.samples += gained;
  sound.discovery();
  addLog(`Survey of <b>${pl.name}</b> complete — specimens, cores and star-readings worth <b>+${gained} samples</b>.`);
  const hazardP = pl.hazard * (S.upgrades.scanner >= 2 ? 0.4 : 1);
  if (S.rng.chance(hazardP)) {
    const dmg = S.rng.int(6, 16);
    S.hull -= dmg;
    sound.harm();
    addLog(`${pl.name} bites back — ${pl.type === 'volcanic' ? 'an eruption catches the lander' : pl.type === 'gas' ? 'a storm cell shears the scoop' : 'the surface gives way under the lander'}. <b>Hull −${dmg}</b>.`, 'bad');
  }
  advanceSol(1);
  refreshAll();
}

function actExtract(pl) {
  pl.extracted = true;
  const bits = [];
  if (pl.yields.fuel > 0) {
    S.fuel += pl.yields.fuel;
    bits.push(`<b>+${pl.yields.fuel} fuel</b>`);
  }
  if (pl.yields.alloys > 0) {
    S.alloys += pl.yields.alloys;
    bits.push(`<b>+${pl.yields.alloys} alloys</b>`);
  }
  sound.coin();
  addLog(`Extraction teams strip <b>${pl.name}</b>: ${bits.join(' and ')}.`);
  advanceSol(1);
  refreshAll();
}

function actBeacon(pl) {
  pl.beaconTaken = true;
  S.beacons += 1;
  sound.beacon();
  addLog(`The Verge Beacon on <b>${pl.name}</b> wakes at the Wayfinder's touch and folds itself into the hold. <b>Beacon ${S.beacons} of ${BEACON_COUNT} recovered.</b>`, 'gold');
  showToast(`Verge Beacon ${S.beacons} of ${BEACON_COUNT} recovered`);
  if (S.beacons >= BEACON_COUNT) addLog('Every beacon is aboard. The guild will want the chart — <b>complete the expedition</b> whenever you are ready.', 'gold');
  advanceSol(1);
  refreshAll();
}

function pulseScan() {
  if (S.fuel < 4 || S.beacons >= BEACON_COUNT || S.over) return;
  S.fuel -= 4;
  sound.scan();
  const me = S.sector.systems[S.current];
  let best = null;
  for (const sys of S.sector.systems) {
    if (!sys.beacon || !sys.planets.some((p) => p.beaconHere && !p.beaconTaken)) continue;
    const d = Math.hypot(sys.x - me.x, sys.y - me.y);
    if (!best || d < best.d) best = { sys: sys.id, d };
  }
  if (best) {
    S.ping = { sys: best.sys, until: S.sol + 8 };
    const target = S.sector.systems[best.sys];
    addLog(`Pulse scan answers from the dark: a beacon sleeps at <b>${target.name}</b>, marked on the chart.`);
    showToast('Beacon located: ' + target.name);
    S.selected = best.sys;
    S.camGoal.x = target.x;
    S.camGoal.y = target.y;
    if (S.view !== 'map') setView('map');
  }
  refreshAll();
}

function doJump(toId) {
  if (S.flight || S.over || toId === S.current) return;
  if (!S.sector.adjacency[S.current].includes(toId)) return;
  const cost = jumpCost(S.current, toId);
  if (S.fuel < cost) {
    sound.denied();
    showToast('Not enough fuel for that jump');
    return;
  }
  S.fuel -= cost;
  sound.jump();
  const from = S.sector.systems[S.current];
  const to = S.sector.systems[toId];
  S.flight = { fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, to: toId, t: 0, dur: 950 };
  S.selected = toId;
  addLog(`Jump plotted to <b>${to.name}</b> — ${cost} fuel burned.`);
  advanceSol(1);
  refreshAll();
}

function arrive(id) {
  S.current = id;
  S.selected = id;
  S.focusPlanet = 0;
  const sys = S.sector.systems[id];
  S.ship.x = sys.x;
  S.ship.y = sys.y;
  if (!sys.visited) {
    sys.visited = true;
    sys.charted = true;
    sys.chartSol = S.sol;
    S.chartedCount += 1;
    S.samples += 2;
    addLog(`Arrival at <b>${sys.name}</b> — first charting of this ${sys.star.label.toLowerCase()}. <b>+2 samples</b> for the cartography.`);
  } else {
    addLog(`Arrival at <b>${sys.name}</b>.`);
  }
  setView('system');
  refreshHud();
  if (!S.suppressEvents) maybeEvent();
}

// ---------------------------------------------------------------- events

const EVENTS = [
  {
    title: 'A derelict freighter',
    text: 'A guild freighter, dark for forty years, tumbles slowly across your bow. Her hold doors are shut; her beacon still whispers a cargo manifest.',
    choices: () => [
      { label: 'Board her', hint: 'Risk the hull for whatever the hold still keeps', can: () => true,
        run: () => S.rng.chance(0.6)
          ? (() => { const g = S.rng.int(6, 14); S.alloys += g; return `The hold gives up machine stock and plate: <b>+${g} alloys</b>.`; })()
          : (() => { S.hull -= 8; return `A hatch seal blows as you dock. The manifest was bait after all — <b>hull −8</b>, but the survey team salvages <b>+6 samples</b> of her charts.`; })() },
      { label: 'Scan from a safe distance', hint: 'Her charts are worth something on their own', can: () => true,
        run: () => { S.samples += 5; return `Her final charts fill a gap in the guild atlas: <b>+5 samples</b>.`; } },
    ],
  },
  {
    title: 'Solar flare front',
    text: 'The star ahead of you shrugs off a wall of charged fire, and it is coming this way. There is no outrunning light — only choices about what it hits.',
    choices: () => [
      { label: 'Ride it out behind the shield', hint: 'The hull will take the heat', can: () => true,
        run: () => { const d = S.rng.int(6, 12); S.hull -= d; return `The Wayfinder groans and holds. <b>Hull −${d}</b>.`; } },
      { label: 'Burn hard for the shadow of a planet', hint: 'Costs 6 fuel, saves the hull', can: () => S.fuel >= 6,
        run: () => { S.fuel -= 6; return `You surf the flare's edge into cold shadow. <b>−6 fuel</b>, hull untouched.`; } },
    ],
  },
  {
    title: 'The whale of the void',
    text: 'Something the size of a frigate is singing just off your port bow — a void whale, feeding on starlight, utterly unbothered by your existence.',
    choices: () => [
      { label: 'Match its song', hint: 'Answer with the resonance of the Wayfinder', can: () => true,
        run: () => { S.samples += 12; return `It sings back, and the harmonics map its whole biology: <b>+12 samples</b>, and a story no one will believe.`; } },
      { label: 'Give it a wide, respectful berth', hint: 'Some wonders are only for witnessing', can: () => true,
        run: () => `You log its position for the guild poets and sail on.` },
    ],
  },
  {
    title: 'A trader caravan',
    text: 'Three lantern-bright haulers hail you. Their factor speaks perfect Guild and offers the two trades every captain in the Verge eventually needs.',
    choices: () => [
      { label: 'Trade 6 alloys for 14 fuel', hint: 'Their tanks are full; yours is not', can: () => S.alloys >= 6,
        run: () => { S.alloys -= 6; S.fuel += 14; return `Sealed with a shared meal. <b>−6 alloys, +14 fuel</b>.`; } },
      { label: 'Trade 10 fuel for 8 alloys', hint: 'Their forge is hungry for reaction mass', can: () => S.fuel >= 10,
        run: () => { S.fuel -= 10; S.alloys += 8; return `Their factor bows over the manifest. <b>−10 fuel, +8 alloys</b>.`; } },
      { label: 'Wave them on', hint: 'The Verge provides', can: () => true, run: () => `Lamps blink in farewell as the caravan slides away.` },
    ],
  },
  {
    title: 'A distress beacon',
    text: 'A small voice on an old frequency: a prospector skiff, out of fuel two systems from anywhere, asking the dark for help.',
    choices: () => [
      { label: 'Answer the call', hint: 'Costs 5 fuel; the guild remembers kindness', can: () => S.fuel >= 5,
        run: () => { S.fuel -= 5; S.samples += 14; return `The prospector pays in the only coin she has — forty years of private charts. <b>−5 fuel, +14 samples</b>.`; } },
      { label: 'Log it and move on', hint: 'The guild will send someone. Eventually.', can: () => true,
        run: () => { S.samples += 2; return `You relay the position and take <b>+2 samples</b> from the skiff's last transmission.`; } },
    ],
  },
  {
    title: 'Micrometeor swarm',
    text: 'The lane ahead is full of gravel moving at orbital speeds — the bones of a comet, spread across your whole route.',
    choices: () => [
      { label: 'Push through, scoops open', hint: 'The swarm is rich ore, if the hull agrees', can: () => true,
        run: () => { const d = S.rng.int(5, 10); S.hull -= d; S.alloys += 4; return `You come out scarred and laden: <b>hull −${d}</b>, <b>+4 alloys</b> of comet iron.`; } },
      { label: 'Detour around it', hint: 'Costs a sol and 3 fuel', can: () => S.fuel >= 3,
        run: () => { S.fuel -= 3; S.sol += 1; return `A long, safe arc around the swarm. <b>−3 fuel, +1 sol</b>.`; } },
    ],
  },
  {
    title: 'An ancient probe',
    text: 'Older than the guild, older than the Anchorage: a probe from the first expansion, still patiently watching a dead star, still willing to talk.',
    choices: () => [
      { label: 'Dock and download its memory', hint: 'Millennia of patient observation', can: () => true,
        run: () => { S.samples += 16; return `Its memory is a treasure of patient astronomy: <b>+16 samples</b>.`; } },
      { label: 'Leave it sleeping', hint: 'Some watchers should not be woken', can: () => true,
        run: () => `You salute it in passing and let it keep its long watch.` },
    ],
  },
];

function maybeEvent() {
  if (S.over || S.eventOpen) return;
  if (S.current === S.sector.home && S.sol <= 2) return;
  if (!S.rng.chance(0.32)) return;
  let idx = S.rng.int(0, EVENTS.length - 1);
  if (idx === S.lastEvent) idx = (idx + 1) % EVENTS.length;
  S.lastEvent = idx;
  const ev = EVENTS[idx];
  S.eventOpen = true;
  $('eventTitle').textContent = ev.title;
  $('eventText').textContent = ev.text;
  const box = $('eventChoices');
  box.innerHTML = '';
  for (const choice of ev.choices()) {
    const btn = document.createElement('button');
    btn.innerHTML = `${choice.label}<small>${choice.hint}</small>`;
    btn.disabled = !choice.can();
    btn.addEventListener('click', () => {
      const outcome = choice.run();
      S.eventOpen = false;
      $('eventModal').hidden = true;
      if (outcome) addLog(outcome);
      sound.click();
      checkEnd();
      refreshAll();
    });
    box.appendChild(btn);
  }
  $('eventModal').hidden = false;
}

// ---------------------------------------------------------------- the end

function endExpedition(reason) {
  if (S.over) return;
  S.over = true;
  sound.stopPad();
  const sc = score();
  const rank =
    sc >= 3400 ? 'Legendary Cartographer of the Verge' :
    sc >= 2600 ? 'Master Surveyor of the Guild' :
    sc >= 1800 ? 'Guild Cartographer' :
    sc >= 1000 ? 'Licensed Surveyor' : 'Apprentice of the Chart';
  const titles = {
    complete: 'The Verge, <em>charted</em>',
    time: 'The season <em>turns</em>',
    stranded: 'Drifting, <em>but remembered</em>',
    wreck: 'The Wayfinder <em>is lost</em>',
  };
  const notes = {
    complete: S.beacons >= BEACON_COUNT
      ? 'All five beacons came home in the hold, and the chart you drew will guide captains for a century.'
      : 'You call the survey closed and bring the chart home as it stands. The guild weighs what you found — and what it cost.',
    time: 'Ninety sols are spent. The Wayfinder turns for home with whatever the Verge gave up.',
    stranded: 'The tanks are dry and no lane is cheap enough. The Wayfinder becomes a lighthouse — and the guild sends a tender for her crew and her chart.',
    wreck: 'The hull gives way in the deep. The chart-pod ejects and makes its slow way home; the guild reads it aloud, every sol of it.',
  };
  $('endTitle').innerHTML = titles[reason];
  $('endRank').textContent = rank;
  $('endNote').textContent = notes[reason];
  $('endStats').innerHTML = `
    <div><span>Final score</span><b>${sc.toLocaleString('en-US')}</b></div>
    <div><span>Samples (×2)</span><b>${S.samples}</b></div>
    <div><span>Beacons (×400)</span><b>${S.beacons} / ${BEACON_COUNT}</b></div>
    <div><span>Systems charted (×15)</span><b>${S.chartedCount} / ${S.sector.systems.length}</b></div>
    <div><span>Fuel kept (×3)</span><b>${S.fuel}</b></div>
    <div><span>Hull kept (×2)</span><b>${Math.round(S.hull)}%</b></div>
    <div><span>Sols flown</span><b>${Math.min(S.sol, S.solMax)} / ${S.solMax}</b></div>
    <div><span>Upgrades</span><b>Eng ${S.upgrades.engine} · Scan ${S.upgrades.scanner} · Hold ${S.upgrades.hold}</b></div>`;
  $('endScreen').hidden = false;
  if (S.beacons >= BEACON_COUNT) sound.beacon();
  else sound.discovery();
  refreshHud();
}

// ---------------------------------------------------------------- input

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  drag = { x: e.clientX, y: e.clientY, camX: S.camGoal.x, camY: S.camGoal.y, moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
  if (drag.moved && S.view === 'map') {
    S.camGoal.x = drag.camX - dx / S.camGoal.z;
    S.camGoal.y = drag.camY - dy / S.camGoal.z;
  }
});
canvas.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const wasDrag = drag.moved;
  drag = null;
  if (wasDrag || S.eventOpen || S.over) return;
  if (S.view === 'map') {
    let best = null;
    for (const sys of S.sector.systems) {
      const p = worldToScreen(sys.x, sys.y);
      const d = Math.hypot(p.x - e.clientX, p.y - e.clientY);
      if (d < 26 && (!best || d < best.d)) best = { id: sys.id, d };
    }
    if (best) {
      S.selected = best.id;
      sound.click();
      renderPanel();
    }
  } else {
    const sys = S.sector.systems[S.current];
    sys.planets.forEach((pl, i) => {
      if (pl._sx !== undefined && Math.hypot(pl._sx - e.clientX, pl._sy - e.clientY) < pl._sr + 6) {
        S.focusPlanet = i;
        sound.click();
        renderPanel();
      }
    });
  }
});
canvas.addEventListener('dblclick', () => {
  if (S.view === 'map') {
    if (S.selected === S.current) setView('system');
    else doJump(S.selected);
  }
});
canvas.addEventListener('wheel', (e) => {
  if (S.view !== 'map') return;
  e.preventDefault();
  const before = { x: (e.clientX - VW / 2) / S.camGoal.z + S.camGoal.x, y: (e.clientY - VH / 2) / S.camGoal.z + S.camGoal.y };
  S.camGoal.z = Math.min(1.5, Math.max(0.27, S.camGoal.z * (e.deltaY < 0 ? 1.12 : 0.89)));
  S.camGoal.x = before.x - (e.clientX - VW / 2) / S.camGoal.z;
  S.camGoal.y = before.y - (e.clientY - VH / 2) / S.camGoal.z;
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (S.eventOpen || S.over) return;
  const pan = 90 / S.camGoal.z;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') S.camGoal.x -= pan;
  else if (e.code === 'KeyD' || e.code === 'ArrowRight') S.camGoal.x += pan;
  else if (e.code === 'KeyW' || e.code === 'ArrowUp') S.camGoal.y -= pan;
  else if (e.code === 'KeyS' || e.code === 'ArrowDown') S.camGoal.y += pan;
  else if (e.code === 'Equal') S.camGoal.z = Math.min(1.5, S.camGoal.z * 1.15);
  else if (e.code === 'Minus') S.camGoal.z = Math.max(0.27, S.camGoal.z * 0.87);
  else if (e.code === 'Enter') {
    if (S.view === 'map') {
      if (S.selected === S.current) setView('system');
      else doJump(S.selected);
    }
  } else if (e.code === 'Escape') {
    if (S.view === 'system') setView('map');
  } else if (e.code === 'KeyP') pulseScan();
  else if (e.code === 'KeyM') toggleSound();
  else return;
  if (S.view === 'map') e.preventDefault();
});

function toggleSound() {
  sound.unlock();
  sound.setMuted(!sound.muted);
  $('btnSound').textContent = sound.muted ? 'Sound: off' : 'Sound: on';
  if (!sound.muted && S.started) sound.startPad();
}

$('btnSound').addEventListener('click', toggleSound);
$('btnPulse').addEventListener('click', () => { sound.unlock(); pulseScan(); });
$('btnComplete').addEventListener('click', () => { if (!S.over) endExpedition('complete'); });
$('btnStart').addEventListener('click', () => {
  sound.unlock();
  S.started = true;
  sound.startPad();
  sound.discovery();
  $('titleScreen').hidden = true;
});
function freshStart() {
  const seed = Math.floor(Math.random() * 90000) + 1000;
  location.search = '?seed=' + seed;
}
$('btnNew').addEventListener('click', freshStart);
$('btnAgain').addEventListener('click', freshStart);

// ---------------------------------------------------------------- boot & shots

const seedParam = Number(params.get('seed'));
newExpedition(Number.isInteger(seedParam) && seedParam > 0 ? seedParam : 20261204);
const homeSys = S.sector.systems[S.sector.home];
S.camGoal.x = homeSys.x;
S.camGoal.y = homeSys.y;
refreshAll();
requestAnimationFrame(frame);

const shot = params.get('shot');
if (shot === 'start') {
  S.cam.x = S.camGoal.x = WORLD_W / 2;
  S.cam.y = S.camGoal.y = WORLD_H / 2;
  S.cam.z = S.camGoal.z = 0.52;
} else if (shot === 'play') {
  $('titleScreen').hidden = true;
  S.started = true;
  S.suppressEvents = true;
  const options = S.sector.adjacency[S.sector.home]
    .map((id) => S.sector.systems[id])
    .sort((a, b) => b.planets.length - a.planets.length);
  const target = options[0];
  S.current = target.id;
  S.selected = target.id;
  target.visited = true;
  target.charted = true;
  target.chartSol = 9;
  S.chartedCount = 4;
  S.ship.x = target.x;
  S.ship.y = target.y;
  S.fuel = 46;
  S.samples = 38;
  S.alloys = 17;
  S.sol = 9;
  const p0 = target.planets[0];
  const p1 = target.planets[1];
  p0.scanned = true;
  p0.surveyed = true;
  if (p1) p1.scanned = true;
  S.focusPlanet = 0;
  addLog(`Survey of <b>${p0.name}</b> complete — specimens and star-readings worth <b>+24 samples</b>.`);
  if (p1) addLog(`Scanned <b>${p1.name}</b> — ${PLANET_TYPES[p1.type].label.toLowerCase()}, traits: ${p1.traits.join(', ').toLowerCase()}.`);
  addLog(`Arrival at <b>${target.name}</b> — first charting of this ${target.star.label.toLowerCase()}. <b>+2 samples</b> for the cartography.`);
  addLog('A trader caravan traded charts in the deep: <b>+12 samples</b>.');
  setView('system');
  refreshAll();
} else if (shot === 'end') {
  $('titleScreen').hidden = true;
  S.started = true;
  S.suppressEvents = true;
  S.beacons = BEACON_COUNT;
  S.samples = 214;
  S.alloys = 9;
  S.fuel = 23;
  S.hull = 78;
  S.sol = 74;
  S.chartedCount = 31;
  S.upgrades = { engine: 2, scanner: 2, hold: 1 };
  let marked = 0;
  for (const sys of S.sector.systems) {
    if (marked < 31) {
      sys.visited = true;
      sys.charted = true;
      marked++;
    }
    if (sys.beacon) sys.planets[0].beaconTaken = true;
  }
  S.cam.x = S.camGoal.x = WORLD_W / 2;
  S.cam.y = S.camGoal.y = WORLD_H / 2;
  S.cam.z = S.camGoal.z = 0.52;
  addLog('The fifth Verge Beacon folds itself into the hold. The chart is complete.', 'gold');
  endExpedition('complete');
  refreshAll();
}
