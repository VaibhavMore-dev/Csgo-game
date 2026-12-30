import * as THREE from 'three';
import type { ArenaTheme, BlockMaterialType, MapBlock } from './types';
import type { SkinSpec } from './weapons';

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function addNoise(ctx: CanvasRenderingContext2D, size: number, amount: number) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function configureTex(tex: THREE.CanvasTexture, isColor: boolean, maxAniso: number, repeatX = 1, repeatY = repeatX) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, maxAniso);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export interface MaterialLibrary {
  ground: THREE.MeshStandardMaterial;
  outerGround: THREE.MeshStandardMaterial;
  blocks: Record<BlockMaterialType, THREE.Material>;
  containers: Record<NonNullable<MapBlock['colorVariant']>, THREE.Material>;
  dispose: () => void;
}

export function createArenaMaterials(
  theme: ArenaTheme,
  biome: 'desert' | 'industrial' | 'alpine',
  maxAniso: number,
): MaterialLibrary {
  const disposables: THREE.Texture[] = [];
  const mats: THREE.Material[] = [];

  const trackTex = (t: THREE.CanvasTexture) => {
    disposables.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  // === Shared grayscale micro-pitting bump/roughness texture ===
  const [gb, gbctx] = makeCanvas(256);
  gbctx.fillStyle = '#808080';
  gbctx.fillRect(0, 0, 256, 256);
  gbctx.strokeStyle = '#383838';
  gbctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    gbctx.beginPath();
    gbctx.moveTo(i, 0);
    gbctx.lineTo(i, 256);
    gbctx.stroke();
    gbctx.beginPath();
    gbctx.moveTo(0, i);
    gbctx.lineTo(256, i);
    gbctx.stroke();
  }
  addNoise(gbctx, 256, 44);
  const sharedBump = trackTex(configureTex(new THREE.CanvasTexture(gb), false, maxAniso, 2));

  // === Ground (tactical poured concrete / weathered asphalt tiles scaled for 144m arena) ===
  const [gc, gctx] = makeCanvas(512);
  gctx.fillStyle = hexToCss(theme.groundColor);
  gctx.fillRect(0, 0, 512, 512);
  const step = 128;
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      const tint = (Math.random() - 0.5) * 18;
      gctx.fillStyle = tint > 0 ? `rgba(255,250,240,${tint / 220})` : `rgba(20,22,26,${-tint / 180})`;
      gctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      gctx.strokeStyle = hexToCss(theme.groundSecondary);
      gctx.lineWidth = 3;
      gctx.strokeRect(x, y, step, step);
    }
  }
  if (biome === 'industrial') {
    gctx.strokeStyle = 'rgba(217,125,41,0.22)';
    gctx.lineWidth = 8;
    gctx.strokeRect(10, 10, 492, 492);
  }
  addNoise(gctx, 512, biome === 'alpine' ? 16 : 26);

  const gMap = trackTex(configureTex(new THREE.CanvasTexture(gc), true, maxAniso, 20));
  const gBump = trackTex(configureTex(new THREE.CanvasTexture(gb), false, maxAniso, 20));
  const ground = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gMap,
      bumpMap: gBump,
      bumpScale: 0.055,
      roughness: biome === 'industrial' ? 0.62 : biome === 'alpine' ? 0.86 : 0.88,
      metalness: biome === 'industrial' ? 0.14 : 0.02,
    }),
  );

  const outerGround = trackMat(
    new THREE.MeshStandardMaterial({
      color: theme.groundSecondary,
      roughness: 0.96,
      metalness: 0,
    }),
  );

  // === Primary Stone Masonry ===
  const [sc, sctx] = makeCanvas(256);
  sctx.fillStyle = hexToCss(theme.primaryWallColor);
  sctx.fillRect(0, 0, 256, 256);
  const wg = sctx.createLinearGradient(0, 0, 0, 256);
  wg.addColorStop(0, 'rgba(255,250,238,0.06)');
  wg.addColorStop(0.68, 'rgba(0,0,0,0)');
  wg.addColorStop(1, 'rgba(30,24,16,0.32)');
  sctx.fillStyle = wg;
  sctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    const offset = row % 2 === 0 ? 0 : 32;
    for (let x = -32; x < 288; x += 64) {
      const shade = (Math.random() - 0.5) * 28;
      sctx.fillStyle = shade > 0 ? `rgba(255,244,220,${shade / 130})` : `rgba(25,20,14,${-shade / 110})`;
      sctx.fillRect(x + offset + 2, y + 2, 60, 28);
      sctx.strokeStyle = 'rgba(28,22,15,0.34)';
      sctx.lineWidth = 2;
      sctx.strokeRect(x + offset, y, 64, 32);
    }
  }
  addNoise(sctx, 256, 26);
  const stoneTex = trackTex(configureTex(new THREE.CanvasTexture(sc), true, maxAniso, 3, 1.5));
  const stone = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stoneTex,
      bumpMap: sharedBump,
      bumpScale: 0.09,
      roughness: 0.87,
      metalness: 0.03,
    }),
  );

  // === Weathered Poured Concrete ===
  const [cc, cctx] = makeCanvas(256);
  cctx.fillStyle = hexToCss(theme.secondaryWallColor);
  cctx.fillRect(0, 0, 256, 256);
  const cg = cctx.createLinearGradient(0, 0, 0, 256);
  cg.addColorStop(0, 'rgba(255,255,255,0.05)');
  cg.addColorStop(0.75, 'rgba(0,0,0,0)');
  cg.addColorStop(1, 'rgba(0,0,0,0.28)');
  cctx.fillStyle = cg;
  cctx.fillRect(0, 0, 256, 256);
  cctx.strokeStyle = 'rgba(0,0,0,0.32)';
  cctx.lineWidth = 3;
  cctx.strokeRect(4, 4, 248, 120);
  cctx.strokeRect(4, 132, 248, 120);
  cctx.fillStyle = 'rgba(0,0,0,0.42)';
  [28, 228].forEach((x) => {
    [32, 96, 160, 224].forEach((y) => {
      cctx.beginPath();
      cctx.arc(x, y, 4, 0, Math.PI * 2);
      cctx.fill();
    });
  });
  addNoise(cctx, 256, 30);
  const concTex = trackTex(configureTex(new THREE.CanvasTexture(cc), true, maxAniso, 1));
  const concrete = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: concTex,
      bumpMap: sharedBump,
      bumpScale: 0.065,
      roughness: 0.82,
      metalness: 0.06,
    }),
  );

  // === Concrete Jersey Barrier (weathered grey with hazard top trim stripe) ===
  const [jc, jctx] = makeCanvas(256);
  jctx.fillStyle = '#767c82';
  jctx.fillRect(0, 0, 256, 256);
  const jg = jctx.createLinearGradient(0, 0, 0, 256);
  jg.addColorStop(0, 'rgba(255,255,255,0.12)');
  jg.addColorStop(0.7, 'rgba(0,0,0,0)');
  jg.addColorStop(1, 'rgba(24,22,20,0.38)');
  jctx.fillStyle = jg;
  jctx.fillRect(0, 0, 256, 256);
  // Subtle industrial caution stencil stripe
  jctx.fillStyle = '#c2702f';
  jctx.fillRect(0, 14, 256, 14);
  jctx.fillStyle = '#1f2328';
  for (let x = 0; x < 256; x += 32) {
    jctx.fillRect(x, 14, 14, 14);
  }
  addNoise(jctx, 256, 28);
  const jerseyTex = trackTex(configureTex(new THREE.CanvasTexture(jc), true, maxAniso, 1));
  const jersey = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: jerseyTex,
      bumpMap: sharedBump,
      bumpScale: 0.07,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );

  // === Corrugated Steel Shipping Container builder ===
  const makeContainerMat = (baseHex: string, stencilHex: string) => {
    const [kc, kctx] = makeCanvas(256);
    kctx.fillStyle = baseHex;
    kctx.fillRect(0, 0, 256, 256);
    // Deep vertical corrugations
    for (let x = 0; x < 256; x += 16) {
      kctx.fillStyle = x % 32 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.22)';
      kctx.fillRect(x, 0, 8, 256);
    }
    // Structural outer rail frame & corner castings
    kctx.strokeStyle = 'rgba(18,22,26,0.58)';
    kctx.lineWidth = 14;
    kctx.strokeRect(7, 7, 242, 242);
    // Subtle weathering & rust along bottom edge
    const rg = kctx.createLinearGradient(0, 190, 0, 256);
    rg.addColorStop(0, 'rgba(65,35,20,0)');
    rg.addColorStop(1, 'rgba(55,28,16,0.34)');
    kctx.fillStyle = rg;
    kctx.fillRect(0, 190, 256, 66);
    // Clean stencil plate
    kctx.fillStyle = stencilHex;
    kctx.fillRect(30, 38, 66, 10);
    kctx.fillRect(30, 56, 40, 6);
    addNoise(kctx, 256, 16);

    const kTex = trackTex(configureTex(new THREE.CanvasTexture(kc), true, maxAniso, 2, 1));
    // Bump map matching corrugation ribs
    const [kb, kbctx] = makeCanvas(256);
    for (let x = 0; x < 256; x += 16) {
      kbctx.fillStyle = x % 32 === 0 ? '#d8d8d8' : '#3a3a3a';
      kbctx.fillRect(x, 0, 8, 256);
      kbctx.fillStyle = '#888';
      kbctx.fillRect(x + 8, 0, 8, 256);
    }
    const kBump = trackTex(configureTex(new THREE.CanvasTexture(kb), false, maxAniso, 2, 1));
    return trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: kTex,
        bumpMap: kBump,
        bumpScale: 0.14,
        roughness: 0.44,
        metalness: 0.72,
      }),
    );
  };

  const containers: MaterialLibrary['containers'] = {
    rust: makeContainerMat('#7a3428', '#e6cfb8'),
    navy: makeContainerMat('#29455e', '#d6e3ef'),
    olive: makeContainerMat('#465239', '#dde0d1'),
    slate: makeContainerMat('#414a54', '#ced5dc'),
    sand: makeContainerMat('#8a7554', '#ede2cf'),
  };

  // === Woven Sandbag Wall ===
  const [sbc, sbctx] = makeCanvas(256);
  sbctx.fillStyle = '#9c8968';
  sbctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 6; row++) {
    const y = row * 42;
    const off = row % 2 === 0 ? 0 : 32;
    for (let x = -32; x < 288; x += 64) {
      sbctx.fillStyle = `rgba(${150 + Math.random() * 25}, ${130 + Math.random() * 20}, ${96 + Math.random() * 18}, 0.9)`;
      sbctx.beginPath();
      sbctx.roundRect(x + off + 3, y + 4, 58, 34, 12);
      sbctx.fill();
      sbctx.strokeStyle = 'rgba(42,32,20,0.52)';
      sbctx.lineWidth = 3;
      sbctx.stroke();
    }
  }
  addNoise(sbctx, 256, 24);
  const sandbagTex = trackTex(configureTex(new THREE.CanvasTexture(sbc), true, maxAniso, 1.5, 1));
  const sandbag = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: sandbagTex,
      bumpMap: sharedBump,
      bumpScale: 0.1,
      roughness: 0.94,
      metalness: 0.01,
    }),
  );

  // === Steel Diamond-Plate Catwalk & Stairs ===
  const [cwc, cwctx] = makeCanvas(256);
  cwctx.fillStyle = '#474f59';
  cwctx.fillRect(0, 0, 256, 256);
  cwctx.strokeStyle = '#252b33';
  cwctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 32) {
    cwctx.beginPath();
    cwctx.moveTo(0, y);
    cwctx.lineTo(256, y);
    cwctx.stroke();
  }
  for (let x = 0; x < 256; x += 32) {
    cwctx.beginPath();
    cwctx.moveTo(x, 0);
    cwctx.lineTo(x, 256);
    cwctx.stroke();
  }
  // Subtle safety yellow nosing line on edges
  cwctx.fillStyle = 'rgba(218,162,48,0.45)';
  cwctx.fillRect(0, 0, 256, 8);
  addNoise(cwctx, 256, 18);
  const catwalkTex = trackTex(configureTex(new THREE.CanvasTexture(cwc), true, maxAniso, 4, 4));
  const catwalk = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: catwalkTex,
      bumpMap: sharedBump,
      bumpScale: 0.08,
      roughness: 0.42,
      metalness: 0.82,
    }),
  );

  const stair = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: catwalkTex,
      roughness: 0.56,
      metalness: 0.58,
    }),
  );

  // === Carved Reinforced Pillar / Trim ===
  const [plc, plctx] = makeCanvas(256);
  plctx.fillStyle = hexToCss(theme.trimColor);
  plctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    plctx.fillStyle = y % 64 === 0 ? 'rgba(255,246,230,0.06)' : 'rgba(0,0,0,0.12)';
    plctx.fillRect(0, y, 256, 30);
    plctx.strokeStyle = 'rgba(0,0,0,0.34)';
    plctx.lineWidth = 2;
    plctx.strokeRect(0, y, 256, 32);
  }
  plctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let x = 22; x < 236; x += 36) plctx.fillRect(x, 12, 12, 232);
  addNoise(plctx, 256, 24);
  const pillarTex = trackTex(configureTex(new THREE.CanvasTexture(plc), true, maxAniso, 1));
  const pillar = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pillarTex,
      bumpMap: sharedBump,
      bumpScale: 0.08,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );
  const floor_trim = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pillarTex,
      roughness: 0.7,
      metalness: 0.14,
    }),
  );

  // === Heavy Reinforced Crate ===
  const [wc, wctx] = makeCanvas(256);
  wctx.fillStyle = '#8b6642';
  wctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    wctx.fillStyle = y % 64 === 0 ? 'rgba(55,34,18,0.16)' : 'rgba(220,180,130,0.1)';
    wctx.fillRect(0, y, 256, 30);
    wctx.strokeStyle = 'rgba(34,20,10,0.48)';
    wctx.lineWidth = 2;
    wctx.beginPath();
    wctx.moveTo(0, y);
    wctx.lineTo(256, y);
    wctx.stroke();
  }
  wctx.strokeStyle = '#523820';
  wctx.lineWidth = 24;
  wctx.strokeRect(12, 12, 232, 232);
  wctx.lineWidth = 18;
  wctx.beginPath();
  wctx.moveTo(22, 234);
  wctx.lineTo(234, 22);
  wctx.stroke();
  addNoise(wctx, 256, 18);
  const woodTex = trackTex(configureTex(new THREE.CanvasTexture(wc), true, maxAniso, 1));
  const wood = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: woodTex,
      roughness: 0.82,
      metalness: 0.04,
    }),
  );

  // === Structural Brushed Steel ===
  const [stc, stctx] = makeCanvas(256);
  stctx.fillStyle = '#4f5862';
  stctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    stctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    stctx.fillRect(0, y, 256, 2);
  }
  stctx.strokeStyle = 'rgba(18,22,26,0.48)';
  stctx.lineWidth = 8;
  stctx.strokeRect(4, 4, 248, 248);
  addNoise(stctx, 256, 16);
  const steelTex = trackTex(configureTex(new THREE.CanvasTexture(stc), true, maxAniso, 1));
  const steel = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: steelTex,
      roughness: 0.34,
      metalness: 0.84,
    }),
  );

  // === Snow Rock (Alpine) ===
  const [rc, rctx] = makeCanvas(256);
  rctx.fillStyle = '#5e6a75';
  rctx.fillRect(0, 0, 256, 256);
  rctx.fillStyle = '#dce6ef';
  rctx.fillRect(0, 0, 256, 58);
  for (let i = 0; i < 12; i++) rctx.fillRect(Math.random() * 230, 50, 26, 14 + Math.random() * 34);
  addNoise(rctx, 256, 24);
  const rockTex = trackTex(configureTex(new THREE.CanvasTexture(rc), true, maxAniso, 2));
  const snow_rock = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rockTex,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );

  const glass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xcfe2ed,
      transparent: true,
      opacity: 0.65,
      roughness: 0.12,
      metalness: 0.12,
      clearcoat: 1.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );

  const metal_car = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b5046,
      roughness: 0.62,
      metalness: 0.58,
    }),
  );

  return {
    ground,
    outerGround,
    blocks: {
      stone,
      concrete,
      jersey,
      container: containers.rust,
      sandbag,
      catwalk,
      stair,
      wood,
      steel,
      snow_rock,
      pillar,
      floor_trim,
      glass,
      metal_car,
    },
    containers,
    dispose: () => {
      for (const t of disposables) t.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export function createSkinTexture(skin: SkinSpec, maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = skin.primary;
  ctx.fillRect(0, 0, 256, 256);

  if (skin.pattern === 'carbon') {
    for (let y = 0; y < 256; y += 8) {
      for (let x = 0; x < 256; x += 8) {
        ctx.fillStyle = (x + y) % 16 === 0 ? skin.secondary : 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, y, 4, 4);
      }
    }
  } else if (skin.pattern === 'camo') {
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = i % 3 === 0 ? skin.secondary : skin.accent;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.ellipse(
        Math.random() * 256,
        Math.random() * 256,
        24 + Math.random() * 44,
        14 + Math.random() * 24,
        Math.random() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (skin.pattern === 'hazard') {
    ctx.fillStyle = skin.secondary;
    for (let x = -256; x < 512; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 22, 0);
      ctx.lineTo(x - 140, 256);
      ctx.lineTo(x - 162, 256);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = skin.accent;
    ctx.fillRect(0, 118, 256, 16);
  } else if (skin.pattern === 'damascus') {
    ctx.strokeStyle = skin.accent;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.55;
    for (let y = 0; y < 280; y += 14) {
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 8) {
        const wy = y + Math.sin(x * 0.045 + y * 0.09) * 9;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (skin.pattern === 'fade') {
    const g = ctx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, skin.secondary);
    g.addColorStop(0.5, skin.primary);
    g.addColorStop(1, skin.accent);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  } else {
    for (let y = 0; y < 256; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, 256, 1);
    }
  }

  addNoise(ctx, 256, 10);
  const tex = new THREE.CanvasTexture(c);
  return configureTex(tex, true, maxAniso, 1);
}

/** Procedural ripstop fabric bump/albedo helper for tactical operators. */
export function createRipstopTexture(hexColor: number, maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  ctx.fillStyle = hexToCss(hexColor);
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  addNoise(ctx, 128, 18);
  const tex = new THREE.CanvasTexture(c);
  return configureTex(tex, true, maxAniso, 3);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.56)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.2)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createImpactDecalTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64);
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 26);
  g.addColorStop(0, 'rgba(12,12,14,0.92)');
  g.addColorStop(0.32, 'rgba(28,26,24,0.72)');
  g.addColorStop(0.7, 'rgba(40,38,34,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
