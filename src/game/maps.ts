import type { MapBlock, MapDefinition } from './types';

function wall(
  id: string,
  x: number,
  z: number,
  w: number,
  h: number,
  d: number,
  material: MapBlock['material'] = 'concrete',
  y = 0,
): MapBlock {
  return { id, x, y, z, w, h, d, material };
}

function jersey(id: string, x: number, z: number, axis: 'x' | 'z' = 'x', len = 4.2, y = 0): MapBlock {
  return {
    id,
    x,
    y,
    z,
    w: axis === 'x' ? len : 0.85,
    h: 1.05,
    d: axis === 'x' ? 0.85 : len,
    material: 'jersey',
  };
}

function sandbag(id: string, x: number, z: number, axis: 'x' | 'z' = 'x', len = 3.8, y = 0): MapBlock {
  return {
    id,
    x,
    y,
    z,
    w: axis === 'x' ? len : 0.95,
    h: 0.92,
    d: axis === 'x' ? 0.95 : len,
    material: 'sandbag',
  };
}

function container(
  id: string,
  x: number,
  z: number,
  axis: 'x' | 'z',
  colorVariant: NonNullable<MapBlock['colorVariant']> = 'rust',
  len = 9.2,
  y = 0,
): MapBlock {
  return {
    id,
    x,
    y,
    z,
    w: axis === 'x' ? len : 2.8,
    h: 2.85,
    d: axis === 'x' ? 2.8 : len,
    material: 'container',
    colorVariant,
  };
}

function crate(id: string, x: number, z: number, size = 1.6, y = 0): MapBlock {
  return { id, x, y, z, w: size, h: size, d: size, material: 'wood' };
}

function catwalk(id: string, x: number, z: number, w: number, d: number, y = 3.6): MapBlock {
  return { id, x, y, z, w, h: 0.32, d, material: 'catwalk', walkable: true };
}

/** Generate a multi-step solid staircase from y=0 up to targetY along a cardinal axis. */
function makeStaircase(
  prefix: string,
  startX: number,
  startZ: number,
  dir: 'px' | 'nx' | 'pz' | 'nz',
  width: number,
  targetY: number,
  steps = 9,
  tread = 1.0,
): MapBlock[] {
  const out: MapBlock[] = [];
  const stepH = targetY / steps;
  for (let i = 0; i < steps; i++) {
    const h = stepH * (i + 1);
    const dist = tread * (i + 0.5);
    let x = startX;
    let z = startZ;
    let w = width;
    let d = tread;
    if (dir === 'px') {
      x = startX + dist;
      w = tread;
      d = width;
    } else if (dir === 'nx') {
      x = startX - dist;
      w = tread;
      d = width;
    } else if (dir === 'pz') {
      z = startZ + dist;
      w = width;
      d = tread;
    } else {
      z = startZ - dist;
      w = width;
      d = tread;
    }
    out.push({
      id: `${prefix}-s${i}`,
      x,
      y: 0,
      z,
      w,
      h,
      d,
      material: 'stair',
      walkable: true,
    });
  }
  return out;
}

