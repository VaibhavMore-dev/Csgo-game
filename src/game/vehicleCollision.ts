import type { MapBlock, VehicleSpec } from './types';

function rotateOffset(lx: number, lz: number, yaw: number): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [lx * c + lz * s, -lx * s + lz * c];
}

/**
 * Axis-aligned world bounds helper for rotated local vehicle sub-parts.
 * Note: For 0/90/180/270-degree placements, bounds match the hull millimeter-exact;
 * angled vehicles use tightly fitted sub-boxes leaving real window/undercarriage gaps.
 */
function vehiclePart(
  spec: VehicleSpec,
  partId: string,
  lx: number,
  y: number,
  lz: number,
  lw: number,
  h: number,
  ld: number,
  material: MapBlock['material'] = 'metal_car',
  breakable = false,
): MapBlock {
  const [rx, rz] = rotateOffset(lx, lz, spec.yaw);
  const c = Math.abs(Math.cos(spec.yaw));
  const s = Math.abs(Math.sin(spec.yaw));
  const w = lw * c + ld * s;
  const d = lw * s + ld * c;
  return {
    id: `${spec.id}-${partId}`,
    x: spec.x + rx,
    y,
    z: spec.z + rz,
    w,
    h,
    d,
    material,
    collisionOnly: true,
    breakable,
    noShadow: true,
  };
}

/**
 * Exact compound multi-box collision geometry matching each battle-damaged vehicle's
 * real silhouette so bullets pass cleanly through blown-out windows, players peek over
 * crumpled hoods, and leg shots sneak under raised chassis/axles (NO invisible solid boxes).
 */
