import * as THREE from 'three';
import type { VehicleSpec } from './types';

function makeScorchedPaintTexture(baseHex: string, rustHex: string, maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Scratched vertical grime & bare metal wear streaks
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,248,236,0.08)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.08)');
  g.addColorStop(1, 'rgba(18,14,12,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Rust blotches along bottom edges & door seams
  ctx.fillStyle = rustHex;
  for (let i = 0; i < 18; i++) {
    ctx.globalAlpha = 0.28 + Math.random() * 0.35;
    ctx.beginPath();
    ctx.ellipse(
      Math.random() * 256,
      140 + Math.random() * 116,
      14 + Math.random() * 34,
      8 + Math.random() * 18,
      Math.random() * Math.PI,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Carbon blast scorch smudges
  const sg = ctx.createRadialGradient(128, 74, 8, 128, 74, 88);
  sg.addColorStop(0, 'rgba(12,12,14,0.82)');
  sg.addColorStop(0.5, 'rgba(24,20,18,0.42)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, 256, 256);

  // Armor panel rivets & seams
  ctx.strokeStyle = 'rgba(12,12,14,0.48)';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 240, 240);
  ctx.fillStyle = 'rgba(22,22,24,0.68)';
  for (let x = 24; x < 240; x += 28) {
    ctx.fillRect(x, 18, 4, 4);
    ctx.fillRect(x, 232, 4, 4);
  }

  // Fine noise grain
  const img = ctx.getImageData(0, 0, 256, 256);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 26;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function makeSpiderwebGlassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(162, 194, 212, 0.34)';
  ctx.fillRect(0, 0, 256, 128);

  // Spiderweb impact cracks from center-left bullet hole
  const cx = 96;
  const cy = 58;
  ctx.strokeStyle = 'rgba(235, 245, 252, 0.85)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    const len = 32 + Math.random() * 76;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
    ctx.stroke();
  }
  [12, 24, 42, 62].forEach((r) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(230, 242, 250, 0.5)';
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface VehicleRig {
  group: THREE.Group;
  smokeOrigin: THREE.Vector3;
  glassPanes: Map<string, THREE.Mesh>;
  dispose: () => void;
}

/**
 * Multi-part composite PBR battle-damaged vehicles sitting flush on y=0.
 * Matches exact collision silhouettes in src/game/vehicleCollision.ts.
 */
export function buildVehicleMesh(
  spec: VehicleSpec,
  contactShadowTex: THREE.CanvasTexture,
  maxAniso = 4,
): VehicleRig {
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);
  group.rotation.y = spec.yaw;

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const paintTex = track(
    makeScorchedPaintTexture(
      spec.kind === 'mrap' ? '#4a4c42' : spec.kind === 'sedan' ? '#6c4138' : '#4a5244',
      '#5a301e',
      maxAniso,
    ),
  );
  const glassTex = track(makeSpiderwebGlassTexture());

  const armorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paintTex,
      roughness: 0.62,
      metalness: 0.42,
    }),
  );
  const scorchMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b1d20,
      roughness: 0.88,
      metalness: 0.36,
    }),
  );
  const bareSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c636b,
      roughness: 0.3,
      metalness: 0.9,
    }),
  );
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1a1b1d,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const woodMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x70563c,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );
  const canvasMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x625a48,
      roughness: 0.95,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xcfe2ed,
      map: glassTex,
      transparent: true,
      opacity: 0.72,
      roughness: 0.14,
      metalness: 0.15,
      clearcoat: 1.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );

  const glassPanes = new Map<string, THREE.Mesh>();

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rx = 0,
    ry = 0,
    rz = 0,
    cast = true,
  ) => {
    const geo = track(new THREE.BoxGeometry(w, h, d));
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + h * 0.5, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const addWheel = (x: number, z: number, radius: number, width: number, tiltZ = 0) => {
    const wg = new THREE.Group();
    wg.position.set(x, radius * 0.92, z);
    wg.rotation.z = tiltZ;

    const tireGeo = track(new THREE.CylinderGeometry(radius, radius, width, 16));
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wg.add(tire);

    const rimGeo = track(new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, width + 0.03, 10));
    const rim = new THREE.Mesh(rimGeo, bareSteelMat);
    rim.rotation.z = Math.PI / 2;
    wg.add(rim);

    const hubGeo = track(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.08, 8));
    const hub = new THREE.Mesh(hubGeo, scorchMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(hub);

    group.add(wg);
  };

  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    }),
  );
  const shGeo = track(new THREE.PlaneGeometry(1, 1));
  const sh = new THREE.Mesh(shGeo, shadowMat);
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.028;

  let smokeOrigin = new THREE.Vector3(spec.x, 1.35, spec.z);

  if (spec.kind === 'mrap') {
    sh.scale.set(3.8, 7.2, 1);
    group.add(sh);

    // Armored chassis axles & differential (leaves visible leg-shot gap!)
    addBox(2.05, 0.22, 0.28, 0, 0.36, 1.72, scorchMat);
    addBox(2.05, 0.24, 0.28, 0, 0.38, -1.48, scorchMat);
    // Drive shaft & exhaust pipe
    addBox(0.18, 0.16, 3.3, 0, 0.34, 0.1, bareSteelMat);

    // Slanted armored hood with scorched blast crater & bent bullbar bumper
    addBox(2.2, 0.78, 1.65, 0, 0.42, 1.95, armorMat);
    addBox(1.8, 0.08, 0.9, 0, 1.2, 1.85, scorchMat, 0.08);
    // Bullbar bumper & grille slats
    addBox(2.44, 0.34, 0.28, 0, 0.56, 2.84, scorchMat);
    for (let i = -3; i <= 3; i++) {
      addBox(0.08, 0.56, 0.08, i * 0.24, 0.58, 2.76, bareSteelMat);
    }

    // Lower armored hull tub
    addBox(2.38, 0.92, 3.2, 0, 0.48, -0.45, armorMat);
    // Side running steps / armored skirts
    addBox(0.24, 0.1, 2.5, -1.24, 0.42, -0.35, bareSteelMat);
    addBox(0.24, 0.1, 2.5, 1.24, 0.42, -0.35, bareSteelMat);

    // Armored roof slab (leaving REAL open window band y=1.38..2.12!)
    addBox(2.32, 0.42, 3.05, 0, 2.12, -0.45, armorMat);
    // Roof turret hatch ring (empty scorched mount)
    const hatchGeo = track(new THREE.CylinderGeometry(0.46, 0.5, 0.24, 12));
    const hatch = new THREE.Mesh(hatchGeo, scorchMat);
    hatch.position.set(0, 2.62, -0.25);
    hatch.castShadow = true;
    group.add(hatch);

    // Four heavy corner pillars framing blown-out shoot-through side windows
    addBox(0.24, 0.76, 0.26, -1.05, 1.38, 0.92, scorchMat);
    addBox(0.24, 0.76, 0.26, 1.05, 1.38, 0.92, scorchMat);
    addBox(0.28, 0.76, 0.3, -1.05, 1.38, -1.85, armorMat);
    addBox(0.28, 0.76, 0.3, 1.05, 1.38, -1.85, armorMat);

    // Open rear blast hatch hinged outward
    addBox(1.5, 1.1, 0.14, 0.78, 0.85, -2.55, armorMat, 0, -0.92, 0);

    // Blown/tilted heavy armored wheels
    addWheel(-1.12, 1.72, 0.48, 0.44, 0.08);
    addWheel(1.12, 1.72, 0.48, 0.44, -0.14);
    addWheel(-1.12, -1.48, 0.49, 0.46, -0.05);
    addWheel(1.12, -1.48, 0.49, 0.46, 0.11);

    // Shatterable cracked front windshield
    const ws = addBox(1.76, 0.72, 0.06, 0, 1.38, 0.94, glassMat, 0, 0, 0, false);
    glassPanes.set(`${spec.id}-windshield`, ws);

    // Compute world smoke emitter anchor over engine bay
    const localSmoke = new THREE.Vector3(0.2, 1.35, 2.05);
    localSmoke.applyAxisAngle(new THREE.Vector3(0, 1, 0), spec.yaw);
    smokeOrigin = new THREE.Vector3(spec.x + localSmoke.x, localSmoke.y, spec.z + localSmoke.z);
  } else if (spec.kind === 'sedan') {
    sh.scale.set(2.8, 5.4, 1);
    group.add(sh);

    // Lower chassis & bumpers
    addBox(1.88, 0.22, 4.35, 0, 0.14, -0.05, scorchMat);
    // Crumpled popped hood angled open slightly
    addBox(1.84, 0.68, 1.35, 0, 0.22, 1.48, armorMat);
    addBox(1.72, 0.08, 1.15, 0, 0.92, 1.42, armorMat, -0.22, 0, 0.05);
    // Lower cabin doors (left door slightly ajar!)
    addBox(1.88, 0.72, 1.88, 0, 0.24, -0.1, armorMat);
    addBox(0.12, 0.66, 0.95, -1.16, 0.28, 0.12, armorMat, 0, -0.45, 0);
    // Trunk deck
    addBox(1.82, 0.68, 1.15, 0, 0.24, -1.62, armorMat);
    // Sedan roof + thin A/C pillars
    addBox(1.66, 0.14, 1.68, 0, 1.38, -0.14, armorMat);
    addBox(0.1, 0.56, 0.1, -0.78, 0.88, 0.68, scorchMat, -0.32);
    addBox(0.1, 0.56, 0.1, 0.78, 0.88, 0.68, scorchMat, -0.32);
    addBox(0.12, 0.54, 0.16, -0.78, 0.88, -0.96, armorMat, 0.26);
    addBox(0.12, 0.54, 0.16, 0.78, 0.88, -0.96, armorMat, 0.26);

    // Shatterable side & front windows
    glassPanes.set(`${spec.id}-glass-l`, addBox(0.05, 0.42, 1.5, -0.84, 0.96, -0.1, glassMat, 0, 0, 0, false));
    glassPanes.set(`${spec.id}-glass-r`, addBox(0.05, 0.42, 1.5, 0.84, 0.96, -0.1, glassMat, 0, 0, 0, false));
    glassPanes.set(`${spec.id}-glass-f`, addBox(1.52, 0.42, 0.05, 0, 0.96, 0.74, glassMat, -0.25, 0, 0, false));

    // Scattered glass shimmer shards on asphalt beside car
    for (let i = 0; i < 8; i++) {
      addBox(0.14, 0.02, 0.18, -1.25 - Math.random() * 0.7, 0.015, (Math.random() - 0.5) * 2.2, glassMat, 0, Math.random() * 3, 0, false);
    }

    addWheel(-0.84, 1.25, 0.3, 0.26, 0.16);
    addWheel(0.84, 1.25, 0.3, 0.26, -0.04);
    addWheel(-0.84, -1.32, 0.3, 0.26, 0.04);
    addWheel(0.84, -1.32, 0.3, 0.26, -0.12);

    const localSmoke = new THREE.Vector3(0, 1.0, 1.6);
    localSmoke.applyAxisAngle(new THREE.Vector3(0, 1, 0), spec.yaw);
    smokeOrigin = new THREE.Vector3(spec.x + localSmoke.x, localSmoke.y, spec.z + localSmoke.z);
  } else {
    // Overturned / Tilted Military Cargo Truck with ripped canvas ribs & spilled crates
    sh.scale.set(4.0, 8.2, 1);
    group.add(sh);

    // Steel chassis rails (raised undercarriage gap!)
    addBox(0.24, 0.28, 6.6, -0.68, 0.48, -0.1, scorchMat);
    addBox(0.24, 0.28, 6.6, 0.68, 0.48, -0.1, scorchMat);

    // Armored cab
    addBox(2.42, 1.02, 2.05, 0, 0.38, 2.3, armorMat);
    addBox(2.36, 0.32, 1.5, 0, 2.18, 2.05, armorMat);
    addBox(0.2, 0.88, 0.2, -1.08, 1.32, 2.75, scorchMat);
    addBox(0.2, 0.88, 0.2, 1.08, 1.32, 2.75, scorchMat);
    addBox(0.2, 0.88, 0.2, -1.08, 1.32, 1.35, armorMat);
    addBox(0.2, 0.88, 0.2, 1.08, 1.32, 1.35, armorMat);
    glassPanes.set(`${spec.id}-cab-glass`, addBox(1.98, 0.74, 0.06, 0, 1.4, 2.75, glassMat, 0, 0, 0, false));

    // Steel cargo bed deck & weathered wooden side rails
    addBox(2.52, 0.68, 4.45, 0, 0.62, -1.15, woodMat);
    addBox(0.22, 0.96, 4.2, -1.18, 1.3, -1.15, woodMat);
    addBox(0.22, 0.82, 4.2, 1.18, 1.3, -1.15, woodMat);

    // Exposed arched steel canopy ribs + ripped hanging canvas tarp strip
    for (let i = 0; i < 4; i++) {
      const rz = -2.85 + i * 1.2;
      addBox(0.08, 1.18, 0.08, -1.18, 2.05, rz, bareSteelMat);
      addBox(0.08, 1.18, 0.08, 1.18, 2.05, rz, bareSteelMat);
      addBox(2.44, 0.08, 0.08, 0, 3.16, rz, bareSteelMat);
    }
    addBox(2.46, 0.06, 1.85, 0, 3.22, -2.0, canvasMat, 0, 0, -0.04, false);
    addBox(0.06, 0.95, 1.65, -1.24, 2.15, -2.1, canvasMat, 0, 0, 0.14, false);

    // Spilled supply crates near tailgate
    addBox(1.15, 1.05, 1.15, 1.65, 0, -2.5, woodMat, 0, 0.22, 0);
    addBox(0.9, 0.72, 0.9, 0.2, 1.3, -2.2, woodMat, 0, -0.35, 0);

    addWheel(-1.14, 2.3, 0.48, 0.42, 0.04);
    addWheel(1.14, 2.3, 0.48, 0.42, -0.06);
    addWheel(-1.14, -2.0, 0.5, 0.46, -0.08);
    addWheel(1.14, -2.0, 0.5, 0.46, 0.06);

    const localSmoke = new THREE.Vector3(0, 1.5, 2.3);
    localSmoke.applyAxisAngle(new THREE.Vector3(0, 1, 0), spec.yaw);
    smokeOrigin = new THREE.Vector3(spec.x + localSmoke.x, localSmoke.y, spec.z + localSmoke.z);
  }

  return {
    group,
    smokeOrigin,
    glassPanes,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