const crossfireBlocks: MapBlock[] = [
  // Expanded 156x156 perimeter masonry/concrete complex boundaries
  wall('p-n', 0, -78, 160, 8.2, 3.2, 'stone'),
  wall('p-s', 0, 78, 160, 8.2, 3.2, 'stone'),
  wall('p-w', -78, 0, 3.2, 8.2, 154, 'stone'),
  wall('p-e', 78, 0, 3.2, 8.2, 154, 'stone'),

  // Distant exterior skyline landmarks (outside arena perimeter, zero shadow cost)
  { ...wall('sky-nw', -96, -94, 20, 36, 20, 'stone'), noShadow: true },
  { ...wall('sky-nw-top', -96, -94, 22, 2.5, 22, 'floor_trim', 36), noShadow: true },
  { ...wall('sky-ne', 96, -88, 18, 28, 18, 'concrete'), noShadow: true },
  { ...wall('sky-sw', -98, 72, 20, 24, 26, 'stone'), noShadow: true },
  { ...wall('sky-se', 96, 80, 18, 30, 20, 'concrete'), noShadow: true },
  { ...wall('sky-n-crane', 0, -90, 68, 3.5, 5, 'steel', 24), noShadow: true },
  { ...wall('sky-n-mast-l', -30, -90, 4, 26, 4, 'steel'), noShadow: true },
  { ...wall('sky-n-mast-r', 30, -90, 4, 26, 4, 'steel'), noShadow: true },

  // === SPAWN SECTORS (Attackers Alpha South, Defenders Beta North) ===
  wall('sp-a-l', -20, 52, 12, 4.4, 2.4, 'concrete'),
  wall('sp-a-r', 20, 52, 12, 4.4, 2.4, 'concrete'),
  jersey('sp-a-j1', -6, 48, 'x', 4.4),
  jersey('sp-a-j2', 6, 48, 'x', 4.4),
  container('sp-a-cont', -40, 48, 'x', 'navy', 10),
  sandbag('sp-a-sb', 40, 48, 'x', 4.8),

  wall('sp-b-l', -20, -52, 12, 4.4, 2.4, 'concrete'),
  wall('sp-b-r', 20, -52, 12, 4.4, 2.4, 'concrete'),
  jersey('sp-b-j1', -6, -48, 'x', 4.4),
  jersey('sp-b-j2', 6, -48, 'x', 4.4),
  container('sp-b-cont', 40, -48, 'x', 'rust', 10),
  sandbag('sp-b-sb', -40, -48, 'x', 4.8),

  // === CONTESTED MID CORRIDOR (Framed around burned-out armored MRAP at 0,0) ===
  wall('mid-pil-nw', -15, -15, 2.8, 7.6, 2.8, 'pillar'),
  wall('mid-pil-ne', 15, -15, 2.8, 7.6, 2.8, 'pillar'),
  wall('mid-pil-sw', -15, 15, 2.8, 7.6, 2.8, 'pillar'),
  wall('mid-pil-se', 15, 15, 2.8, 7.6, 2.8, 'pillar'),
  jersey('mid-j-n', 0, -11, 'x', 5.2),
  jersey('mid-j-s', 0, 11, 'x', 5.2),
  sandbag('mid-sb-w', -10, 0, 'z', 5.0),
  sandbag('mid-sb-e', 10, 0, 'z', 5.0),

  // === ELEVATED STEEL CATWALKS, BRIDGES & STAIRCASES ===
  catwalk('cw-west', -24, 0, 5.2, 44, 3.6),
  catwalk('cw-east', 24, 0, 5.2, 44, 3.6),
  wall('cw-wp1', -24, -19, 0.9, 3.6, 0.9, 'steel'),
  wall('cw-wp2', -24, 0, 0.9, 3.6, 0.9, 'steel'),
  wall('cw-wp3', -24, 19, 0.9, 3.6, 0.9, 'steel'),
  wall('cw-ep1', 24, -19, 0.9, 3.6, 0.9, 'steel'),
  wall('cw-ep2', 24, 0, 0.9, 3.6, 0.9, 'steel'),
  wall('cw-ep3', 24, 19, 0.9, 3.6, 0.9, 'steel'),
  catwalk('cw-bridge-n', 0, -17, 44, 4.4, 3.6),
  catwalk('cw-bridge-s', 0, 17, 44, 4.4, 3.6),
  wall('cw-bn-rail-w', -14, -19, 10, 0.95, 0.25, 'steel', 3.92),
  wall('cw-bn-rail-e', 14, -19, 10, 0.95, 0.25, 'steel', 3.92),
  wall('cw-bs-rail-w', -14, 19, 10, 0.95, 0.25, 'steel', 3.92),
  wall('cw-bs-rail-e', 14, 19, 10, 0.95, 0.25, 'steel', 3.92),

  ...makeStaircase('st-ws', -24, 31, 'nz', 4.6, 3.6, 9, 1.0),
  ...makeStaircase('st-wn', -24, -31, 'pz', 4.6, 3.6, 9, 1.0),
  ...makeStaircase('st-es', 24, 31, 'nz', 4.6, 3.6, 9, 1.0),
  ...makeStaircase('st-en', 24, -31, 'pz', 4.6, 3.6, 9, 1.0),

  // === BOMB SITE B (West Reinforced Warehouse & Loading Bay, B Tunnels entry) ===
  container('w-c1', -48, -26, 'z', 'rust', 11),
  container('w-c3', -48, 26, 'z', 'olive', 11),
  container('w-c4', -62, -14, 'x', 'slate', 10),
  container('w-c5', -62, 14, 'x', 'rust', 10),
  // Warehouse framing walls & roof beam (B Tunnels overhang)
  wall('w-cor-1', -35, -16, 2.2, 4.6, 14, 'concrete'),
  wall('w-cor-2', -35, 16, 2.2, 4.6, 14, 'concrete'),
  wall('b-overhang', -52, 0, 18, 0.6, 16, 'steel', 6.4),
  jersey('w-j1', -37, -3, 'z', 4.0),
  jersey('w-j2', -58, -36, 'x', 4.4),
  jersey('w-j3', -58, 36, 'x', 4.4),
  crate('w-cr1', -42, -16, 1.7),
  crate('w-cr2', -42, 16, 1.7),
  crate('w-cr3', -62, 0, 1.9),
  sandbag('w-sb1', -54, -18, 'z', 3.6),
  sandbag('w-sb2', -54, 18, 'z', 3.6),

  // === BOMB SITE A (East Sunlit Industrial Courtyard & A Long Lane) ===
  wall('e-wall-n', 58, -28, 3.0, 6.4, 24, 'stone'),
  wall('e-wall-s', 58, 28, 3.0, 6.4, 24, 'stone'),
  wall('e-pil-1', 42, -32, 2.6, 6.0, 2.6, 'pillar'),
  wall('e-pil-2', 42, -12, 2.6, 6.0, 2.6, 'pillar'),
  wall('e-pil-3', 42, 12, 2.6, 6.0, 2.6, 'pillar'),
  wall('e-pil-4', 42, 32, 2.6, 6.0, 2.6, 'pillar'),
  jersey('e-j1', 50, -24, 'x', 4.4),
  jersey('e-j2', 50, 24, 'x', 4.4),
  sandbag('e-sb1', 35, -20, 'x', 4.2),
  sandbag('e-sb2', 35, 20, 'x', 4.2),
  container('e-c1', 68, 0, 'z', 'slate', 12),
  crate('e-cr1', 62, -18, 1.8),
  crate('e-cr2', 62, 18, 1.8),
  crate('e-cr3', 48, 2, 1.75),
  crate('e-cr4', 46.2, 2, 1.45),

  // North/south connector cover for clean cross-lane pacing
  jersey('mid-fn-w', -10, -35, 'x', 4.0),
  jersey('mid-fn-e', 10, -35, 'x', 4.0),
  jersey('mid-fs-w', -10, 35, 'x', 4.0),
  jersey('mid-fs-e', 10, 35, 'x', 4.0),
  sandbag('mid-fn-c', 0, -29, 'x', 4.2),
  sandbag('mid-fs-c', 0, 29, 'x', 4.2),
];