export function buildVehicleCollisionBlocks(spec: VehicleSpec): MapBlock[] {
  if (spec.kind === 'mrap') {
    // Burned-Out Armored MRAP (~2.5m wide x 5.8m long x 2.65m tall)
    // Leaves real undercarriage leg-shot gap (y=0..0.48) and open blown-out side window band (y=1.36..2.06)
    return [
      // Engine hood block (crouch/standing peek height 1.18m)
      vehiclePart(spec, 'hood', 0, 0.42, 1.95, 2.2, 0.78, 1.65, 'metal_car'),
      // Lower armored cab/hull tub (leaves undercarriage gap under body!)
      vehiclePart(spec, 'hull', 0, 0.48, -0.45, 2.38, 0.92, 3.2, 'steel'),
      // Armored roof slab (thin top cap above window sightline gap!)
      vehiclePart(spec, 'roof', 0, 2.12, -0.45, 2.32, 0.42, 3.05, 'steel'),
      // Thin structural window pillars framing real shoot-through gaps
      vehiclePart(spec, 'pil-fl', -1.05, 1.38, 0.92, 0.24, 0.76, 0.26, 'steel'),
      vehiclePart(spec, 'pil-fr', 1.05, 1.38, 0.92, 0.24, 0.76, 0.26, 'steel'),
      vehiclePart(spec, 'pil-bl', -1.05, 1.38, -1.85, 0.28, 0.76, 0.3, 'steel'),
      vehiclePart(spec, 'pil-br', 1.05, 1.38, -1.85, 0.28, 0.76, 0.3, 'steel'),
      // Front/rear armored tire axles (shoot between wheels underneath!)
      vehiclePart(spec, 'whl-fl', -1.08, 0, 1.72, 0.46, 0.92, 0.92, 'sandbag'),
      vehiclePart(spec, 'whl-fr', 1.08, 0, 1.72, 0.46, 0.92, 0.92, 'sandbag'),
      vehiclePart(spec, 'whl-bl', -1.08, 0, -1.48, 0.48, 0.94, 0.94, 'sandbag'),
      vehiclePart(spec, 'whl-br', 1.08, 0, -1.48, 0.48, 0.94, 0.94, 'sandbag'),
      // Shatterable cracked front windshield glass pane
      vehiclePart(spec, 'windshield', 0, 1.38, 0.94, 1.76, 0.72, 0.08, 'glass', true),
    ];
  }

  if (spec.kind === 'sedan') {
    // Wrecked Civilian Sedan / Hatchback (~1.95m wide x 4.5m long x 1.56m tall)
    return [
      // Popped crumpled front hood (low peek height ~0.92m)
      vehiclePart(spec, 'hood', 0, 0.22, 1.48, 1.84, 0.7, 1.35, 'metal_car'),
      // Cabin lower doors
      vehiclePart(spec, 'doors', 0, 0.24, -0.1, 1.9, 0.72, 1.88, 'metal_car'),
      // Trunk deck
      vehiclePart(spec, 'trunk', 0, 0.24, -1.62, 1.82, 0.68, 1.15, 'metal_car'),
      // Sedan roof (shoot straight through side windows!)
      vehiclePart(spec, 'roof', 0, 1.38, -0.14, 1.66, 0.16, 1.68, 'metal_car'),
      // Shatterable side & front windows
      vehiclePart(spec, 'glass-l', -0.84, 0.96, -0.1, 0.08, 0.42, 1.55, 'glass', true),
      vehiclePart(spec, 'glass-r', 0.84, 0.96, -0.1, 0.08, 0.42, 1.55, 'glass', true),
      vehiclePart(spec, 'glass-f', 0, 0.96, 0.78, 1.52, 0.42, 0.08, 'glass', true),
      // Wheels
      vehiclePart(spec, 'whl-fl', -0.82, 0, 1.25, 0.3, 0.56, 0.56, 'sandbag'),
      vehiclePart(spec, 'whl-fr', 0.82, 0, 1.25, 0.3, 0.56, 0.56, 'sandbag'),
      vehiclePart(spec, 'whl-bl', -0.82, 0, -1.32, 0.3, 0.56, 0.56, 'sandbag'),
      vehiclePart(spec, 'whl-br', 0.82, 0, -1.32, 0.3, 0.56, 0.56, 'sandbag'),
    ];
  }

  // Overturned / Tilted Military Cargo Truck (~2.65m wide x 7.2m long)
  return [
    // Cab front engine/lower shell (raised undercarriage gap under rear bed)
    vehiclePart(spec, 'cab-low', 0, 0.38, 2.3, 2.42, 1.02, 2.05, 'metal_car'),
    vehiclePart(spec, 'cab-roof', 0, 2.18, 2.05, 2.36, 0.32, 1.5, 'metal_car'),
    vehiclePart(spec, 'cab-glass', 0, 1.4, 2.75, 1.98, 0.74, 0.1, 'glass', true),
    // Tilted cargo bed side deck + lower frame (leaves crawl/leg-shot peek clearance underneath!)
    vehiclePart(spec, 'bed-floor', 0, 0.62, -1.15, 2.52, 0.68, 4.45, 'wood'),
    vehiclePart(spec, 'bed-rail-l', -1.18, 1.3, -1.15, 0.22, 0.96, 4.2, 'wood'),
    vehiclePart(spec, 'bed-rail-r', 1.18, 1.3, -1.15, 0.22, 0.82, 4.2, 'wood'),
    // Spilled supply crate next to rear ramp
    vehiclePart(spec, 'spill-crate', 1.65, 0, -2.5, 1.15, 1.05, 1.15, 'wood'),
    // Axles
    vehiclePart(spec, 'whl-fl', -1.12, 0, 2.3, 0.44, 0.94, 0.94, 'sandbag'),
    vehiclePart(spec, 'whl-fr', 1.12, 0, 2.3, 0.44, 0.94, 0.94, 'sandbag'),
    vehiclePart(spec, 'whl-rl', -1.12, 0, -2.0, 0.48, 0.98, 0.98, 'sandbag'),
    vehiclePart(spec, 'whl-rr', 1.12, 0, -2.0, 0.48, 0.98, 0.98, 'sandbag'),
  ];
}

export function expandVehiclesToBlocks(vehicles?: VehicleSpec[]): MapBlock[] {
  if (!vehicles || vehicles.length === 0) return [];
  const out: MapBlock[] = [];
  for (const v of vehicles) {
    out.push(...buildVehicleCollisionBlocks(v));
  }
  return out;
}
