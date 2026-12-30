import * as THREE from 'three';
import type { SkinId, Team, WeaponId } from './types';
import { getSkinById } from './weapons';
import { createRipstopTexture, createSkinTexture } from './textures';

export interface WeaponRig {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  ejectPort: THREE.Object3D;
  boltNode: THREE.Object3D;
  magNode: THREE.Object3D;
  muzzleFlash: THREE.Group;
  skinMeshes: THREE.Mesh[];
  dispose: () => void;
}

export function buildWeaponViewmodel(
  weaponId: WeaponId,
  skinId: SkinId,
  maxAniso = 4,
): WeaponRig {
  const group = new THREE.Group();
  const skin = getSkinById(skinId);
  const skinTex = createSkinTexture(skin, maxAniso);

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: skinTex,
    metalness: skin.metalness,
    roughness: skin.roughness,
    clearcoat: skin.clearcoat,
    clearcoatRoughness: 0.16,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e2329,
    metalness: 0.88,
    roughness: 0.28,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x525a64,
    metalness: 0.92,
    roughness: 0.24,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x191c21,
    metalness: 0.08,
    roughness: 0.78,
  });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x7cb8d9,
    transparent: true,
    opacity: 0.18,
    roughness: 0.05,
    metalness: 0.2,
    clearcoat: 1.0,
    depthWrite: false,
  });
  const dotMat = new THREE.MeshBasicMaterial({
    color: 0xff3b2f,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0x24272d,
    roughness: 0.84,
    metalness: 0.06,
  });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0x20242a,
    roughness: 0.9,
    metalness: 0.04,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc2a152,
    metalness: 0.9,
    roughness: 0.25,
  });

  const skinMeshes: THREE.Mesh[] = [];
  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    parent: THREE.Object3D = group,
    isSkinned = false,
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    if (isSkinned) skinMeshes.push(m);
    return m;
  };

  const addCyl = (
    rt: number,
    rb: number,
    len: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    parent: THREE.Object3D = group,
    segs = 14,
  ) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, segs), mat);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  const addRailTeeth = (startZ: number, endZ: number, y: number, width = 0.024) => {
    const count = Math.max(4, Math.floor(Math.abs(endZ - startZ) / 0.024));
    for (let i = 0; i < count; i++) {
      const z = startZ + (endZ - startZ) * (i / Math.max(1, count - 1));
      addBox(width, 0.006, 0.011, 0, y, z, gunmetalMat);
    }
  };

  const boltNode = new THREE.Group();
  group.add(boltNode);
  const magNode = new THREE.Group();
  group.add(magNode);
  const ejectPort = new THREE.Object3D();
  group.add(ejectPort);

  let barrelZ = -0.84;

  if (weaponId === 'rifle') {
    // Upper receiver (machined profile)
    addBox(0.056, 0.052, 0.28, 0, 0.022, -0.04, primaryMat, group, true);
    // Lower receiver & magwell
    addBox(0.048, 0.046, 0.24, 0, -0.022, -0.02, primaryMat, group, true);
    addBox(0.052, 0.042, 0.09, 0, -0.038, -0.15, gunmetalMat); // flared magwell
    // Forward assist & shell deflector on right side
    addBox(0.014, 0.018, 0.036, 0.033, 0.018, 0.02, gunmetalMat);
    addCyl(0.007, 0.007, 0.032, 0.032, 0.016, 0.06, steelMat);
    // Brass ejection port recess
    addBox(0.006, 0.022, 0.072, 0.029, 0.022, -0.06, brassMat, boltNode);
    // Reciprocating charging handle latch
    addBox(0.036, 0.011, 0.022, 0, 0.046, 0.095, steelMat, boltNode);
    ejectPort.position.set(0.042, 0.024, -0.06);

    // Vented M-LOK Handguard wrapping free-float barrel
    addBox(0.05, 0.054, 0.34, 0, 0.016, -0.35, primaryMat, group, true);
    // Vent slots (dark recessed strips on sides)
    for (let i = 0; i < 5; i++) {
      const vz = -0.24 - i * 0.055;
      addBox(0.052, 0.014, 0.032, 0, 0.018, vz, polymerMat);
    }
    // Inner precision barrel + gas block + slotted flash hider
    addCyl(0.011, 0.013, 0.48, 0, 0.018, -0.54, steelMat);
    addBox(0.024, 0.034, 0.042, 0, 0.022, -0.58, gunmetalMat);
    addCyl(0.015, 0.015, 0.068, 0, 0.018, -0.78, gunmetalMat);

    // Top Picatinny rail + teeth
    addBox(0.028, 0.007, 0.62, 0, 0.052, -0.21, gunmetalMat);
    addRailTeeth(0.08, -0.5, 0.057, 0.026);

    // Low-profile Holographic Red-Dot Optic (razor-clear glass, zero peripheral clutter)
    addBox(0.042, 0.008, 0.064, 0, 0.063, -0.07, gunmetalMat); // riser base
    addBox(0.0032, 0.042, 0.05, -0.0195, 0.086, -0.07, gunmetalMat); // left post
    addBox(0.0032, 0.042, 0.05, 0.0195, 0.086, -0.07, gunmetalMat); // right post
    addBox(0.042, 0.0032, 0.05, 0, 0.107, -0.07, gunmetalMat); // top hood
    addBox(0.036, 0.038, 0.0015, 0, 0.086, -0.07, lensMat); // AR glass lens
    const rDot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 8), dotMat);
    rDot.position.set(0, 0.086, -0.07);
    group.add(rDot); // razor pinpoint red dot

    // Ribbed curved magazine inside magNode (animates on reload)
    const mag1 = addBox(0.032, 0.11, 0.064, 0, -0.095, -0.15, polymerMat, magNode);
    mag1.rotation.x = 0.12;
    const mag2 = addBox(0.032, 0.09, 0.062, 0, -0.17, -0.172, polymerMat, magNode);
    mag2.rotation.x = 0.34;

    // Trigger guard & textured pistol grip
    addBox(0.018, 0.006, 0.064, 0, -0.06, -0.03, gunmetalMat);
    const grip = addBox(0.032, 0.125, 0.05, 0, -0.098, 0.048, polymerMat);
    grip.rotation.x = -0.3;

    // Buffer tube + adjustable tactical stock
    addCyl(0.018, 0.018, 0.24, 0, 0.016, 0.21, gunmetalMat);
    addBox(0.042, 0.11, 0.14, 0, -0.005, 0.28, polymerMat);
    addBox(0.044, 0.12, 0.022, 0, -0.008, 0.355, gloveMat);
    barrelZ = -0.82;
  } else if (weaponId === 'smg') {
    addBox(0.054, 0.072, 0.32, 0, 0.016, -0.05, primaryMat, group, true);
    addBox(0.044, 0.05, 0.16, 0, 0.014, -0.26, gunmetalMat);
    addCyl(0.013, 0.013, 0.16, 0, 0.018, -0.38, steelMat);
    addCyl(0.017, 0.017, 0.09, 0, 0.018, -0.46, gunmetalMat); // compact suppressor
    addBox(0.01, 0.02, 0.048, 0.029, 0.024, -0.05, steelMat, boltNode);
    ejectPort.position.set(0.04, 0.024, -0.05);
    addBox(0.026, 0.006, 0.36, 0, 0.056, -0.08, gunmetalMat);
    addRailTeeth(0.08, -0.24, 0.061, 0.024);
    // Compact red dot
    addBox(0.036, 0.008, 0.052, 0, 0.066, -0.04, gunmetalMat);
    addBox(0.004, 0.034, 0.042, -0.017, 0.085, -0.04, gunmetalMat);
    addBox(0.004, 0.034, 0.042, 0.017, 0.085, -0.04, gunmetalMat);
    addBox(0.038, 0.004, 0.042, 0, 0.102, -0.04, gunmetalMat);
    addBox(0.03, 0.028, 0.002, 0, 0.085, -0.04, lensMat);
    addBox(0.0035, 0.0035, 0.0035, 0, 0.085, -0.04, dotMat);
    // Vertical stick magazine
    addBox(0.028, 0.19, 0.04, 0, -0.115, -0.14, polymerMat, magNode);
    const grip = addBox(0.032, 0.115, 0.046, 0, -0.088, 0.05, polymerMat);
    grip.rotation.x = -0.24;
    addBox(0.032, 0.032, 0.18, 0, 0.022, 0.19, gunmetalMat);
    barrelZ = -0.52;
  } else if (weaponId === 'sniper') {
    addBox(0.06, 0.068, 0.44, 0, 0.005, -0.08, primaryMat, group, true);
    addBox(0.048, 0.052, 0.34, 0, 0.012, -0.44, primaryMat, group, true);
    addCyl(0.012, 0.016, 0.62, 0, 0.018, -0.82, steelMat);
    addBox(0.036, 0.034, 0.086, 0, 0.018, -1.12, gunmetalMat);
    addBox(0.012, 0.022, 0.072, 0.032, 0.02, -0.04, steelMat, boltNode);
    ejectPort.position.set(0.044, 0.022, -0.04);
    addRailTeeth(0.08, -0.54, 0.044, 0.026);
    // Precision telescopic optic
    addCyl(0.024, 0.02, 0.38, 0, 0.092, -0.14, gunmetalMat);
    addBox(0.022, 0.044, 0.026, 0, 0.058, -0.04, gunmetalMat);
    addBox(0.022, 0.044, 0.026, 0, 0.058, -0.22, gunmetalMat);
    addBox(0.036, 0.1, 0.076, 0, -0.082, -0.16, gunmetalMat, magNode);
    addBox(0.052, 0.096, 0.28, 0, -0.01, 0.28, polymerMat);
    const grip = addBox(0.034, 0.12, 0.052, 0, -0.09, 0.07, polymerMat);
    grip.rotation.x = -0.28;
    barrelZ = -1.18;
  } else if (weaponId === 'knife') {
    // M9 Bayonet Combat Knife (brushed steel clip-point blade + stacked grip)
    addBox(0.008, 0.036, 0.24, 0, 0.015, -0.18, steelMat, boltNode, true);
    addBox(0.005, 0.022, 0.06, 0, 0.018, -0.32, steelMat, boltNode);
    // Spine serration teeth
    for (let i = 0; i < 6; i++) {
      addBox(0.009, 0.007, 0.012, 0, 0.034, -0.12 - i * 0.024, gunmetalMat, boltNode);
    }
    // Crossguard + ribbed grip + pommel
    addBox(0.024, 0.062, 0.016, 0, 0.012, -0.055, gunmetalMat);
    addCyl(0.018, 0.016, 0.14, 0, 0.008, 0.02, polymerMat);
    addBox(0.024, 0.034, 0.022, 0, 0.008, 0.095, steelMat);
    barrelZ = -0.35;
  } else if (weaponId === 'c4') {
    // C4 Demolition Charge Pack with keypad & blinking red LED
    addBox(0.16, 0.068, 0.11, 0, -0.015, -0.16, polymerMat, group, true);
    addBox(0.06, 0.072, 0.095, -0.045, -0.015, -0.16, gunmetalMat);
    addBox(0.06, 0.072, 0.095, 0.045, -0.015, -0.16, gunmetalMat);
    // Wiring tape bands
    addBox(0.164, 0.072, 0.016, 0, -0.015, -0.135, brassMat);
    addBox(0.164, 0.072, 0.016, 0, -0.015, -0.185, brassMat);
    // Detonator keypad screen + active status LED
    addBox(0.064, 0.016, 0.048, 0, 0.026, -0.155, gunmetalMat);
    const screen = addBox(0.046, 0.006, 0.024, 0, 0.035, -0.165, lensMat);
    screen.name = 'c4Screen';
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.0065, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2b2b }),
    );
    led.name = 'c4Led';
    led.position.set(0.042, 0.028, -0.13);
    group.add(led);
    barrelZ = -0.24;
  } else {
    // USP-45 Tactical Sidearm
    addBox(0.036, 0.044, 0.24, 0, 0.026, -0.06, primaryMat, boltNode, true);
    ejectPort.position.set(0.026, 0.034, -0.05);
    addBox(0.032, 0.032, 0.22, 0, -0.008, -0.05, polymerMat);
    addCyl(0.009, 0.009, 0.06, 0, 0.024, -0.2, steelMat);
    addBox(0.026, 0.11, 0.042, 0, -0.075, 0.036, polymerMat, magNode);
    const grip = addBox(0.03, 0.135, 0.05, 0, -0.086, 0.04, polymerMat);
    grip.rotation.x = -0.24;
    addBox(0.005, 0.008, 0.01, 0, 0.052, -0.165, dotMat);
    addBox(0.006, 0.007, 0.008, -0.012, 0.052, 0.045, steelMat);
    addBox(0.006, 0.007, 0.008, 0.012, 0.052, 0.045, steelMat);
    barrelZ = -0.24;
  }

  // Grounded tactical hands & sleek cylindrical sleeves (clear of HUD health bar)
  addBox(0.046, 0.066, 0.072, 0.006, -0.088, 0.052, gloveMat);
  const rArmGrp = new THREE.Group();
  rArmGrp.position.set(0.058, -0.145, 0.175);
  const rArmCyl = addCyl(0.025, 0.032, 0.24, 0, 0, 0, sleeveMat, rArmGrp, 12);
  rArmCyl.rotation.x = Math.PI / 2;
  rArmGrp.lookAt(0.006, -0.088, 0.052);
  group.add(rArmGrp);
  if (weaponId !== 'pistol') {
    addBox(0.054, 0.04, 0.082, 0.0, -0.034, -0.31, gloveMat);
    const lArmGrp = new THREE.Group();
    lArmGrp.position.set(-0.082, -0.098, -0.185);
    const lArmCyl = addCyl(0.024, 0.031, 0.28, 0, 0, 0, sleeveMat, lArmGrp, 12);
    lArmCyl.rotation.x = Math.PI / 2;
    const cuffCyl = addCyl(0.026, 0.026, 0.026, 0, 0, 0.115, gloveMat, lArmGrp, 12);
    cuffCyl.rotation.x = Math.PI / 2;
    lArmGrp.lookAt(0.0, -0.034, -0.31);
    group.add(lArmGrp);
  }

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.018, barrelZ);
  group.add(muzzle);

  // Crisp multi-fin additive muzzle flash
  const muzzleFlash = new THREE.Group();
  muzzleFlash.position.copy(muzzle.position);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffdf99,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const f1 = new THREE.Mesh(new THREE.PlaneGeometry(weaponId === 'sniper' ? 0.34 : 0.22, 0.08), flashMat);
  const f2 = f1.clone();
  f2.rotation.z = Math.PI / 2;
  const f3 = new THREE.Mesh(new THREE.OctahedronGeometry(weaponId === 'sniper' ? 0.09 : 0.06, 0), flashMat);
  muzzleFlash.add(f1, f2, f3);
  muzzleFlash.visible = false;
  group.add(muzzleFlash);

  return {
    group,
    muzzle,
    ejectPort,
    boltNode,
    magNode,
    muzzleFlash,
    skinMeshes,
    dispose: () => {
      skinTex.dispose();
      primaryMat.dispose();
      gunmetalMat.dispose();
      steelMat.dispose();
      polymerMat.dispose();
      lensMat.dispose();
      dotMat.dispose();
      gloveMat.dispose();
      sleeveMat.dispose();
      brassMat.dispose();
      flashMat.dispose();
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).geometry.dispose();
          if (child.name === 'c4Led') {
            ((child as THREE.Mesh).material as THREE.Material).dispose();
          }
        }
      });
    },
  };
}