const foundryBlocks: MapBlock[] = [
  wall('f-pn', 0, -72, 148, 8.2, 3.0, 'concrete'),
  wall('f-ps', 0, 72, 148, 8.2, 3.0, 'concrete'),
  wall('f-pw', -72, 0, 3.0, 8.2, 142, 'concrete'),
  wall('f-pe', 72, 0, 3.0, 8.2, 142, 'concrete'),

  { ...wall('f-stack-1', -86, -80, 9, 44, 9, 'steel'), noShadow: true },
  { ...wall('f-stack-2', 86, -78, 10, 38, 10, 'steel'), noShadow: true },
  { ...wall('f-gantry-sky', 0, -84, 96, 4.5, 6, 'steel', 28), noShadow: true },

  container('f-sa1', -18, 48, 'x', 'slate', 10),
  container('f-sa2', 18, 48, 'x', 'navy', 10),
  container('f-sb1', -18, -48, 'x', 'rust', 10),
  container('f-sb2', 18, -48, 'x', 'slate', 10),
  jersey('f-saj', 0, 42, 'x', 5.2),
  jersey('f-sbj', 0, -42, 'x', 5.2),

  wall('f-bay-w', -20, 0, 3.4, 7.2, 24, 'steel'),
  wall('f-bay-e', 20, 0, 3.4, 7.2, 24, 'steel'),
  catwalk('f-cw-w', -16, 0, 5.2, 46, 3.6),
  catwalk('f-cw-e', 16, 0, 5.2, 46, 3.6),
  catwalk('f-br-m', 0, 0, 32, 5.6, 3.6),
  ...makeStaircase('f-st-ws', -16, 32, 'nz', 4.6, 3.6, 9, 1.0),
  ...makeStaircase('f-st-en', 16, -32, 'pz', 4.6, 3.6, 9, 1.0),

  jersey('f-mj1', 0, -14, 'x', 5.0),
  jersey('f-mj2', 0, 14, 'x', 5.0),

  container('f-wc1', -46, -24, 'x', 'olive', 12),
  container('f-wc3', -46, 24, 'x', 'slate', 12),
  container('f-ec1', 46, -24, 'x', 'navy', 12),
  container('f-ec3', 46, 24, 'x', 'rust', 12),
  wall('f-wp1', -32, -32, 2.8, 6.4, 2.8, 'pillar'),
  wall('f-wp2', -32, 32, 2.8, 6.4, 2.8, 'pillar'),
  wall('f-ep1', 32, -32, 2.8, 6.4, 2.8, 'pillar'),
  wall('f-ep2', 32, 32, 2.8, 6.4, 2.8, 'pillar'),
  sandbag('f-wsb', -32, 0, 'z', 5.0),
  sandbag('f-esb', 32, 0, 'z', 5.0),
  crate('f-cr1', -54, -8, 1.75),
  crate('f-cr2', 54, 8, 1.75),
];

