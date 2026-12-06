// Sector generation for Verge Survey. The Verge is a fictional expanse of
// 44 star systems grown from a seed: positions, jump lanes, planets, their
// tempers and their riches all come out of the generator below, never out
// of a hand-placed map, so every expedition charts a different Verge.

export const WORLD_W = 2600;
export const WORLD_H = 1700;
export const SYSTEM_COUNT = 44;
export const BEACON_COUNT = 5;

export const PLANET_TYPES = {
  ocean: {
    label: 'Ocean world', base: '#2e6fd8', deep: '#173f7d', glow: '#7db4ff',
    band: '#4d8fe8', samples: [14, 30], fuel: [0, 4], alloys: [0, 3], hazard: 0.12,
    traits: ['Calm seas', 'Abyssal vents', 'Floating reefs', 'Tidal forests'],
  },
  jungle: {
    label: 'Jungle world', base: '#2f9e5f', deep: '#14532d', glow: '#86efac',
    band: '#43b06f', samples: [16, 34], fuel: [0, 2], alloys: [0, 2], hazard: 0.22,
    traits: ['Towering canopy', 'Spore meadows', 'Ruined terraces', 'Singing groves'],
  },
  desert: {
    label: 'Desert world', base: '#d9a441', deep: '#7c5410', glow: '#fcd34d',
    band: '#e5b95c', samples: [6, 16], fuel: [0, 3], alloys: [8, 20], hazard: 0.18,
    traits: ['Glass dunes', 'Buried arches', 'Salt flats', 'Wind cathedrals'],
  },
  ice: {
    label: 'Ice world', base: '#bfe6f5', deep: '#5b8db0', glow: '#e0f2fe',
    band: '#d8f1fb', samples: [10, 22], fuel: [4, 12], alloys: [2, 8], hazard: 0.2,
    traits: ['Frozen oceans', 'Cryo-geysers', 'Aurora fields', 'Hollow glaciers'],
  },
  volcanic: {
    label: 'Volcanic world', base: '#c2410c', deep: '#431407', glow: '#fb923c',
    band: '#9a3412', samples: [6, 14], fuel: [8, 18], alloys: [10, 22], hazard: 0.42,
    traits: ['Magma rivers', 'Obsidian plains', 'Ash storms', 'Ember calderas'],
  },
  crystal: {
    label: 'Crystal world', base: '#a855f7', deep: '#581c87', glow: '#d8b4fe',
    band: '#c084fc', samples: [12, 26], fuel: [0, 2], alloys: [14, 30], hazard: 0.26,
    traits: ['Resonant spires', 'Prism caves', 'Singing shards', 'Light wells'],
  },
  barren: {
    label: 'Barren world', base: '#9a8f83', deep: '#44403c', glow: '#d6d3d1',
    band: '#877d70', samples: [3, 10], fuel: [0, 2], alloys: [6, 16], hazard: 0.08,
    traits: ['Impact gardens', 'Dust seas', 'Old battlefields', 'Quiet craters'],
  },
  gas: {
    label: 'Gas giant', base: '#c98bb8', deep: '#6d2b57', glow: '#f0abfc',
    band: '#dda0cc', samples: [4, 12], fuel: [14, 30], alloys: [0, 2], hazard: 0.3,
    traits: ['Storm crowns', 'Ring shepherds', 'Cloud cities (ruined)', 'Deep choirs'],
  },
};

const STAR_CLASSES = [
  { label: 'Amber dwarf', color: '#fbbf24', core: '#fef3c7', r: 7 },
  { label: 'Pale giant', color: '#93c5fd', core: '#eff6ff', r: 10 },
  { label: 'Ember star', color: '#f87171', core: '#fee2e2', r: 8 },
  { label: 'Verdant star', color: '#6ee7b7', core: '#ecfdf5', r: 7 },
  { label: 'Violet star', color: '#c4b5fd', core: '#f5f3ff', r: 9 },
  { label: 'White ember', color: '#e7e5e4', core: '#ffffff', r: 6 },
];

const NAME_HEAD = ['Vel', 'Tor', 'Ana', 'Kesh', 'Mir', 'Ost', 'Rhu', 'Cal', 'Den', 'Ith', 'Vor', 'Sel', 'Ash', 'Nym', 'Kor', 'Tha', 'Eri', 'Lun', 'Ost', 'Bren'];
const NAME_TAIL = ['ara', 'ion', 'ek', 'aris', 'une', 'ora', 'is', 'ath', 'el', 'on', 'ume', 'ira'];
const ROMAN = ['I', 'II', 'III', 'IV'];