/** Compact world-space dropped weapon or C4 pack mesh for pickups. */
export function buildWorldDroppedWeapon(weaponId: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const gunMat = new THREE.MeshStandardMaterial({
    color: weaponId === 'c4' ? 0x3b4036 : 0x1d2228,
    metalness: weaponId === 'c4' ? 0.2 : 0.85,
    roughness: weaponId === 'c4' ? 0.8 : 0.3,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: weaponId === 'c4' ? 0xd9a841 : 0x5c6672,
    metalness: 0.75,
    roughness: 0.3,
  });
  if (weaponId === 'c4') {
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.22), gunMat);
    pack.position.y = 0.08;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.145, 0.045), accentMat);
    band.position.y = 0.08;
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2b2b }),
    );
    led.name = 'bombLed';
    led.position.set(0.08, 0.16, 0.04);
    g.add(pack, band, led);
  } else {
    const len = weaponId === 'sniper' ? 1.15 : weaponId === 'rifle' ? 0.86 : weaponId === 'smg' ? 0.56 : 0.34;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, len), gunMat);
    body.position.y = 0.07;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, len * 0.45, 8), accentMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.09, len * 0.52);
    g.add(body, barrel);
  }
  return g;
}

export interface OperatorRig {
  root: THREE.Group;
  body: THREE.Group;
  upperBody: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftShin: THREE.Group;
  rightShin: THREE.Group;
  muzzleFlash: THREE.Mesh;
  hitMats: THREE.MeshStandardMaterial[];
  shadowDisc: THREE.Mesh;
  dispose: () => void;
}