const alpineBlocks: MapBlock[] = [
  wall('al-pn', 0, -72, 148, 6.8, 3.2, 'snow_rock'),
  wall('al-ps', 0, 72, 148, 6.8, 3.2, 'snow_rock'),
  wall('al-pw', -72, 0, 3.2, 6.8, 142, 'snow_rock'),
  wall('al-pe', 72, 0, 3.2, 6.8, 142, 'snow_rock'),

  { ...wall('al-peak-1', -88, -86, 48, 38, 28, 'snow_rock'), noShadow: true },
  { ...wall('al-peak-2', 86, -82, 44, 44, 30, 'snow_rock'), noShadow: true },
  { ...wall('al-peak-3', 0, -92, 56, 32, 24, 'snow_rock'), noShadow: true },
  { ...wall('al-radar', 80, 76, 10, 26, 10, 'concrete'), noShadow: true },

  wall('al-sa-1', -18, 48, 12, 4.0, 2.6, 'concrete'),
  wall('al-sa-2', 18, 48, 12, 4.0, 2.6, 'concrete'),
  wall('al-sb-1', -18, -48, 12, 4.0, 2.6, 'concrete'),
  wall('al-sb-2', 18, -48, 12, 4.0, 2.6, 'concrete'),

  wall('al-bk-w', -12, 0, 2.8, 4.0, 20, 'concrete'),
  wall('al-bk-e', 12, 0, 2.8, 4.0, 20, 'concrete'),
  catwalk('al-deck', 0, 0, 26, 14, 4.0),
  ...makeStaircase('al-st-s', 0, 16, 'nz', 5.0, 4.0, 10, 0.9),
  ...makeStaircase('al-st-n', 0, -16, 'pz', 5.0, 4.0, 10, 0.9),

  container('al-cw1', -44, -18, 'z', 'navy', 10),
  container('al-cw2', -44, 18, 'z', 'rust', 10),
  container('al-ce1', 44, -18, 'z', 'slate', 10),
  container('al-ce2', 44, 18, 'z', 'olive', 10),
  jersey('al-j1', -26, -24, 'x', 5.0),
  jersey('al-j2', 26, -24, 'x', 5.0),
  jersey('al-j3', -26, 24, 'x', 5.0),
  jersey('al-j4', 26, 24, 'x', 5.0),
  sandbag('al-sb1', -44, 0, 'x', 4.8),
  sandbag('al-sb2', 44, 0, 'x', 4.8),
  wall('al-p1', -30, 0, 2.6, 5.5, 2.6, 'pillar'),
  wall('al-p2', 30, 0, 2.6, 5.5, 2.6, 'pillar'),
  crate('al-cr1', -54, 0, 1.8),
  crate('al-cr2', 54, 0, 1.8),
];