export function systemName(rng, used) {
  for (let tries = 0; tries < 60; tries++) {
    const name = rng.pick(NAME_HEAD) + rng.pick(NAME_TAIL);
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  return 'Verge ' + rng.int(100, 999);
}

function makePlanet(rng, systemNameText, index, forceType) {
  const typeKey = forceType || rng.pick(Object.keys(PLANET_TYPES));
  const spec = PLANET_TYPES[typeKey];
  return {
    name: systemNameText + ' ' + ROMAN[index],
    type: typeKey,
    orbit: 92 + index * 74 + rng.range(-10, 14),
    size: typeKey === 'gas' ? rng.range(30, 40) : rng.range(15, 27),
    angle: rng.range(0, Math.PI * 2),
    speed: rng.range(0.008, 0.03) * (rng.chance(0.25) ? -1 : 1),
    traits: rng.shuffle(spec.traits).slice(0, rng.int(1, 2)),
    hazard: Math.min(0.75, spec.hazard + rng.range(-0.05, 0.14)),
    yields: {
      samples: rng.int(spec.samples[0], spec.samples[1]),
      fuel: rng.int(spec.fuel[0], spec.fuel[1]),
      alloys: rng.int(spec.alloys[0], spec.alloys[1]),
    },
    scanned: false,
    surveyed: false,
    extracted: false,
    beaconHere: false,
    seed: rng.int(1, 1e9),
  };
}

export function laneKey(a, b) {
  return a < b ? a + '-' + b : b + '-' + a;
}

export function generateSector(rng) {
  const used = new Set();
  const systems = [];
  // Scatter with a minimum separation so the map reads as a chart, not a spill.
  for (let i = 0; i < SYSTEM_COUNT; i++) {
    let x = 0;
    let y = 0;
    let ok = false;
    for (let tries = 0; tries < 200 && !ok; tries++) {
      x = rng.range(120, WORLD_W - 120);
      y = rng.range(120, WORLD_H - 120);
      ok = systems.every((s) => (s.x - x) ** 2 + (s.y - y) ** 2 > 215 ** 2);
    }
    const star = rng.pick(STAR_CLASSES);
    systems.push({
      id: i,
      name: systemName(rng, used),
      x, y,
      star,
      planets: [],
      outpost: false,
      beacon: false,
      visited: false,
      charted: false,
    });
  }

  // Jump lanes: a spanning tree first (the Verge is always fully reachable),
  // then extra shortcuts between near neighbours.
  const lanes = new Set();
  const inTree = new Set([0]);
  while (inTree.size < systems.length) {
    let best = null;
    for (const a of inTree) {
      for (const s of systems) {
        if (inTree.has(s.id)) continue;
        const d = (s.x - systems[a].x) ** 2 + (s.y - systems[a].y) ** 2;
        if (!best || d < best.d) best = { a, b: s.id, d };
      }
    }
    lanes.add(laneKey(best.a, best.b));
    inTree.add(best.b);
  }
  for (const s of systems) {
    const near = systems
      .filter((o) => o.id !== s.id)
      .map((o) => ({ id: o.id, d: (o.x - s.x) ** 2 + (o.y - s.y) ** 2 }))
      .sort((p, q) => p.d - q.d)
      .slice(0, 3);
    for (const n of near) {
      if (Math.sqrt(n.d) < 430 && rng.chance(0.55)) lanes.add(laneKey(s.id, n.id));
    }
  }
  const adjacency = systems.map(() => []);
  for (const key of lanes) {
    const [a, b] = key.split('-').map(Number);
    adjacency[a].push(b);
    adjacency[b].push(a);
  }

  // Home: the system nearest the western middle of the chart.
  let home = 0;
  let homeD = Infinity;
  for (const s of systems) {
    const d = (s.x - 240) ** 2 + (s.y - WORLD_H / 2) ** 2;
    if (d < homeD) {
      homeD = d;
      home = s.id;
    }
  }
  systems[home].outpost = true;
  systems[home].name = 'Meridian Anchorage';

  // Outposts: spread far apart so resupply is a route-planning problem.
  const outposts = [home];
  const spread = [...systems].sort((a, b) => b.x - a.x);
  for (const s of spread) {
    if (outposts.length >= 7) break;
    if (outposts.every((o) => (systems[o].x - s.x) ** 2 + (systems[o].y - s.y) ** 2 > 620 ** 2)) {
      s.outpost = true;
      outposts.push(s.id);
    }
  }

  // Beacons: hidden in the far reaches, as far from home and each other as
  // the generator can manage.
  const byFar = [...systems]
    .filter((s) => s.id !== home)
    .sort((a, b) => (b.x - systems[home].x) ** 2 + (b.y - systems[home].y) ** 2 - ((a.x - systems[home].x) ** 2 + (a.y - systems[home].y) ** 2));
  const beaconSystems = [];
  for (const s of byFar) {
    if (beaconSystems.length >= BEACON_COUNT) break;
    if (beaconSystems.every((o) => (systems[o].x - s.x) ** 2 + (systems[o].y - s.y) ** 2 > 480 ** 2)) {
      beaconSystems.push(s.id);
    }
  }
  for (const id of beaconSystems) systems[id].beacon = true;

  // Planets last, so the world's shape never depends on their dice.
  for (const s of systems) {
    const count = rng.int(1, 4);
    for (let i = 0; i < count; i++) s.planets.push(makePlanet(rng, s.name, i));
    if (s.beacon) {
      const host = s.planets[0];
      host.beaconHere = true;
      host.traits = ['Ancient signal', ...host.traits.slice(0, 1)];
    }
  }

  return { systems, lanes: [...lanes].map((k) => k.split('-').map(Number)), adjacency, home, beaconSystems };
}