/**
 * Anatomically proportioned tactical combat operator (multi-part composite PBR rig).
 * Height: 1.80m exact standing, facing +Z in local space.
 */
export function buildOperatorModel(
  team: Team,
  shadowTex: THREE.CanvasTexture,
  maxAniso = 4,
): OperatorRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // High-readability competitive contrast palette (grounded dark tactical tones)
  const uniformHex = team === 'alpha' ? 0x263542 : 0x4f3029;
  const patchHex = team === 'alpha' ? 0x4391cc : 0xd94b3f;
  const gearHex = team === 'alpha' ? 0x1c2026 : 0x262320;
  const uniformTex = createRipstopTexture(uniformHex, maxAniso);

  const uniformMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: uniformTex,
    roughness: 0.92,
    metalness: 0.02,
  });
  const plateCarrierMat = new THREE.MeshStandardMaterial({
    color: gearHex,
    roughness: 0.78,
    metalness: 0.12,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: team === 'alpha' ? 0x20252c : 0x2c2622,
    roughness: 0.56,
    metalness: 0.22,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.78,
    metalness: 0.1,
  });
  const skinBalaclavaMat = new THREE.MeshStandardMaterial({
    color: 0x1f2023,
    roughness: 0.94,
    metalness: 0.02,
  });
  const gogglesMat = new THREE.MeshStandardMaterial({
    color: patchHex,
    emissive: patchHex,
    emissiveIntensity: 0.12,
    roughness: 0.12,
    metalness: 0.9,
  });
  const patchMat = new THREE.MeshStandardMaterial({
    color: patchHex,
    emissive: patchHex,
    emissiveIntensity: 0.18,
    roughness: 0.65,
    metalness: 0.1,
  });
  const gunMat = new THREE.MeshStandardMaterial({
    color: 0x181b20,
    roughness: 0.28,
    metalness: 0.86,
  });

  // Helper to build articulated leg (thigh -> knee pad -> shin -> boot)
  const buildLeg = (side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.135, 0.88, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.078, 0.42, 10), uniformMat);
    thigh.position.set(0, -0.21, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    // Drop-leg holster on right thigh
    if (side === 1) {
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.11), plateCarrierMat);
      holster.position.set(0.085, -0.18, 0);
      hip.add(holster);
    }

    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    hip.add(knee);

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), bootMat);
    kneePad.scale.set(0.95, 0.9, 1.1);
    kneePad.position.set(0, 0, 0.042);
    knee.add(kneePad);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.062, 0.36, 10), uniformMat);
    shin.position.set(0, -0.19, 0);
    shin.castShadow = true;
    knee.add(shin);

    // Tactical combat boot
    const bootAnkle = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.068, 0.1, 10), bootMat);
    bootAnkle.position.set(0, -0.37, 0);
    knee.add(bootAnkle);
    const bootFoot = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.085, 0.25), bootMat);
    bootFoot.position.set(0, -0.405, 0.055);
    bootFoot.castShadow = true;
    knee.add(bootFoot);

    return { hip, knee };
  };

  const lLeg = buildLeg(-1);
  const rLeg = buildLeg(1);
  body.add(lLeg.hip, rLeg.hip);

  // Pelvis & tactical battle belt
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.165, 0.18, 12), uniformMat);
  pelvis.scale.set(1.25, 1, 0.85);
  pelvis.position.set(0, 0.91, 0);
  body.add(pelvis);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.26), plateCarrierMat);
  belt.position.set(0, 0.96, 0);
  body.add(belt);

  // Upper body pivot (tilts smoothly with aim pitch & breathing)
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.99, 0);
  body.add(upperBody);

  // Torso (tapered athletic upper chest)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.48, 12), uniformMat);
  torso.scale.set(1.18, 1, 0.78);
  torso.position.set(0, 0.24, 0);
  torso.castShadow = true;
  upperBody.add(torso);

  // Ballistic plate carrier front/back + cummerbund + modular mag pouches
  const plateFront = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.09), plateCarrierMat);
  plateFront.position.set(0, 0.24, 0.135);
  plateFront.castShadow = true;
  upperBody.add(plateFront);
  const plateBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.35, 0.1), plateCarrierMat);
  plateBack.position.set(0, 0.24, -0.14);
  upperBody.add(plateBack);
  // Hydration/assault pack
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.11), plateCarrierMat);
  pack.position.set(0, 0.24, -0.22);
  upperBody.add(pack);
  // 3 front rifle mag pouches
  for (let i = -1; i <= 1; i++) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.12, 0.048), helmetMat);
    pouch.position.set(i * 0.095, 0.14, 0.19);
    upperBody.add(pouch);
  }
  // Shoulder straps + team ID patch strips
  const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.06, 0.26), plateCarrierMat);
  strapL.position.set(-0.12, 0.45, 0);
  upperBody.add(strapL);
  const strapR = strapL.clone();
  strapR.position.x = 0.12;
  upperBody.add(strapR);

  // Articulated shoulders, arms, elbow pads & tactical gloves holding rifle
  const buildArm = (side: -1 | 1) => {
    const sh = new THREE.Group();
    sh.position.set(side * 0.275, 0.4, 0.02);
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.092, 10, 8), uniformMat);
    pauldron.scale.set(0.95, 1.0, 0.9);
    sh.add(pauldron);
    // High-contrast team shoulder ID patch
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.075, 0.085), patchMat);
    patch.position.set(side * 0.084, -0.02, 0);
    sh.add(patch);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.056, 0.26, 8), uniformMat);
    upper.position.set(0, -0.14, 0.06);
    upper.rotation.x = -0.58;
    sh.add(upper);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 0.26, 8), uniformMat);
    fore.position.set(side === 1 ? -0.08 : 0.12, -0.16, 0.24);
    fore.rotation.x = -Math.PI / 2 + 0.1;
    fore.rotation.z = side * 0.35;
    sh.add(fore);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), bootMat);
    glove.position.set(side === 1 ? -0.14 : 0.22, -0.14, 0.36);
    sh.add(glove);
    return sh;
  };
  upperBody.add(buildArm(-1), buildArm(1));

  // Two-handed tactical carbine held in ready aim stance
  const rifle = new THREE.Group();
  rifle.position.set(0.11, 0.26, 0.32);
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.072, 0.44), gunMat);
  rec.position.set(0, 0, 0.1);
  rec.castShadow = true;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.36, 10), gunMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.012, 0.46);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.15, 0.058), bootMat);
  mag.position.set(0, -0.085, 0.16);
  mag.rotation.x = -0.22;
  const optic = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.038, 0.072), bootMat);
  optic.position.set(0, 0.055, 0.04);
  rifle.add(rec, barrel, mag, optic);
  upperBody.add(rifle);

  // Remote gunfire muzzle flash
  const muzzleFlash = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.11, 0),
    new THREE.MeshBasicMaterial({
      color: 0xffe09c,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  muzzleFlash.position.set(0.11, 0.27, 0.98);
  muzzleFlash.visible = false;
  upperBody.add(muzzleFlash);

  // Head + Neck Gaiter + FAST Ballistic Helmet + Ear-Pro + NVG Mount + Goggles
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.56, 0);
  upperBody.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.086, 0.12, 10), skinBalaclavaMat);
  neck.position.set(0, -0.04, 0);
  headGroup.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), skinBalaclavaMat);
  skull.scale.set(0.95, 1.08, 1.02);
  skull.position.set(0, 0.08, 0.01);
  skull.castShadow = true;
  headGroup.add(skull);

  // Ballistic Helmet shell dome
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    helmetMat,
  );
  helmet.scale.set(1.0, 1.02, 1.08);
  helmet.position.set(0, 0.095, -0.005);
  helmet.castShadow = true;
  headGroup.add(helmet);

  // NVG Shroud Mount on helmet front
  const nvg = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.056, 0.032), bootMat);
  nvg.position.set(0, 0.18, 0.135);
  headGroup.add(nvg);

  // Comms Ear-Pro headset cups
  const earL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.092, 0.072), plateCarrierMat);
  earL.position.set(-0.14, 0.07, -0.01);
  const earR = earL.clone();
  earR.position.x = 0.14;
  headGroup.add(earL, earR);

  // Tinted tactical goggles / visor band
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.068, 0.046), gogglesMat);
  visor.position.set(0, 0.092, 0.118);
  headGroup.add(visor);

  // Ground contact shadow disc
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 18),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.025;
  root.add(shadowDisc);

  return {
    root,
    body,
    upperBody,
    headGroup,
    leftLeg: lLeg.hip,
    rightLeg: rLeg.hip,
    leftShin: lLeg.knee,
    rightShin: rLeg.knee,
    muzzleFlash,
    hitMats: [uniformMat, plateCarrierMat, helmetMat],
    shadowDisc,
    dispose: () => {
      uniformTex.dispose();
      uniformMat.dispose();
      plateCarrierMat.dispose();
      helmetMat.dispose();
      bootMat.dispose();
      skinBalaclavaMat.dispose();
      gogglesMat.dispose();
      patchMat.dispose();
      gunMat.dispose();
      (muzzleFlash.material as THREE.Material).dispose();
      (shadowDisc.material as THREE.Material).dispose();
      root.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).geometry.dispose();
        }
      });
    },
  };
}