export const BUILTIN_MAPS: MapDefinition[] = [
  {
    id: 'crossfire-sector',
    name: 'Crossfire Sector',
    subtitle: 'Tournament 156m 3-lane Bomb Defusal arena with wrecked MRAP, Sedan, and Cargo Truck',
    biome: 'desert',
    width: 156,
    depth: 156,
    theme: {
      skyTop: 0x265c96,
      skyHorizon: 0xcabaa0,
      fogColor: 0xcabaa0,
      fogDensity: 0.002,
      groundColor: 0x9b8a71,
      groundSecondary: 0x6f614d,
      sunColor: 0xffeed0,
      sunIntensity: 2.35,
      sunPosition: [74, 88, 44],
      hemiSky: 0x8fb8de,
      hemiGround: 0x5c4f3d,
      hemiIntensity: 0.85,
      ambientRimColor: 0xcfa475,
      primaryWallColor: 0xb09e84,
      secondaryWallColor: 0x7b6d5a,
      trimColor: 0x4b4135,
      accentColor: 0xb84c2e,
    },
    blocks: crossfireBlocks,
    vehicles: [
      { id: 'mrap-mid', kind: 'mrap', x: 0, z: 0, yaw: 0.58, hasSmoke: true, label: 'Mid Wreck' },
      { id: 'sedan-a', kind: 'sedan', x: 48, z: 22, yaw: -0.35, hasSmoke: false, label: 'Site A Approach' },
      { id: 'truck-b', kind: 'cargo_truck', x: -50, z: -2, yaw: 0.18, hasSmoke: true, label: 'Site B Bay' },
    ],
    stencils: [
      { id: 'st-a-long', text: 'A', x: 56.4, y: 3.1, z: -28, rotY: -Math.PI / 2, width: 4.5, height: 4.5, color: '#d92626' },
      { id: 'st-a-sign', text: 'SITE A →', x: 26, y: 2.2, z: 50.6, rotY: Math.PI, width: 6.5, height: 2.2, color: '#e8c454' },
      { id: 'st-b-bay', text: 'B', x: -33.8, y: 2.6, z: -16, rotY: Math.PI / 2, width: 4.0, height: 4.0, color: '#d92626' },
      { id: 'st-b-sign', text: '← SITE B', x: -26, y: 2.2, z: 50.6, rotY: Math.PI, width: 6.5, height: 2.2, color: '#e8c454' },
      { id: 'st-mid', text: 'MID', x: 0, y: 3.6, z: -76.2, rotY: 0, width: 9.0, height: 3.2, color: '#f4f1ea' },
    ],
    bombSites: [
      { id: 'A', label: 'Site A Courtyard', x: 52, z: 0, radius: 11.5 },
      { id: 'B', label: 'Site B Warehouse', x: -52, z: 0, radius: 11.5 },
    ],
    alphaSpawns: [
      { x: 0, y: 0, z: 62, yaw: 0 },
      { x: -12, y: 0, z: 64, yaw: 0 },
      { x: 12, y: 0, z: 64, yaw: 0 },
      { x: -28, y: 0, z: 60, yaw: -0.15 },
      { x: 28, y: 0, z: 60, yaw: 0.15 },
      { x: -50, y: 0, z: 60, yaw: -0.25 },
      { x: 50, y: 0, z: 60, yaw: 0.25 },
    ],
    betaSpawns: [
      { x: 0, y: 0, z: -62, yaw: Math.PI },
      { x: 12, y: 0, z: -64, yaw: Math.PI },
      { x: -12, y: 0, z: -64, yaw: Math.PI },
      { x: 28, y: 0, z: -60, yaw: Math.PI - 0.15 },
      { x: -28, y: 0, z: -60, yaw: Math.PI + 0.15 },
      { x: 50, y: 0, z: -60, yaw: Math.PI - 0.25 },
      { x: -50, y: 0, z: -60, yaw: Math.PI + 0.25 },
    ],
    objectives: [
      { id: 'mid', label: 'Mid Wreck', x: 0, z: 0, radius: 18 },
      { id: 'site-b', label: 'Site B · Bay', x: -52, z: 0, radius: 22 },
      { id: 'site-a', label: 'Site A · Long', x: 52, z: 0, radius: 22 },
      { id: 'alpha-base', label: 'Attackers Spawn', x: 0, z: 60, radius: 18 },
      { id: 'beta-base', label: 'Defenders Spawn', x: 0, z: -60, radius: 18 },
    ],
  },
  {
    id: 'foundry-yard',
    name: 'Foundry Yard',
    subtitle: 'Expanded 144m industrial freight compound with smoking armored wreck & steel gantries',
    biome: 'industrial',
    width: 144,
    depth: 144,
    theme: {
      skyTop: 0x355473,
      skyHorizon: 0xaabac9,
      fogColor: 0xaabac9,
      fogDensity: 0.002,
      groundColor: 0x4e545c,
      groundSecondary: 0x3b4047,
      sunColor: 0xfff0d6,
      sunIntensity: 2.5,
      sunPosition: [54, 78, -46],
      hemiSky: 0xaacae8,
      hemiGround: 0x40464e,
      hemiIntensity: 1.05,
      ambientRimColor: 0xd98a45,
      primaryWallColor: 0x67707a,
      secondaryWallColor: 0x464d56,
      trimColor: 0xc26e2b,
      accentColor: 0xd97d29,
    },
    blocks: foundryBlocks,
    vehicles: [
      { id: 'f-mrap', kind: 'mrap', x: 0, z: 18, yaw: -0.42, hasSmoke: true, label: 'Mid Yard' },
      { id: 'f-truck', kind: 'cargo_truck', x: -46, z: 0, yaw: 0.08, hasSmoke: false, label: 'West Freight' },
      { id: 'f-sedan', kind: 'sedan', x: 48, z: 0, yaw: 1.15, hasSmoke: true, label: 'East Freight' },
    ],
    stencils: [
      { id: 'f-st-a', text: 'A', x: 21.8, y: 3.4, z: 0, rotY: Math.PI / 2, width: 4.5, height: 4.5, color: '#d97d29' },
      { id: 'f-st-b', text: 'B', x: -21.8, y: 3.4, z: 0, rotY: -Math.PI / 2, width: 4.5, height: 4.5, color: '#d97d29' },
    ],
    bombSites: [
      { id: 'A', label: 'Site A East Dock', x: 48, z: 0, radius: 11.5 },
      { id: 'B', label: 'Site B West Dock', x: -48, z: 0, radius: 11.5 },
    ],
    alphaSpawns: [
      { x: 0, y: 0, z: 58, yaw: 0 },
      { x: -14, y: 0, z: 58, yaw: 0 },
      { x: 14, y: 0, z: 58, yaw: 0 },
      { x: -42, y: 0, z: 54, yaw: -0.2 },
      { x: 42, y: 0, z: 54, yaw: 0.2 },
    ],
    betaSpawns: [
      { x: 0, y: 0, z: -58, yaw: Math.PI },
      { x: 14, y: 0, z: -58, yaw: Math.PI },
      { x: -14, y: 0, z: -58, yaw: Math.PI },
      { x: 42, y: 0, z: -54, yaw: Math.PI - 0.2 },
      { x: -42, y: 0, z: -54, yaw: Math.PI + 0.2 },
    ],
    objectives: [
      { id: 'f-mid', label: 'Loading Bay', x: 0, z: 0, radius: 18 },
      { id: 'f-west', label: 'Site B · Freight', x: -48, z: 0, radius: 22 },
      { id: 'f-east', label: 'Site A · Freight', x: 48, z: 0, radius: 22 },
    ],
  },
  {
    id: 'alpine-relay',
    name: 'Alpine Relay',
    subtitle: 'Expanded 144m high-altitude radar complex with central bridge & stranded MRAP',
    biome: 'alpine',
    width: 144,
    depth: 144,
    theme: {
      skyTop: 0x336aa3,
      skyHorizon: 0xd4e2f0,
      fogColor: 0xd4e2f0,
      fogDensity: 0.0018,
      groundColor: 0xd2dae2,
      groundSecondary: 0x8e9ba8,
      sunColor: 0xfff8ed,
      sunIntensity: 2.55,
      sunPosition: [-58, 82, 44],
      hemiSky: 0xb8d8f7,
      hemiGround: 0x5c6b7a,
      hemiIntensity: 1.08,
      ambientRimColor: 0x6ca6d9,
      primaryWallColor: 0x707a85,
      secondaryWallColor: 0x4b545f,
      trimColor: 0x2f3640,
      accentColor: 0xd45b33,
    },
    blocks: alpineBlocks,
    vehicles: [
      { id: 'al-mrap', kind: 'mrap', x: 0, z: 22, yaw: 0.35, hasSmoke: true, label: 'South Gate' },
      { id: 'al-truck', kind: 'cargo_truck', x: 46, z: 0, yaw: -0.25, hasSmoke: false, label: 'East Relay' },
    ],
    bombSites: [
      { id: 'A', label: 'Site A East Pad', x: 48, z: 0, radius: 11.5 },
      { id: 'B', label: 'Site B West Pad', x: -48, z: 0, radius: 11.5 },
    ],
    alphaSpawns: [
      { x: 0, y: 0, z: 58, yaw: 0 },
      { x: -16, y: 0, z: 58, yaw: 0 },
      { x: 16, y: 0, z: 58, yaw: 0 },
      { x: -42, y: 0, z: 54, yaw: -0.2 },
      { x: 42, y: 0, z: 54, yaw: 0.2 },
    ],
    betaSpawns: [
      { x: 0, y: 0, z: -58, yaw: Math.PI },
      { x: 16, y: 0, z: -58, yaw: Math.PI },
      { x: -16, y: 0, z: -58, yaw: Math.PI },
      { x: 42, y: 0, z: -54, yaw: Math.PI - 0.2 },
      { x: -42, y: 0, z: -54, yaw: Math.PI + 0.2 },
    ],
    objectives: [
      { id: 'al-mid', label: 'Bunker Bridge', x: 0, z: 0, radius: 18 },
      { id: 'al-west', label: 'Site B · West', x: -48, z: 0, radius: 22 },
      { id: 'al-east', label: 'Site A · East', x: 48, z: 0, radius: 22 },
    ],
  },
];

export function getMapById(id: string, customMaps: MapDefinition[] = []): MapDefinition {
  const all = [...BUILTIN_MAPS, ...customMaps];
  return all.find((m) => m.id === id) ?? BUILTIN_MAPS[0];
}
