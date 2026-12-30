import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AABB,
  BombHudState,
  ClientInputFrame,
  GameMode,
  HudState,
  KillFeedEntry,
  MapDefinition,
  MatchResultSnapshot,
  RoundPhase,
  SkinId,
  Team,
  UtilityId,
  WeaponId,
} from './types';
import type { GameSettings } from './settings';
import { HybridRayTracingPipeline } from './rtPipeline';
import { BUILTIN_MAPS } from './maps';
import { WEAPONS } from './weapons';
import { expandVehiclesToBlocks } from './vehicleCollision';
import { buildVehicleMesh, type VehicleRig } from './vehicleModels';
import { freshUtilities } from './economy';
import {
  PLAYER_CROUCH_EYE,
  PLAYER_EYE_HEIGHT,
  buildAABBs,
  clampPitch,
  forwardFromYawPitch,
  lerpAngle,
  raycastWorld,
} from './physics';
import { stepPlayerMovement, type KinematicState } from './movement';
import type { DecodedServerSnapshot, DecodedSnapshotPlayer } from './protocol';
import {
  createArenaMaterials,
  createContactShadowTexture,
  createImpactDecalTexture,
  type MaterialLibrary,
} from './textures';
import {
  buildOperatorModel,
  buildWeaponViewmodel,
  buildWorldDroppedWeapon,
  type OperatorRig,
  type WeaponRig,
} from './models';
import { TacticalAudioEngine } from './audio';
import type {
  BombUpdateMessage,
  EconomyUpdateMessage,
  GameNetworkClient,
  RosterEntry,
  RoundUpdateMessage,
} from './network';

export type EngineMode = 'title' | 'playing' | 'paused' | 'gameover';

interface InterpSample {
  serverTime: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  sprinting: boolean;
  alive: boolean;
  hitFlash: number;
}

interface RemotePeerVisual {
  id: string;
  slot: number;
  name: string;
  team: Team;
  skin: SkinId;
  rig: OperatorRig;
  samples: InterpSample[];
  walkPhase: number;
  muzzleTimer: number;
  stepTimer: number;
  koTimer: number;
  lastAlive: boolean;
  kills: number;
  deaths: number;
  headshots: number;
  ping: number;
  speaking: boolean;
  x: number;
  y: number;
  z: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  life: number;
  maxLife: number;
}

interface CasingSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  vrx: number;
  vry: number;
  life: number;
}

interface TracerSlot {
  mesh: THREE.Mesh;
  life: number;
}

const FIXED_DT = 1 / 60;
const INTERP_DELAY_MS = 95;
const MAX_EXTRAP_MS = 80;
const MAX_PARTICLES = 160;
const MAX_CASINGS = 32;
const MAX_TRACERS = 24;
const MAX_DECALS = 48;

// Pre-allocated scratch math helpers (zero GC in hot loops)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vDir = { x: 0, y: 0, z: -1 };
const _vOrigin = { x: 0, y: 1.62, z: 0 };
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _mat4 = new THREE.Matrix4();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _up = new THREE.Vector3(0, 0, 1);

function createSoftSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  // Multi-lobe fluffy radial smoke puff with smooth zero-alpha edge falloff
  const lobes: Array<[number, number, number, number]> = [
    [64, 64, 58, 0.52],
    [48, 56, 38, 0.34],
    [78, 58, 36, 0.32],
    [56, 76, 34, 0.28],
    [74, 72, 32, 0.26],
  ];
  for (const [cx, cy, r, a] of lobes) {
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, `rgba(180, 184, 190, ${a})`);
    g.addColorStop(0.45, `rgba(120, 124, 130, ${a * 0.58})`);
    g.addColorStop(1, 'rgba(60, 64, 70, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSunbeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 256);
  // Horizontal bell-curve feathered beam
  const hg = ctx.createLinearGradient(0, 0, 128, 0);
  hg.addColorStop(0.0, 'rgba(255,244,214,0)');
  hg.addColorStop(0.32, 'rgba(255,244,214,0.35)');
  hg.addColorStop(0.5, 'rgba(255,248,224,0.75)');
  hg.addColorStop(0.68, 'rgba(255,244,214,0.35)');
  hg.addColorStop(1.0, 'rgba(255,244,214,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, 0, 128, 256);
  // Soft vertical fade at top & bottom using destination-in
  ctx.globalCompositeOperation = 'destination-in';
  const vg = ctx.createLinearGradient(0, 0, 0, 256);
  vg.addColorStop(0.0, 'rgba(255,255,255,0)');
  vg.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  vg.addColorStop(0.68, 'rgba(255,255,255,0.45)');
  vg.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, 128, 256);
  ctx.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudState) => void;
  onModeChange: (mode: EngineMode) => void;
  onMatchEnd: (res: MatchResultSnapshot) => void;
  onToggleBuyMenu?: () => void;
}

export class BreachlineEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private weaponScene: THREE.Scene;
  private weaponCamera: THREE.PerspectiveCamera;
  private envTexture: THREE.Texture;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private muzzleLight: THREE.PointLight;
  private audio = new TacticalAudioEngine();
  private net: GameNetworkClient;
  private cb: EngineCallbacks;
  private settings: GameSettings;
  private rtPipeline: HybridRayTracingPipeline | null = null;
  private puddleGroup = new THREE.Group();
  private isSoftwareGl = false;
  private maxAniso = 4;

  // Map & geometry
  private currentMap: MapDefinition = BUILTIN_MAPS[0];
  private arenaGroup = new THREE.Group();
  private materials: MaterialLibrary | null = null;
  private allAabbs: AABB[] = [];
  private aabbs: AABB[] = [];
  private shatteredGlass = new Set<string>();
  private vehicleRigs: VehicleRig[] = [];
  private glassPaneMeshes = new Map<string, THREE.Mesh>();
  private titleHeroGroup = new THREE.Group();
  private titleOperator: OperatorRig | null = null;
  private dustPoints: THREE.Points | null = null;
  private smokeOrigins: THREE.Vector3[] = [];
  private smokePuffs: Array<{
    sprite: THREE.Sprite;
    mat: THREE.SpriteMaterial;
    origin: THREE.Vector3;
    phase: number;
    speed: number;
    driftX: number;
    driftZ: number;
    rotSpeed: number;
  }> = [];
  private emberPoints: THREE.Points | null = null;
  private activeSmokeClouds: Array<{ id: string; group: THREE.Group; remaining: number }> = [];
  private activeMolotovs: Array<{ id: string; mesh: THREE.Mesh; remaining: number }> = [];
  private thrownProjectiles: Array<{ id: string; mesh: THREE.Mesh; vx: number; vy: number; vz: number; fuse: number }> = [];
  private droppedWeaponMeshes = new Map<string, THREE.Group>();
  private plantedBombMesh: THREE.Group | null = null;
  private contactShadowTex: THREE.CanvasTexture;
  private decalTex: THREE.CanvasTexture;

  // Zero-GC object pools
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private casingMesh: THREE.InstancedMesh;
  private casings: CasingSlot[] = [];
  private tracers: TracerSlot[] = [];
  private decalMeshes: THREE.Mesh[] = [];
  private decalCursor = 0;

  // First-person weapon viewmodel
  private weaponRig: WeaponRig | null = null;
  private currentWeapon: WeaponId = 'rifle';
  private lastWeapon: WeaponId = 'pistol';
  private ownedWeapons: WeaponId[] = ['rifle', 'smg', 'sniper', 'pistol', 'knife'];
  private utilities: Record<UtilityId, number> = freshUtilities();
  private playerSkin: SkinId = 'carbon';
  private playerName = 'Operator';
  private playerTeam: Team = 'alpha';
  private scoped = false;
  private inspectTimer = 0;
  private viewmodelKickZ = 0;
  private boltOffset = 0;
  private muzzleFlashTimer = 0;
  private swayX = 0;
  private swayY = 0;
  private headBobPhase = 0;

  // Local player physics state + client-side prediction / reconciliation
  private kin: KinematicState = {
    x: 0,
    y: 0,
    z: 58,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    crouching: false,
    sprinting: false,
  };
  private prevKinX = 0;
  private prevKinY = 0;
  private prevKinZ = 58;
  private yaw = 0;
  private pitch = 0;
  private hp = 100;
  private hpGhost = 100;
  private armor = 100;
  private hasHelmet = false;
  private hasDefuseKit = false;
  private cash = 800;
  private inBuyZone = false;
  private cashByPlayer = new Map<string, number>();
  private ammoByWeapon: Record<WeaponId, { ammo: number; reserve: number }> = {
    rifle: { ammo: WEAPONS.rifle.magSize, reserve: WEAPONS.rifle.reserveAmmo },
    smg: { ammo: WEAPONS.smg.magSize, reserve: WEAPONS.smg.reserveAmmo },
    sniper: { ammo: WEAPONS.sniper.magSize, reserve: WEAPONS.sniper.reserveAmmo },
    pistol: { ammo: WEAPONS.pistol.magSize, reserve: WEAPONS.pistol.reserveAmmo },
    knife: { ammo: 0, reserve: 0 },
    c4: { ammo: 0, reserve: 0 },
  };
  private reloading = false;
  private reloadTimer = 0;
  private fireCooldown = 0;
  private alive = true;
  private spawnProtected = false;
  private respawnIn = 0;
  private kills = 0;
  private deaths = 0;
  private headshots = 0;
  private stepTimer = 0;

  // Competitive round & bomb state
  private gameMode: GameMode = 'competitive';
  private roundNumber = 1;
  private roundPhase: RoundPhase = 'freeze';
  private bombState: BombHudState = {
    status: 'carried',
    site: null,
    x: 0,
    z: 0,
    fuseRemaining: 40,
    plantProgress: 0,
    defuseProgress: 0,
    carrierId: null,
    inSiteZone: null,
  };
  private plantingHeld = false;
  private defusingHeld = false;

  // Prediction buffer
  private seqCounter = 0;
  private inputTickCounter = 0;
  private pendingInputs: ClientInputFrame[] = [];
  private roomCode: string | null = null;
  private roundTarget = 20;
  private alphaScore = 0;
  private betaScore = 0;
  private timeRemaining = 480;
  private killFeed: KillFeedEntry[] = [];
  private rosterBySlot = new Map<number, RosterEntry>();
  private remotePeers = new Map<string, RemotePeerVisual>();
  private remotePeersBySlot = new Map<number, RemotePeerVisual>();

  // Match/HUD transient states
  private mode: EngineMode = 'title';
  private hitMarker: 'none' | 'hit' | 'headshot' | 'kill' = 'none';
  private hitMarkerTimer = 0;
  private damageFlash = 0;
  private flashAlpha = 0;
  private flashDecaySpeed = 1.0;
  private roundBanner = '';
  private roundBannerTimer = 0;
  private pointerLocked = false;
  private voiceActive = false;
  private voicePeers = 0;
  private hudThrottle = 0;
  private titleFlyTime = 0;
  private resizeObserver: ResizeObserver;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private minimapCtx: CanvasRenderingContext2D | null = null;

  // Input state
  private keys = new Set<string>();
  private mouseDown = false;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchFire = false;
  private draggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private pendingJump = false;
  private crouchToggled = false;
  private sprintToggled = false;

  // Decoupled fixed-timestep + 120+ FPS loop
  private rafId: number | null = null;
  private syncTimer: number | null = null;
  private disposed = false;
  private lastFrameMs = performance.now();
  private lastRenderMs = performance.now();
  private accumulator = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 0;
  private lastSnapReceivedAt = 0;

  constructor(
    container: HTMLElement,
    settings: GameSettings,
    net: GameNetworkClient,
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.settings = settings;
    this.net = net;
    this.cb = callbacks;
    this.syncAudioSettings(settings);

    // Low-latency WebGL2 context setup
    const canvas = document.createElement('canvas');
    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        antialias: true,
        powerPreference: 'high-performance',
        desynchronized: true,
        preserveDrawingBuffer: false,
      });
    } catch {
      gl = null;
    }
    this.renderer = gl
      ? new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, powerPreference: 'high-performance' })
      : new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.autoClear = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Honest software-WebGL detection strictly via GPU renderer string
    const rawGl = this.renderer.getContext();
    const dbg = rawGl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg
      ? String(rawGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
      : String(rawGl.getParameter(rawGl.RENDERER) || '');
    this.isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen/i.test(rendererStr);
    this.maxAniso = this.isSoftwareGl ? 1 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    container.appendChild(this.renderer.domElement);

    // Main world scene & camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(settings.fov, 16 / 9, 0.1, 420);
    this.camera.rotation.order = 'YXZ';

    // Separate viewmodel scene & camera so weapon never clips into walls
    this.weaponScene = new THREE.Scene();
    this.weaponCamera = new THREE.PerspectiveCamera(62, 16 / 9, 0.02, 8);

    // IBL PBR Environment via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = settings.preset !== 'low' && settings.reflectionsBoost ? this.envTexture : null;
    this.weaponScene.environment = this.envTexture;

    // Main Arena Lighting (warm key + cool hemisphere fill)
    this.sunLight = new THREE.DirectionalLight(0xfff3d9, 2.6);
    this.sunLight.position.set(68, 86, 42);
    this.sunLight.castShadow = !this.isSoftwareGl && settings.shadowQuality !== 'off';
    const shadowSize = settings.shadowQuality === 'ultra' ? 2048 : 1024;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 240;
    const f = 58;
    this.sunLight.shadow.camera.left = -f;
    this.sunLight.shadow.camera.right = f;
    this.sunLight.shadow.camera.top = f;
    this.sunLight.shadow.camera.bottom = -f;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight, this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x9ec6eb, 0x76644c, 0.98);
    this.scene.add(this.hemiLight);

    // Viewmodel matching illumination + dynamic 1-2 frame muzzle light
    this.weaponScene.add(new THREE.HemisphereLight(0xd8e8f8, 0x5c5346, 1.35));
    const wpKey = new THREE.DirectionalLight(0xfff2d8, 2.1);
    wpKey.position.set(3, 5, 2);
    this.weaponScene.add(wpKey);

    this.muzzleLight = new THREE.PointLight(0xffd27a, 0, 14, 1.6);
    this.scene.add(this.muzzleLight);

    this.scene.add(this.arenaGroup);
    this.scene.add(this.puddleGroup);
    this.scene.add(this.titleHeroGroup);
    this.contactShadowTex = createContactShadowTexture();
    this.decalTex = createImpactDecalTexture();

    // === Zero-GC Pooled Particles (sparks, dust chips, wood splinters) ===
    const partGeo = new THREE.BoxGeometry(0.085, 0.085, 0.085);
    const partMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.count = MAX_PARTICLES;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, scale: 0, life: 0, maxLife: 1,
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
    }
    this.scene.add(this.particleMesh);

    // === Zero-GC Pooled Spinning Brass Shell Casings ===
    const casingGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.036, 6);
    casingGeo.rotateZ(Math.PI / 2);
    const casingMat = new THREE.MeshStandardMaterial({
      color: 0xd9b35a,
      metalness: 0.92,
      roughness: 0.22,
    });
    this.casingMesh = new THREE.InstancedMesh(casingGeo, casingMat, MAX_CASINGS);
    this.casingMesh.frustumCulled = false;
    this.casingMesh.count = MAX_CASINGS;
    for (let i = 0; i < MAX_CASINGS; i++) {
      this.casings.push({
        active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, vrx: 0, vry: 0, life: 0,
      });
      _mat4.makeScale(0, 0, 0);
      this.casingMesh.setMatrixAt(i, _mat4);
    }
    this.scene.add(this.casingMesh);

    // === Zero-GC Pooled Tracer Beams ===
    const tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5);
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < MAX_TRACERS; i++) {
      const m = new THREE.Mesh(
        tracerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffe4aa,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      m.visible = false;
      this.scene.add(m);
      this.tracers.push({ mesh: m, life: 0 });
    }

    // === Zero-GC Pooled Surface Impact Decals ===
    const decalGeo = new THREE.PlaneGeometry(0.18, 0.18);
    const decalMat = new THREE.MeshBasicMaterial({
      map: this.decalTex,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < MAX_DECALS; i++) {
      const d = new THREE.Mesh(decalGeo, decalMat);
      d.visible = false;
      this.scene.add(d);
      this.decalMeshes.push(d);
    }

    this.rtPipeline = new HybridRayTracingPipeline(
      container.clientWidth || 1280,
      container.clientHeight || 720,
      this.isSoftwareGl,
    );
    this.applySettings(settings);
    this.loadMap(BUILTIN_MAPS[0]);
    this.rebuildWeaponViewmodel();
    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.handleResize();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.setMode('title');
    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => this.tickFrame());
  }

  private handleResize() {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.weaponCamera.aspect = w / h;
    this.weaponCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.updatePixelRatio();
    this.rtPipeline?.resize(
      Math.round(w * (this.isSoftwareGl ? 0.65 : this.settings.renderScale / 100)),
      Math.round(h * (this.isSoftwareGl ? 0.65 : this.settings.renderScale / 100)),
    );
  }

  private updatePixelRatio() {
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      return;
    }
    const base = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.max(0.5, Math.min(1.0, this.settings.renderScale / 100));
    this.renderer.setPixelRatio(Math.max(0.5, Math.min(2, base * scale)));
  }

  private syncAudioSettings(s: GameSettings) {
    this.audio.volume = s.audio.masterVolume;
    this.audio.sfxVolume = s.audio.sfxVolume;
    this.audio.footstepsVolume = s.audio.footstepsVolume;
    this.audio.hitmarkerVolume = s.audio.hitmarkerVolume;
    this.audio.utilityVolume = s.audio.utilityVolume;
    this.audio.uiVolume = s.audio.uiVolume;
    this.audio.muted = s.audio.muted;
  }

  public playUiHover() {
    this.audio.playUiHover();
  }

  public playUiClick() {
    this.audio.playUiClick();
  }

  public playBuyConfirm() {
    this.audio.playBuyConfirm();
  }

  public updateSettings(next: GameSettings) {
    this.settings = next;
    this.applySettings(next);
  }

  private applySettings(s: GameSettings) {
    this.syncAudioSettings(s);
    this.camera.fov = this.scoped ? WEAPONS[this.currentWeapon].scopeFov ?? s.fov : s.fov;
    this.camera.updateProjectionMatrix();

    // 3-tier graphics pipeline live switch (zero disconnect, zero reload!)
    const isLow = s.preset === 'low';
    const isRT = s.preset === 'ultra_rt';
    this.scene.environment = !isLow && s.reflectionsBoost ? this.envTexture : null;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && !isLow && s.shadowQuality !== 'off';
    this.sunLight.castShadow = !this.isSoftwareGl && !isLow && s.shadowQuality !== 'off';
    const targetSize = s.shadowQuality === 'ultra' || isRT ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.x !== targetSize && !this.isSoftwareGl) {
      this.sunLight.shadow.mapSize.set(targetSize, targetSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    // Crisp exposure tuned per tier
    this.renderer.toneMappingExposure = isLow ? 1.02 : isRT ? 0.96 : 0.92;
    this.puddleGroup.visible = !isLow;
    this.puddleGroup.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
      if (m && m.isMeshPhysicalMaterial) {
        m.roughness = isRT ? 0.04 : 0.24;
        m.clearcoat = isRT ? 1.0 : 0.35;
        m.opacity = isRT ? 0.62 : 0.28;
        m.envMapIntensity = isRT ? 1.65 : 0.85;
      }
    });

    // Clear fog slightly in LOW for maximum competitive visibility
    if (this.scene.fog && (this.scene.fog as THREE.FogExp2).isFogExp2) {
      (this.scene.fog as THREE.FogExp2).density = isLow
        ? this.currentMap.theme.fogDensity * 0.35
        : this.currentMap.theme.fogDensity;
    }

    this.updatePixelRatio();
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.rtPipeline?.resize(
      Math.round(w * (this.isSoftwareGl ? 0.65 : s.renderScale / 100)),
      Math.round(h * (this.isSoftwareGl ? 0.65 : s.renderScale / 100)),
    );
  }

  public setProfile(name: string, skin: SkinId) {
    this.playerName = name.trim() || 'Operator';
    if (this.playerSkin !== skin) {
      this.playerSkin = skin;
      this.rebuildWeaponViewmodel();
    }
  }

  public setMinimapCanvas(el: HTMLCanvasElement | null) {
    this.minimapCanvas = el;
    this.minimapCtx = el ? el.getContext('2d') : null;
    if (this.minimapCtx) {
      this.drawMinimap(this.camera.position.x, this.camera.position.z);
    }
  }

  public setVoiceHud(active: boolean, peerCount: number) {
    this.voiceActive = active;
    this.voicePeers = peerCount;
  }

  public setMode(next: EngineMode) {
    this.mode = next;
    document.body.dataset.state = next;
    this.titleHeroGroup.visible = next === 'title';
    if (next !== 'playing') {
      this.keys.clear();
      this.mouseDown = false;
      this.touchFire = false;
      this.scoped = false;
      this.crouchToggled = false;
      this.sprintToggled = false;
      this.plantingHeld = false;
      this.defusingHeld = false;
      this.camera.fov = next === 'title' ? 48 : this.settings.fov;
      this.camera.updateProjectionMatrix();
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.camera.fov = this.settings.fov;
      this.camera.updateProjectionMatrix();
    }
    this.cb.onModeChange(next);
  }

  public loadMap(map: MapDefinition) {
    this.currentMap = map;
    // Dispose old arena children
    while (this.arenaGroup.children.length > 0) {
      const ch = this.arenaGroup.children[0];
      this.arenaGroup.remove(ch);
      if ((ch as THREE.Mesh).isMesh) {
        (ch as THREE.Mesh).geometry.dispose();
      }
    }
    this.materials?.dispose();
    this.materials = createArenaMaterials(map.theme, map.biome, this.maxAniso);

    // Clear decals on map switch
    for (const d of this.decalMeshes) d.visible = false;

    // Sky dome gradient matching crisp competitive daylight
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const grad = sctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, `#${map.theme.skyTop.toString(16).padStart(6, '0')}`);
    grad.addColorStop(0.38, `#${map.theme.skyTop.toString(16).padStart(6, '0')}`);
    grad.addColorStop(0.51, `#${map.theme.skyHorizon.toString(16).padStart(6, '0')}`);
    grad.addColorStop(1.0, `#${map.theme.groundSecondary.toString(16).padStart(6, '0')}`);
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 4, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(280, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    this.arenaGroup.add(skyDome);

    this.scene.background = new THREE.Color(map.theme.skyHorizon);
    this.scene.fog = new THREE.FogExp2(map.theme.fogColor, map.theme.fogDensity);
    this.sunLight.color.setHex(map.theme.sunColor);
    this.sunLight.intensity = map.theme.sunIntensity;
    this.sunLight.position.set(...map.theme.sunPosition);
    this.hemiLight.color.setHex(map.theme.hemiSky);
    this.hemiLight.groundColor.setHex(map.theme.hemiGround);
    this.hemiLight.intensity = map.theme.hemiIntensity;

    // Ground & extended horizon skirt
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(map.width, map.depth),
      this.materials.ground,
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.arenaGroup.add(ground);

    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(map.width * 3.8, map.depth * 3.8),
      this.materials.outerGround,
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.06;
    this.arenaGroup.add(outer);

    // Reflective wet concrete puddles (visible in HIGH PBR & mirror-crisp in ULTRA RAY TRACING)
    while (this.puddleGroup.children.length > 0) {
      const ch = this.puddleGroup.children[0];
      this.puddleGroup.remove(ch);
      if ((ch as THREE.Mesh).isMesh) {
        (ch as THREE.Mesh).geometry.dispose();
        ((ch as THREE.Mesh).material as THREE.Material).dispose();
      }
    }
    const puddleMat = new THREE.MeshPhysicalMaterial({
      color: map.biome === 'alpine' ? 0x9bb2c7 : 0x3b4046,
      roughness: this.settings.preset === 'ultra_rt' ? 0.04 : 0.24,
      metalness: 0.72,
      clearcoat: this.settings.preset === 'ultra_rt' ? 1.0 : 0.35,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: this.settings.preset === 'ultra_rt' ? 0.62 : 0.28,
      depthWrite: false,
      envMapIntensity: this.settings.preset === 'ultra_rt' ? 1.65 : 0.85,
    });
    const puddleCoords: Array<[number, number, number, number]> = [
      [0, 32, 9.5, 6.2],
      [-14, 18, 7.2, 4.4],
      [16, -8, 8.8, 5.2],
      [0, -28, 10.0, 6.0],
      [-28, -22, 6.5, 4.2],
      [26, 22, 7.8, 4.6],
    ];
    for (const [px, pz, pw, pd] of puddleCoords) {
      const geo = new THREE.CircleGeometry(1, 24);
      const m = new THREE.Mesh(geo, puddleMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(px, 0.022, pz);
      m.scale.set(pw * 0.5, pd * 0.5, 1);
      this.puddleGroup.add(m);
    }
    this.puddleGroup.visible = this.settings.preset !== 'low';

    // Build tight accurate 3D blocks + grounded contact shadows on cover props
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const shadowPlaneGeo = new THREE.PlaneGeometry(1, 1);

    for (const b of map.blocks) {
      if (b.collisionOnly) continue;
      const mat =
        b.material === 'container' && b.colorVariant && this.materials.containers[b.colorVariant]
          ? this.materials.containers[b.colorVariant]
          : this.materials.blocks[b.material] ?? this.materials.blocks.concrete;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), mat);
      mesh.position.set(b.x, b.y + b.h * 0.5, b.z);
      const cast = !b.noShadow && !this.isSoftwareGl && b.h > 0.5;
      mesh.castShadow = cast;
      mesh.receiveShadow = !b.noShadow;
      this.arenaGroup.add(mesh);

      // Subtle grounded AO shadow disc underneath cover props sitting on floor
      if (
        b.y === 0 &&
        !b.noShadow &&
        (b.material === 'jersey' ||
          b.material === 'sandbag' ||
          b.material === 'wood' ||
          b.material === 'container')
      ) {
        const sh = new THREE.Mesh(shadowPlaneGeo, shadowMat);
        sh.rotation.x = -Math.PI / 2;
        sh.position.set(b.x, 0.02, b.z);
        sh.scale.set(b.w + 0.75, b.d + 0.75, 1);
        this.arenaGroup.add(sh);
      }
    }

    // === Detailed Battle-Damaged Vehicles (MRAP, Sedan, Cargo Truck) ===
    for (const vr of this.vehicleRigs) vr.dispose();
    this.vehicleRigs = [];
    this.glassPaneMeshes.clear();
    this.smokeOrigins = [];
    this.smokePuffs = [];
    if (map.vehicles) {
      for (const v of map.vehicles) {
        const rig = buildVehicleMesh(v, this.contactShadowTex, this.maxAniso);
        this.arenaGroup.add(rig.group);
        this.vehicleRigs.push(rig);
        for (const [partId, mesh] of rig.glassPanes.entries()) {
          this.glassPaneMeshes.set(partId, mesh);
        }
        if (v.hasSmoke) {
          this.smokeOrigins.push(rig.smokeOrigin.clone());
        }
      }
    }

    // === Rising Vehicle Engine Smoke Wisps (soft feathered radial sprites) ===
    const smokeTex = createSoftSmokeTexture();
    for (const origin of this.smokeOrigins) {
      for (let i = 0; i < 12; i++) {
        const smat = new THREE.SpriteMaterial({
          map: smokeTex,
          color: 0x45494f,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        });
        smat.rotation = Math.random() * Math.PI * 2;
        const sprite = new THREE.Sprite(smat);
        sprite.position.copy(origin);
        this.arenaGroup.add(sprite);
        this.smokePuffs.push({
          sprite,
          mat: smat,
          origin: origin.clone(),
          phase: i / 12,
          speed: 0.14 + (i % 4) * 0.032,
          driftX: 0.55 + (Math.random() - 0.5) * 0.45,
          driftZ: -0.35 + (Math.random() - 0.5) * 0.35,
          rotSpeed: (Math.random() - 0.5) * 0.35,
        });
      }
    }

    // === Painted Callout Stencils on Arena Walls (A, B, MID, SITE A →) ===
    if (map.stencils) {
      for (const st of map.stencils) {
        const sc = document.createElement('canvas');
        sc.width = 512;
        sc.height = 192;
        const sctx = sc.getContext('2d')!;
        sctx.clearRect(0, 0, 512, 192);
        sctx.font = '800 132px "Barlow Condensed", "Arial Narrow", sans-serif';
        sctx.textAlign = 'center';
        sctx.textBaseline = 'middle';
        sctx.fillStyle = st.color || '#f4f1ea';
        sctx.globalAlpha = 0.88;
        sctx.fillText(st.text, 256, 98);
        const stex = new THREE.CanvasTexture(sc);
        stex.colorSpace = THREE.SRGBColorSpace;
        const smat = new THREE.MeshBasicMaterial({
          map: stex,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        });
        const splane = new THREE.Mesh(new THREE.PlaneGeometry(st.width, st.height), smat);
        splane.position.set(st.x, st.y, st.z);
        splane.rotation.y = st.rotY;
        this.arenaGroup.add(splane);
      }
    }

    // === Ground Hazard-Striped Bomb Site Zones (A / B) ===
    if (map.bombSites) {
      for (const site of map.bombSites) {
        const bc = document.createElement('canvas');
        bc.width = 256;
        bc.height = 256;
        const bctx = bc.getContext('2d')!;
        bctx.clearRect(0, 0, 256, 256);
        bctx.strokeStyle = 'rgba(217, 38, 38, 0.72)';
        bctx.lineWidth = 10;
        bctx.setLineDash([18, 12]);
        bctx.beginPath();
        bctx.arc(128, 128, 114, 0, Math.PI * 2);
        bctx.stroke();
        bctx.setLineDash([]);
        bctx.font = '800 110px "Barlow Condensed", sans-serif';
        bctx.textAlign = 'center';
        bctx.textBaseline = 'middle';
        bctx.fillStyle = 'rgba(217, 38, 38, 0.42)';
        bctx.fillText(site.id, 128, 132);
        const btex = new THREE.CanvasTexture(bc);
        btex.colorSpace = THREE.SRGBColorSpace;
        const ring = new THREE.Mesh(
          new THREE.PlaneGeometry(site.radius * 1.45, site.radius * 1.45),
          new THREE.MeshBasicMaterial({ map: btex, transparent: true, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(site.x, 0.032, site.z);
        this.arenaGroup.add(ring);
      }
    }

    this.buildTitleHeroScene(map);

    this.shatteredGlass.clear();
    this.allAabbs = buildAABBs([...map.blocks, ...expandVehiclesToBlocks(map.vehicles)]);
    this.aabbs = this.allAabbs;
  }

  /** Build live 3D cinematic Home Screen framing operator beside smoking wrecked MRAP. */
  private buildTitleHeroScene(map: MapDefinition) {
    while (this.titleHeroGroup.children.length > 0) {
      this.titleHeroGroup.remove(this.titleHeroGroup.children[0]);
    }
    this.titleOperator?.dispose();
    this.titleOperator = null;
    this.dustPoints = null;
    this.emberPoints = null;

    const heroVeh = map.vehicles?.find((v) => v.hasSmoke) ?? map.vehicles?.[0];
    const hx = heroVeh ? heroVeh.x : 0;
    const hz = heroVeh ? heroVeh.z : 0;

    // Standing tactical operator beside the smoking armored wreck
    const op = buildOperatorModel('alpha', this.contactShadowTex, this.maxAniso);
    op.root.position.set(hx + 2.35, 0, hz + 2.2);
    op.root.rotation.y = -0.35;
    op.upperBody.rotation.x = -0.04;
    this.titleOperator = op;
    this.titleHeroGroup.add(op.root);

    // Soft feathered diagonal sunbeam ribbons cutting through sunlit dust
    const beamTex = createSunbeamTexture();
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: map.theme.sunColor,
      transparent: true,
      opacity: 0.13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamGeo = new THREE.PlaneGeometry(7.2, 26);
    const beamOffsets: Array<[number, number, number]> = [
      [hx - 2.8, 10.5, hz - 3.2],
      [hx + 1.4, 11.2, hz - 2.0],
      [hx + 5.6, 10.0, hz - 0.5],
    ];
    for (const [bx, by, bz] of beamOffsets) {
      const plane = new THREE.Mesh(beamGeo, beamMat);
      plane.position.set(bx, by, bz);
      plane.rotation.z = 0.44;
      plane.rotation.y = 0.28;
      this.titleHeroGroup.add(plane);
    }

    // Drifting sunlit dust motes field
    const dustCount = 140;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = hx + (Math.random() - 0.5) * 26;
      dustPos[i * 3 + 1] = 0.4 + Math.random() * 8.5;
      dustPos[i * 3 + 2] = hz + (Math.random() - 0.5) * 26;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xf4e4c4,
      size: 0.08,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.titleHeroGroup.add(this.dustPoints);

    // Rising faint glowing embers near the burned-out hood
    const emberCount = 28;
    const emberPos = new Float32Array(emberCount * 3);
    const smokeBase = this.smokeOrigins[0] ?? new THREE.Vector3(hx, 1.4, hz);
    for (let i = 0; i < emberCount; i++) {
      emberPos[i * 3] = smokeBase.x + (Math.random() - 0.5) * 1.4;
      emberPos[i * 3 + 1] = smokeBase.y + Math.random() * 4.2;
      emberPos[i * 3 + 2] = smokeBase.z + (Math.random() - 0.5) * 1.4;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: 0xff7b2f,
      size: 0.075,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.emberPoints = new THREE.Points(emberGeo, emberMat);
    this.titleHeroGroup.add(this.emberPoints);

    this.titleHeroGroup.visible = this.mode === 'title';
  }

  public enterMatch(opts: {
    map: MapDefinition;
    mode?: GameMode;
    team: Team;
    roundTarget: number;
    roomCode: string | null;
    roster: RosterEntry[];
    playerName: string;
    skin: SkinId;
  }) {
    this.audio.unlock();
    this.gameMode = opts.mode || 'competitive';
    this.playerName = opts.playerName || 'Operator';
    this.playerTeam = opts.team;
    this.playerSkin = opts.skin;
    this.roomCode = opts.roomCode;
    this.roundTarget = opts.roundTarget;
    this.roundNumber = 1;
    this.roundPhase = this.gameMode === 'competitive' ? 'freeze' : 'live';
    this.killFeed = [];
    this.pendingInputs.length = 0;
    this.seqCounter = 0;
    this.inputTickCounter = 0;
    this.alphaScore = 0;
    this.betaScore = 0;
    this.kills = 0;
    this.deaths = 0;
    this.headshots = 0;
    this.hp = 100;
    this.hpGhost = 100;
    this.armor = this.gameMode === 'competitive' ? 0 : 100;
    this.hasHelmet = this.gameMode !== 'competitive';
    this.hasDefuseKit = false;
    this.cash = 800;
    this.inBuyZone = this.gameMode === 'competitive';
    this.ownedWeapons =
      this.gameMode === 'competitive'
        ? ['pistol', 'knife']
        : ['rifle', 'smg', 'sniper', 'pistol', 'knife'];
    this.currentWeapon = this.gameMode === 'competitive' ? 'pistol' : 'rifle';
    this.lastWeapon = 'knife';
    this.utilities = freshUtilities();
    this.flashAlpha = 0;
    this.alive = true;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.ammoByWeapon = {
      rifle: { ammo: WEAPONS.rifle.magSize, reserve: WEAPONS.rifle.reserveAmmo },
      smg: { ammo: WEAPONS.smg.magSize, reserve: WEAPONS.smg.reserveAmmo },
      sniper: { ammo: WEAPONS.sniper.magSize, reserve: WEAPONS.sniper.reserveAmmo },
      pistol: { ammo: WEAPONS.pistol.magSize, reserve: WEAPONS.pistol.reserveAmmo },
      knife: { ammo: 0, reserve: 0 },
      c4: { ammo: 0, reserve: 0 },
    };

    // Reset dynamic world state
    this.shatteredGlass.clear();
    for (const m of this.glassPaneMeshes.values()) m.visible = true;
    this.aabbs = this.allAabbs;
    this.clearMatchFx();

    if (opts.map.id !== this.currentMap.id) {
      this.loadMap(opts.map);
    }
    this.syncRoster(opts.roster);
    this.clearRemotePeers();

    const sp = (opts.team === 'alpha' ? opts.map.alphaSpawns : opts.map.betaSpawns)[0];
    this.kin.x = sp.x;
    this.kin.y = sp.y;
    this.kin.z = sp.z;
    this.kin.vx = 0;
    this.kin.vy = 0;
    this.kin.vz = 0;
    this.kin.grounded = true;
    this.kin.crouching = false;
    this.kin.sprinting = false;
    this.prevKinX = sp.x;
    this.prevKinY = sp.y;
    this.prevKinZ = sp.z;
    this.yaw = sp.yaw;
    this.pitch = 0;

    this.rebuildWeaponViewmodel();
    this.setMode('playing');
    this.flashBanner(this.gameMode === 'competitive' ? 'ROUND 1 — BUY PHASE' : 'MATCH LIVE', 1.8);
    this.requestRawPointerLock();
    this.emitHud();
  }

  private clearMatchFx() {
    for (const s of this.activeSmokeClouds) this.scene.remove(s.group);
    this.activeSmokeClouds = [];
    for (const m of this.activeMolotovs) this.scene.remove(m.mesh);
    this.activeMolotovs = [];
    for (const p of this.thrownProjectiles) this.scene.remove(p.mesh);
    this.thrownProjectiles = [];
    for (const dw of this.droppedWeaponMeshes.values()) this.scene.remove(dw);
    this.droppedWeaponMeshes.clear();
    if (this.plantedBombMesh) {
      this.scene.remove(this.plantedBombMesh);
      this.plantedBombMesh = null;
    }
  }

  public syncRoster(roster: RosterEntry[]) {
    this.rosterBySlot.clear();
    for (const r of roster) {
      this.rosterBySlot.set(r.slot, r);
      if (r.id === this.net.clientId) {
        this.playerTeam = r.team;
      }
      const existing = this.remotePeers.get(r.id);
      if (existing) {
        existing.name = r.name;
        existing.slot = r.slot;
        this.remotePeersBySlot.set(r.slot, existing);
      }
    }
  }

  private clearRemotePeers() {
    for (const p of this.remotePeers.values()) {
      this.scene.remove(p.rig.root);
      p.rig.dispose();
    }
    this.remotePeers.clear();
    this.remotePeersBySlot.clear();
  }

  public removeRemotePeer(peerId: string) {
    const p = this.remotePeers.get(peerId);
    if (!p) return;
    this.scene.remove(p.rig.root);
    p.rig.dispose();
    this.remotePeers.delete(peerId);
    this.remotePeersBySlot.delete(p.slot);
  }

  public setPeerSpeaking(peerId: string, speaking: boolean) {
    const p = this.remotePeers.get(peerId);
    if (p) p.speaking = speaking;
  }

  /** Apply authoritative 60Hz binary snapshot + Client-Side Prediction Reconciliation. */
  public applyServerSnapshot(snap: DecodedServerSnapshot) {
    this.alphaScore = snap.alphaScore;
    this.betaScore = snap.betaScore;
    this.timeRemaining = snap.timeRemaining;
    this.lastSnapReceivedAt = performance.now();

    const myId = this.net.clientId;
    const seenSlots = new Set<number>();

    for (const sp of snap.players) {
      seenSlots.add(sp.slot);
      const roster = this.rosterBySlot.get(sp.slot);
      if (!roster) continue;

      if (roster.id === myId) {
        this.reconcileLocalPlayer(sp);
      } else {
        this.pushRemoteSample(roster, sp, snap.serverTime);
      }
    }

    // Prune disconnected remote visuals cleanly
    for (const [id, peer] of this.remotePeers.entries()) {
      if (!seenSlots.has(peer.slot)) {
        this.removeRemotePeer(id);
      }
    }
  }

  private reconcileLocalPlayer(sp: DecodedSnapshotPlayer) {
    this.hp = sp.hp;
    this.armor = sp.armor;
    this.alive = sp.alive;
    this.spawnProtected = sp.spawnProtected;
    this.respawnIn = sp.respawnIn;
    this.kills = sp.kills;
    this.deaths = sp.deaths;
    this.headshots = sp.headshots;

    if (sp.weapon === this.currentWeapon) {
      this.ammoByWeapon[this.currentWeapon].ammo = sp.ammo;
      this.ammoByWeapon[this.currentWeapon].reserve = sp.reserve;
      if (!sp.reloading && this.reloading) {
        this.reloading = false;
        this.reloadTimer = 0;
      }
    }

    // If dead, snap directly to authoritative state & clear prediction queue
    if (!sp.alive) {
      this.kin.x = sp.x;
      this.kin.y = sp.y;
      this.kin.z = sp.z;
      this.kin.vx = 0;
      this.kin.vy = 0;
      this.kin.vz = 0;
      this.pendingInputs.length = 0;
      return;
    }

    // Discard inputs already processed by authoritative server
    while (this.pendingInputs.length > 0 && this.pendingInputs[0].seq <= sp.lastProcessedSeq) {
      this.pendingInputs.shift();
    }

    // Re-simulate unacknowledged buffered inputs from server's authoritative transform
    const sim: KinematicState = {
      x: sp.x,
      y: sp.y,
      z: sp.z,
      vx: sp.vx,
      vy: sp.vy,
      vz: sp.vz,
      grounded: sp.grounded,
      crouching: sp.crouching,
      sprinting: sp.sprinting,
    };
    const halfX = this.currentMap.width * 0.5 - 1.5;
    const halfZ = this.currentMap.depth * 0.5 - 1.5;
    for (let i = 0; i < this.pendingInputs.length; i++) {
      const inp = this.pendingInputs[i];
      stepPlayerMovement(
        sim,
        {
          moveX: inp.moveX,
          moveZ: inp.moveZ,
          yaw: inp.yaw,
          crouch: inp.crouch,
          sprint: inp.sprint,
          jump: inp.jump,
        },
        inp.dt,
        this.aabbs,
        halfX,
        halfZ,
      );
    }

    const errX = sim.x - this.kin.x;
    const errY = sim.y - this.kin.y;
    const errZ = sim.z - this.kin.z;
    const errDistSq = errX * errX + errY * errY + errZ * errZ;

    if (errDistSq > 1.44) {
      // Hard snap on large desync (spawn teleport / server correction)
      this.kin.x = sim.x;
      this.kin.y = sim.y;
      this.kin.z = sim.z;
      this.kin.vx = sim.vx;
      this.kin.vy = sim.vy;
      this.kin.vz = sim.vz;
      this.kin.grounded = sim.grounded;
      this.kin.crouching = sim.crouching;
      this.kin.sprinting = sim.sprinting;
      this.prevKinX = sim.x;
      this.prevKinY = sim.y;
      this.prevKinZ = sim.z;
    } else if (errDistSq > 0.0008) {
      // Smooth micro-reconciliation (zero rubber-banding)
      const k = 0.28;
      this.kin.x += errX * k;
      this.kin.y += errY * k;
      this.kin.z += errZ * k;
      this.kin.vx = sim.vx;
      this.kin.vy = sim.vy;
      this.kin.vz = sim.vz;
      this.kin.grounded = sim.grounded;
    }
  }

  private pushRemoteSample(roster: RosterEntry, sp: DecodedSnapshotPlayer, serverTime: number) {
    let peer = this.remotePeers.get(roster.id);
    if (!peer || peer.team !== roster.team) {
      if (peer) this.removeRemotePeer(roster.id);
      const rig = buildOperatorModel(roster.team, this.contactShadowTex, this.maxAniso);
      this.scene.add(rig.root);
      peer = {
        id: roster.id,
        slot: sp.slot,
        name: roster.name,
        team: roster.team,
        skin: sp.skin,
        rig,
        samples: [],
        walkPhase: 0,
        muzzleTimer: 0,
        stepTimer: 0,
        koTimer: 0,
        lastAlive: sp.alive,
        kills: sp.kills,
        deaths: sp.deaths,
        headshots: sp.headshots,
        ping: sp.ping,
        speaking: false,
        x: sp.x,
        y: sp.y,
        z: sp.z,
      };
      this.remotePeers.set(roster.id, peer);
      this.remotePeersBySlot.set(sp.slot, peer);
    }

    peer.kills = sp.kills;
    peer.deaths = sp.deaths;
    peer.headshots = sp.headshots;
    peer.ping = sp.ping;
    peer.samples.push({
      serverTime,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      vx: sp.vx,
      vy: sp.vy,
      vz: sp.vz,
      yaw: sp.yaw,
      pitch: sp.pitch,
      crouching: sp.crouching,
      sprinting: sp.sprinting,
      alive: sp.alive,
      hitFlash: sp.hitFlash,
    });
    if (peer.samples.length > 36) peer.samples.shift();
  }

  public applyShotFx(
    shooterId: string,
    weapon: WeaponId,
    origin: [number, number, number],
    hitPoint: [number, number, number],
    normal: [number, number, number],
    material: string,
  ) {
    this.spawnTracer(origin[0], origin[1], origin[2], hitPoint[0], hitPoint[1], hitPoint[2], WEAPONS[weapon].tracerColor);
    this.spawnImpactFx(hitPoint[0], hitPoint[1], hitPoint[2], normal[0], normal[1], normal[2], material);

    const peer = this.remotePeers.get(shooterId);
    if (peer) peer.muzzleTimer = 0.055;

    // Spatialized 3D gunfire audio with stereo pan + inverse distance attenuation
    const dx = origin[0] - this.kin.x;
    const dy = origin[1] - (this.kin.y + PLAYER_EYE_HEIGHT);
    const dz = origin[2] - this.kin.z;
    const dist = Math.hypot(dx, dy, dz);
    const atten = Math.max(0.08, Math.min(1, 1 - dist / 145));
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const pan = dist > 0.5 ? (dx * rightX + dz * rightZ) / dist : 0;
    this.audio.playShot(weapon, atten, pan);
    if (material === 'steel' || material === 'container' || material === 'catwalk') {
      this.audio.playRicochet(atten * 0.4, pan);
    }
  }

  public applyShotImpact(
    hitPoint: [number, number, number],
    normal: [number, number, number],
    material: string,
  ) {
    this.spawnImpactFx(hitPoint[0], hitPoint[1], hitPoint[2], normal[0], normal[1], normal[2], material);
  }

  public applyHitConfirm(headshot: boolean, kill: boolean, hitPoint: [number, number, number]) {
    this.hitMarker = kill ? 'kill' : headshot ? 'headshot' : 'hit';
    this.hitMarkerTimer = kill ? 0.28 : 0.14;
    this.audio.playHitMarker(headshot, kill);
    this.spawnParticles(hitPoint[0], hitPoint[1], hitPoint[2], 0, 1, 0, kill ? 12 : 6, 0xd9483b, 4.2);
  }

  public applyPlayerHurt(damage: number) {
    this.damageFlash = Math.min(1, this.damageFlash + Math.min(0.85, damage / 65));
    this.audio.playHurt();
  }

  public applyMatchKill(entry: KillFeedEntry, scores: { alpha: number; beta: number }) {
    this.alphaScore = scores.alpha;
    this.betaScore = scores.beta;
    this.killFeed = [entry, ...this.killFeed].slice(0, 4);
    this.emitHud();
  }

  public applyEconomyUpdate(msg: EconomyUpdateMessage) {
    this.cash = msg.cash;
    this.armor = msg.armor;
    this.hasHelmet = msg.hasHelmet;
    this.hasDefuseKit = msg.hasDefuseKit;
    this.ownedWeapons = msg.ownedWeapons;
    this.utilities = msg.utilities;
    if (msg.inBuyZone !== undefined) this.inBuyZone = msg.inBuyZone;
    if (msg.cashByPlayer) {
      for (const [id, c] of Object.entries(msg.cashByPlayer)) {
        this.cashByPlayer.set(id, c);
      }
    }
    if (msg.equippedWeapon && msg.equippedWeapon !== this.currentWeapon) {
      this.lastWeapon = this.currentWeapon;
      this.currentWeapon = msg.equippedWeapon;
      this.rebuildWeaponViewmodel();
    }
    this.emitHud();
  }

  public applyRoundUpdate(msg: RoundUpdateMessage) {
    this.roundNumber = msg.roundNumber;
    this.roundPhase = msg.roundPhase;
    this.timeRemaining = msg.phaseTimeRemaining;
    this.alphaScore = msg.scores.alpha;
    this.betaScore = msg.scores.beta;
    if (msg.roundPhase === 'freeze') {
      this.shatteredGlass.clear();
      for (const m of this.glassPaneMeshes.values()) m.visible = true;
      this.aabbs = this.allAabbs;
      this.clearMatchFx();
    }
    if (msg.banner) this.flashBanner(msg.banner, 2.4);
    this.emitHud();
  }

  public applyBombUpdate(msg: BombUpdateMessage) {
    this.bombState = {
      ...this.bombState,
      status: msg.status,
      site: msg.site,
      x: msg.x,
      z: msg.z,
      fuseRemaining: msg.fuseRemaining,
      carrierId: msg.carrierId,
      plantProgress: msg.plantProgress,
      defuseProgress: msg.defuseProgress,
    };
    if (msg.status === 'planted' || msg.status === 'dropped') {
      if (!this.plantedBombMesh) {
        this.plantedBombMesh = buildWorldDroppedWeapon('c4');
        this.scene.add(this.plantedBombMesh);
      }
      this.plantedBombMesh.position.set(msg.x, msg.y, msg.z);
    } else if (this.plantedBombMesh) {
      this.scene.remove(this.plantedBombMesh);
      this.plantedBombMesh = null;
    }
  }

  public applyBombBeep(urgent: boolean) {
    const dist = this.bombState ? Math.hypot(this.bombState.x - this.kin.x, this.bombState.z - this.kin.z) : 0;
    this.audio.playBombBeep(Math.max(0.18, 1 - dist / 65), urgent);
  }

  public applyGlassShatter(id: string, x: number, y: number, z: number) {
    this.shatteredGlass.add(id);
    this.aabbs = this.allAabbs.filter((b) => !this.shatteredGlass.has(b.id));
    const mesh = this.glassPaneMeshes.get(id);
    if (mesh) mesh.visible = false;
    this.spawnParticles(x, y, z, 0, 1, 0, 18, 0xc8e4f5, 5.8);
    const dist = Math.hypot(x - this.kin.x, z - this.kin.z);
    this.audio.playGlassShatter(Math.max(0.15, 1 - dist / 65), 0);
  }

  public applyUtilSpawn(id: string, kind: UtilityId, origin: [number, number, number], vel: [number, number, number]) {
    const col = kind === 'smoke' ? 0x6f767d : kind === 'flash' ? 0xd9e0e6 : kind === 'he' ? 0x4b593c : 0xd96826;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.5, metalness: 0.4 }),
    );
    mesh.position.set(origin[0], origin[1], origin[2]);
    this.scene.add(mesh);
    this.thrownProjectiles.push({ id, mesh, vx: vel[0], vy: vel[1], vz: vel[2], fuse: 2.2 });
  }

  public applyUtilDetonate(
    id: string,
    kind: UtilityId,
    x: number,
    y: number,
    z: number,
    radius: number,
    durationSec: number,
    extinguished?: boolean,
  ) {
    const pi = this.thrownProjectiles.findIndex((p) => p.id === id);
    if (pi >= 0) {
      this.scene.remove(this.thrownProjectiles[pi].mesh);
      this.thrownProjectiles.splice(pi, 1);
    }
    const dist = Math.hypot(x - this.kin.x, z - this.kin.z);
    this.audio.playGrenadeDetonate(kind, Math.max(0.12, 1 - dist / 85));

    if (kind === 'smoke') {
      if (extinguished) {
        this.activeMolotovs = this.activeMolotovs.filter((m) => {
          if (Math.hypot(m.mesh.position.x - x, m.mesh.position.z - z) < radius + 1.5) {
            this.scene.remove(m.mesh);
            return false;
          }
          return true;
        });
      }
      const g = new THREE.Group();
      const smMat = new THREE.MeshStandardMaterial({
        color: 0xbec5cc,
        roughness: 1.0,
        metalness: 0.0,
        transparent: true,
        opacity: 0.88,
      });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const r = i === 0 ? 0 : radius * 0.44;
        const b = new THREE.Mesh(new THREE.SphereGeometry(i === 0 ? radius * 0.68 : radius * 0.52, 10, 8), smMat);
        b.position.set(x + Math.cos(ang) * r, y + 1.3 + (i % 2) * 0.45, z + Math.sin(ang) * r);
        g.add(b);
      }
      this.scene.add(g);
      this.activeSmokeClouds.push({ id, group: g, remaining: durationSec });
    } else if (kind === 'molotov') {
      const m = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 18),
        new THREE.MeshBasicMaterial({
          color: 0xff5a1f,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y + 0.04, z);
      this.scene.add(m);
      this.activeMolotovs.push({ id, mesh: m, remaining: durationSec });
      this.spawnParticles(x, y + 0.2, z, 0, 1, 0, 16, 0xff8c2a, 4.4);
    } else if (kind === 'he') {
      this.spawnParticles(x, y + 0.3, z, 0, 1, 0, 26, 0xffae42, 9.2);
      this.spawnParticles(x, y + 0.3, z, 0, 1, 0, 14, 0x3b3a38, 6.2);
    } else if (kind === 'flash') {
      this.spawnParticles(x, y, z, 0, 1, 0, 10, 0xffffff, 7.0);
    }
  }

  public applyFlash(intensity: number, durationSec: number) {
    this.flashAlpha = Math.max(this.flashAlpha, Math.min(1, intensity));
    this.flashDecaySpeed = 1 / Math.max(0.4, durationSec);
  }

  public applyWeaponDrop(id: string, weapon: WeaponId, x: number, y: number, z: number) {
    const mesh = buildWorldDroppedWeapon(weapon);
    mesh.position.set(x, y, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(mesh);
    this.droppedWeaponMeshes.set(id, mesh);
  }

  public applyWeaponPickup(id: string) {
    const mesh = this.droppedWeaponMeshes.get(id);
    if (mesh) {
      this.scene.remove(mesh);
      this.droppedWeaponMeshes.delete(id);
    }
  }

  public flashBanner(text: string, duration = 1.8) {
    this.roundBanner = text;
    this.roundBannerTimer = duration;
  }

  public selectWeapon(id: WeaponId) {
    if (!WEAPONS[id] || id === this.currentWeapon) return;
    if (!this.ownedWeapons.includes(id)) return;
    this.lastWeapon = this.currentWeapon;
    this.currentWeapon = id;
    this.reloading = false;
    this.reloadTimer = 0;
    this.inspectTimer = 0;
    this.scoped = false;
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();
    this.rebuildWeaponViewmodel();
    if (id === 'knife') this.audio.playKnifeDraw();
    this.net.sendSelectWeapon(id);
  }

  public triggerReload() {
    if (!this.alive || this.reloading) return;
    if (this.currentWeapon === 'knife' || this.currentWeapon === 'c4') return;
    const spec = WEAPONS[this.currentWeapon];
    const st = this.ammoByWeapon[this.currentWeapon];
    if (st.ammo >= spec.magSize || st.reserve <= 0) return;
    this.reloading = true;
    this.reloadTimer = spec.reloadTime;
    this.inspectTimer = 0;
    this.scoped = false;
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();
    this.audio.playReload();
    this.net.sendReload();
  }

  public triggerJump() {
    this.pendingJump = true;
  }

  public setTouchMove(x: number, y: number) {
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveY = Math.max(-1, Math.min(1, y));
  }

  public setTouchFire(firing: boolean) {
    this.touchFire = firing;
  }

  public requestRawPointerLock() {
    const el = this.renderer.domElement;
    if (!el.requestPointerLock) return;
    if (!this.settings.rawInput) {
      try {
        el.requestPointerLock();
      } catch {
        // ignore
      }
      return;
    }
    try {
      const maybePromise = (el.requestPointerLock as (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void)({
        unadjustedMovement: true,
      });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          try {
            el.requestPointerLock();
          } catch {
            // fallback drag aim remains active
          }
        });
      }
    } catch {
      try {
        el.requestPointerLock();
      } catch {
        // ignore
      }
    }
  }

  private rebuildWeaponViewmodel() {
    if (this.weaponRig) {
      this.weaponScene.remove(this.weaponRig.group);
      this.weaponRig.dispose();
    }
    this.weaponRig = buildWeaponViewmodel(this.currentWeapon, this.playerSkin, this.maxAniso);
    this.weaponRig.group.position.set(0.22, -0.19, -0.36);
    this.weaponScene.add(this.weaponRig.group);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.mode === 'playing') {
        e.preventDefault();
        this.setMode('paused');
      } else if (this.mode === 'paused') {
        e.preventDefault();
        this.setMode('playing');
      }
      return;
    }

    if (this.mode !== 'playing') return;

    const kb = this.settings.keybinds;
    this.keys.add(e.code);
    if (e.code === kb.jump || e.code === 'Space') {
      e.preventDefault();
      this.pendingJump = true;
    } else if (e.code === kb.reload) {
      this.triggerReload();
    } else if (e.code === kb.crouch && this.settings.crouchMode === 'toggle' && !e.repeat) {
      this.crouchToggled = !this.crouchToggled;
    } else if (e.code === kb.sprint && this.settings.sprintMode === 'toggle' && !e.repeat) {
      this.sprintToggled = !this.sprintToggled;
    } else if (e.code === 'Digit1') {
      const primary = this.ownedWeapons.find((w) => WEAPONS[w].slot === 1);
      if (primary) this.selectWeapon(primary);
    } else if (e.code === 'Digit2') {
      if (this.ownedWeapons.includes('pistol')) this.selectWeapon('pistol');
    } else if (e.code === 'Digit3') {
      this.selectWeapon('knife');
    } else if (e.code === 'Digit5') {
      if (this.ownedWeapons.includes('c4')) this.selectWeapon('c4');
    } else if (e.code === 'Digit4' && !e.repeat) {
      const nextUtil = (['smoke', 'flash', 'he', 'molotov'] as UtilityId[]).find((u) => this.utilities[u] > 0);
      if (nextUtil) this.net.throwUtility(nextUtil, this.yaw, this.pitch);
    } else if (e.code === kb.quickSwitch && !e.repeat) {
      if (this.ownedWeapons.includes(this.lastWeapon)) this.selectWeapon(this.lastWeapon);
    } else if (e.code === kb.inspect && !e.repeat) {
      this.inspectTimer = 2.4;
    } else if (e.code === 'KeyG' && !e.repeat) {
      this.net.dropWeapon();
    } else if (e.code === kb.buyMenu && !e.repeat) {
      this.cb.onToggleBuyMenu?.();
    } else if (e.code === kb.interact && !e.repeat) {
      if (this.playerTeam === 'alpha' && this.bombState.carrierId === this.net.clientId && this.bombState.status === 'carried') {
        this.plantingHeld = true;
        this.net.bombPlant(true);
      } else if (this.playerTeam === 'beta' && this.bombState.status === 'planted') {
        this.defusingHeld = true;
        this.net.bombDefuse(true);
      }
    } else if (e.code === kb.scoreboard || e.code === 'Tab') {
      e.preventDefault();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === this.settings.keybinds.interact) {
      if (this.plantingHeld) {
        this.plantingHeld = false;
        this.net.bombPlant(false);
      }
      if (this.defusingHeld) {
        this.defusingHeld = false;
        this.net.bombDefuse(false);
      }
    }
  };

  /**
   * ZERO-LATENCY RAW MOUSE INPUT:
   * Immediately updates camera yaw/pitch on the exact frame movementX/Y arrives.
   * Zero smoothing, zero acceleration, zero spring-arm lag, zero tick decoupling.
   */
  private applyRawLookDelta(dx: number, dy: number) {
    const sens =
      0.0021 *
      this.settings.mouseSensitivity *
      (this.scoped ? this.settings.adsSensitivity : 1.0);
    const ySign = this.settings.invertY ? -1 : 1;
    this.yaw -= dx * sens;
    this.pitch = clampPitch(this.pitch - dy * sens * ySign);

    // Apply directly to active render camera immediately (YXZ, zero gimbal lock)
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    // Subtle visual-only viewmodel sway (NEVER touches camera or raycast!)
    this.swayX = Math.max(-0.024, Math.min(0.024, this.swayX - dx * 0.00018));
    this.swayY = Math.max(-0.018, Math.min(0.018, this.swayY + dy * 0.00016));
  }

  private handleMouseMove = (e: MouseEvent) => {
    if (this.mode !== 'playing') return;
    if (this.pointerLocked) {
      this.applyRawLookDelta(e.movementX, e.movementY);
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.applyRawLookDelta(dx, dy);
    }
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.mode !== 'playing') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-ui="true"]')) return;

    this.audio.unlock();
    if (!this.pointerLocked && !this.isSoftwareGl) {
      this.requestRawPointerLock();
    }
    const fireBtn = this.settings.keybinds.fire === 'Mouse2' ? 2 : 0;
    if (e.button === fireBtn) {
      this.mouseDown = true;
      this.draggingLook = !this.pointerLocked;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      if (this.alive && !WEAPONS[this.currentWeapon].automatic) {
        this.fireLocalShot();
      }
    } else if (e.button === 2) {
      if (WEAPONS[this.currentWeapon].scopeFov) {
        this.scoped = !this.scoped;
        this.camera.fov = this.scoped
          ? WEAPONS[this.currentWeapon].scopeFov!
          : this.settings.fov;
        this.camera.updateProjectionMatrix();
      }
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseDown = false;
      this.draggingLook = false;
    }
  };

  private handleContextMenu = (e: MouseEvent) => {
    if (this.mode === 'playing') e.preventDefault();
  };

  private handlePointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private handleBlur = () => {
    this.keys.clear();
    this.mouseDown = false;
    this.draggingLook = false;
  };

  private bindEvents() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('visibilitychange', this.handleBlur);
  }

  /**
   * 100% ZERO-RECOIL PRECISION SHOT:
   * Fires strictly through exact screen center crosshair (yaw/pitch forward vector)
   * with zero bloom, zero kick, and zero camera punch.
   */
  private fireLocalShot() {
    if (!this.alive || this.reloading || this.fireCooldown > 0) return;
    if (this.gameMode === 'competitive' && this.roundPhase === 'freeze') return;
    if (this.currentWeapon === 'c4') return;
    const spec = WEAPONS[this.currentWeapon];
    const isKnife = this.currentWeapon === 'knife';
    const st = this.ammoByWeapon[this.currentWeapon];
    if (!isKnife && st.ammo <= 0) {
      this.triggerReload();
      return;
    }

    if (!isKnife) st.ammo--;
    this.fireCooldown = 1 / spec.fireRateRps;
    this.spawnProtected = false;
    this.inspectTimer = 0;

    // Visual-only weapon feedback (NEVER offsets camera or raycast!)
    this.viewmodelKickZ = spec.viewmodelKickZ;
    this.boltOffset = spec.boltTravel;
    if (!isKnife) {
      this.muzzleFlashTimer = 0.045;
      this.muzzleLight.intensity = 5.5;
      this.muzzleLight.color.setHex(spec.muzzleColor);
      this.spawnBrassCasing();
    }
    this.audio.playShot(this.currentWeapon, 1.0, 0);

    // Exact center-crosshair raycast (STRICT zero recoil, zero spread!)
    const eyeY = this.kin.y + (this.kin.crouching ? PLAYER_CROUCH_EYE : PLAYER_EYE_HEIGHT);
    _vOrigin.x = this.kin.x;
    _vOrigin.y = eyeY;
    _vOrigin.z = this.kin.z;
    forwardFromYawPitch(this.yaw, this.pitch, _vDir);

    const worldHit = raycastWorld(_vOrigin, _vDir, this.aabbs, spec.range);
    const hitX = worldHit ? worldHit.point.x : _vOrigin.x + _vDir.x * spec.range;
    const hitY = worldHit ? worldHit.point.y : _vOrigin.y + _vDir.y * spec.range;
    const hitZ = worldHit ? worldHit.point.z : _vOrigin.z + _vDir.z * spec.range;

    // Start visual tracer slightly right/below camera to mimic barrel muzzle without changing raycast
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    this.spawnTracer(
      _vOrigin.x + _vDir.x * 0.8 + rx * 0.14,
      _vOrigin.y + _vDir.y * 0.8 - 0.12,
      _vOrigin.z + _vDir.z * 0.8 + rz * 0.14,
      hitX,
      hitY,
      hitZ,
      spec.tracerColor,
    );

    if (worldHit) {
      this.spawnImpactFx(
        worldHit.point.x,
        worldHit.point.y,
        worldHit.point.z,
        worldHit.normal.x,
        worldHit.normal.y,
        worldHit.normal.z,
        worldHit.material,
      );
      if (worldHit.material === 'steel' || worldHit.material === 'container' || worldHit.material === 'catwalk') {
        this.audio.playRicochet(0.32, 0);
      }
    }

    // Transmit authoritative lag-compensated shot command to server
    const renderTime = this.net.estimatedServerTime - INTERP_DELAY_MS;
    this.net.sendShot(this.seqCounter, renderTime, this.yaw, this.pitch, this.currentWeapon);

    if (st.ammo === 0 && st.reserve > 0) {
      this.triggerReload();
    }
  }

  private spawnTracer(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    colorHex: number,
  ) {
    const slot = this.tracers.find((t) => t.life <= 0);
    if (!slot) return;
    _vA.set(x0, y0, z0);
    _vB.set(x1, y1, z1);
    _vC.subVectors(_vB, _vA);
    const len = _vC.length();
    if (len < 0.25) return;
    slot.mesh.position.copy(_vA).addScaledVector(_vC, 0.5);
    slot.mesh.scale.set(1, 1, Math.min(len, 180));
    _quat.setFromUnitVectors(_up, _vC.normalize());
    slot.mesh.quaternion.copy(_quat);
    (slot.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    slot.mesh.visible = true;
    slot.life = 0.055;
  }

  private spawnImpactFx(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    material: string,
  ) {
    if (material === 'flesh') return;
    const decal = this.decalMeshes[this.decalCursor % MAX_DECALS];
    this.decalCursor++;
    decal.position.set(x + nx * 0.018, y + ny * 0.018, z + nz * 0.018);
    _vA.set(nx, ny, nz).normalize();
    _quat.setFromUnitVectors(_up, _vA);
    decal.quaternion.copy(_quat);
    decal.visible = true;

    const isMetal = material === 'steel' || material === 'container' || material === 'catwalk' || material === 'stair';
    const isWood = material === 'wood';
    const col = isMetal ? 0xffd27a : isWood ? 0xa3784c : 0xcfc7b8;
    this.spawnParticles(x, y, z, nx, ny, nz, isMetal ? 8 : 5, col, isMetal ? 6.5 : 3.6);
  }

  private spawnParticles(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    count: number,
    hex: number,
    speed: number,
  ) {
    _color.setHex(hex);
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x + nx * 0.04;
      p.y = y + ny * 0.04;
      p.z = z + nz * 0.04;
      p.vx = (nx + (Math.random() - 0.5) * 1.4) * (speed * (0.4 + Math.random() * 0.7));
      p.vy = (ny + Math.random() * 0.9) * (speed * (0.4 + Math.random() * 0.7));
      p.vz = (nz + (Math.random() - 0.5) * 1.4) * (speed * (0.4 + Math.random() * 0.7));
      p.scale = 0.65 + Math.random() * 0.7;
      p.life = 0.22 + Math.random() * 0.26;
      p.maxLife = p.life;
      this.particleMesh.setColorAt(i, _color);
      spawned++;
    }
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  private spawnBrassCasing() {
    let slot: CasingSlot | null = null;
    for (let i = 0; i < MAX_CASINGS; i++) {
      if (!this.casings[i].active) {
        slot = this.casings[i];
        break;
      }
    }
    if (!slot) slot = this.casings[0];

    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    forwardFromYawPitch(this.yaw, this.pitch, _vDir);
    const eyeY = this.kin.y + (this.kin.crouching ? PLAYER_CROUCH_EYE : PLAYER_EYE_HEIGHT);

    slot.active = true;
    slot.x = this.kin.x + _vDir.x * 0.35 + rx * 0.22;
    slot.y = eyeY + _vDir.y * 0.35 - 0.14;
    slot.z = this.kin.z + _vDir.z * 0.35 + rz * 0.22;
    const ejectSpd = 2.6 + Math.random() * 1.2;
    slot.vx = this.kin.vx * 0.3 + rx * ejectSpd;
    slot.vy = 1.9 + Math.random() * 0.8;
    slot.vz = this.kin.vz * 0.3 + rz * ejectSpd;
    slot.rx = Math.random() * Math.PI;
    slot.ry = Math.random() * Math.PI;
    slot.vrx = 12 + Math.random() * 16;
    slot.vry = 8 + Math.random() * 14;
    slot.life = 1.15;
  }

  /** Fixed 60Hz client prediction & input transmission step. */
  private stepFixedPhysics(dt: number) {
    if (this.mode !== 'playing') return;

    this.prevKinX = this.kin.x;
    this.prevKinY = this.kin.y;
    this.prevKinZ = this.kin.z;

    const kb = this.settings.keybinds;
    let moveX = this.touchMoveX;
    let moveZ = this.touchMoveY;
    if (this.keys.has(kb.forward) || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has(kb.backward) || this.keys.has('ArrowDown')) moveZ -= 1;
    if (this.keys.has(kb.right) || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has(kb.left) || this.keys.has('ArrowLeft')) moveX -= 1;
    moveX = Math.max(-1, Math.min(1, moveX));
    moveZ = Math.max(-1, Math.min(1, moveZ));

    const crouch =
      this.settings.crouchMode === 'toggle'
        ? this.crouchToggled
        : this.keys.has(kb.crouch) || this.keys.has('KeyC');
    const sprint =
      this.settings.sprintMode === 'toggle'
        ? this.sprintToggled
        : this.keys.has(kb.sprint) || this.keys.has('ShiftRight');
    const jump = this.pendingJump;
    this.pendingJump = false;

    if (this.alive) {
      const frame: ClientInputFrame = {
        seq: ++this.seqCounter,
        inputTick: ++this.inputTickCounter,
        clientTime: performance.now(),
        moveX,
        moveZ,
        yaw: this.yaw,
        pitch: this.pitch,
        crouch,
        sprint,
        jump,
        fire: this.mouseDown || this.touchFire,
        weapon: this.currentWeapon,
        dt,
      };
      this.pendingInputs.push(frame);
      if (this.pendingInputs.length > 90) this.pendingInputs.shift();

      stepPlayerMovement(
        this.kin,
        { moveX, moveZ, yaw: this.yaw, crouch, sprint, jump },
        dt,
        this.aabbs,
        this.currentMap.width * 0.5 - 1.5,
        this.currentMap.depth * 0.5 - 1.5,
      );

      // Transmit compact 28-byte binary frame to authoritative server
      this.net.sendBinaryInput(frame);
    }
  }

  private tickFrame() {
    if (this.disposed) return;

    const nowMs = performance.now();
    // Respect optional FPS Cap on desktop GPUs (0 = Uncapped native refresh)
    if (!this.isSoftwareGl && this.settings.fpsCap > 0) {
      const minInterval = 1000 / this.settings.fpsCap;
      if (nowMs - this.lastRenderMs < minInterval - 0.5) {
        this.scheduleNextFrame();
        return;
      }
    }
    this.lastRenderMs = nowMs;
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    // FPS telemetry
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.45) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.mode === 'title') {
      this.titleFlyTime += rawDt;
      const heroVeh = this.currentMap.vehicles?.find((v) => v.hasSmoke) ?? this.currentMap.vehicles?.[0];
      const hx = heroVeh ? heroVeh.x : 0;
      const hz = heroVeh ? heroVeh.z : 0;
      // Restrained handheld 3/4 dolly framing operator beside smoking wrecked MRAP
      const camX = hx + 3.8 + Math.sin(this.titleFlyTime * 0.22) * 0.55;
      const camY = 1.68 + Math.sin(this.titleFlyTime * 0.35) * 0.07;
      const camZ = hz + 7.2 + Math.cos(this.titleFlyTime * 0.18) * 0.38;
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(hx + 0.45, 1.38, hz + 0.2);

      if (this.titleOperator) {
        this.titleOperator.upperBody.position.y = 0.99 + Math.sin(this.titleFlyTime * 1.4) * 0.012;
      }
      this.updateAmbientEffects(rawDt);
      this.updatePools(rawDt);
      this.renderFrame(false);
      this.scheduleAfterRender();
      return;
    }

    if (this.mode === 'playing') {
      // Fixed 60Hz deterministic simulation + variable 120+ FPS alpha interpolation
      this.accumulator += rawDt;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 4) {
        this.stepFixedPhysics(FIXED_DT);
        this.accumulator -= FIXED_DT;
        steps++;
      }
      const alpha = Math.max(0, Math.min(1, this.accumulator / FIXED_DT));

      // Timers & weapon feedback
      if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - rawDt);
      if (this.reloading) {
        this.reloadTimer -= rawDt;
        if (this.reloadTimer <= 0) {
          const spec = WEAPONS[this.currentWeapon];
          const st = this.ammoByWeapon[this.currentWeapon];
          const take = Math.min(spec.magSize - st.ammo, st.reserve);
          st.ammo += take;
          st.reserve -= take;
          this.reloading = false;
          this.reloadTimer = 0;
        }
      }
      if (
        this.alive &&
        (this.mouseDown || this.touchFire) &&
        WEAPONS[this.currentWeapon].automatic &&
        this.fireCooldown <= 0
      ) {
        this.fireLocalShot();
      }

      if (this.hitMarkerTimer > 0) {
        this.hitMarkerTimer -= rawDt;
        if (this.hitMarkerTimer <= 0) this.hitMarker = 'none';
      }
      if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - rawDt * 2.6);
      if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - rawDt * this.flashDecaySpeed);
      if (this.inspectTimer > 0) this.inspectTimer = Math.max(0, this.inspectTimer - rawDt);
      if (this.hpGhost > this.hp) {
        this.hpGhost = Math.max(this.hp, this.hpGhost - rawDt * 42);
      } else {
        this.hpGhost = this.hp;
      }
      if (this.roundBannerTimer > 0) {
        this.roundBannerTimer -= rawDt;
        if (this.roundBannerTimer <= 0) this.roundBanner = '';
      }

      // Interpolated world camera position (zero lag on yaw/pitch!)
      const interpX = this.prevKinX + (this.kin.x - this.prevKinX) * alpha;
      const interpY = this.prevKinY + (this.kin.y - this.prevKinY) * alpha;
      const interpZ = this.prevKinZ + (this.kin.z - this.prevKinZ) * alpha;
      const eyeH = this.kin.crouching ? PLAYER_CROUCH_EYE : PLAYER_EYE_HEIGHT;

      // Subtle grounded head-bob & material-accurate footstep SFX
      const hSpeed = Math.hypot(this.kin.vx, this.kin.vz);
      if (this.kin.grounded && hSpeed > 0.6) {
        this.headBobPhase += rawDt * hSpeed * 1.45;
        this.stepTimer -= rawDt;
        if (this.stepTimer <= 0) {
          const onMetal = this.aabbs.some(
            (b) =>
              (b.material === 'catwalk' || b.material === 'stair' || b.material === 'steel') &&
              this.kin.x >= b.minX && this.kin.x <= b.maxX &&
              this.kin.z >= b.minZ && this.kin.z <= b.maxZ &&
              Math.abs(this.kin.y - b.maxY) < 0.25,
          );
          this.audio.playFootstep(this.kin.crouching, 0.72, 0, onMetal ? 'metal' : 'concrete');
          this.stepTimer = this.kin.crouching ? 0.56 : this.kin.sprinting ? 0.28 : 0.37;
        }
      }
      this.updateAmbientEffects(rawDt);
      const bobY = this.kin.grounded && hSpeed > 0.6 ? Math.sin(this.headBobPhase) * 0.022 : 0;

      this.camera.position.set(interpX, interpY + eyeH + bobY, interpZ);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.pitch, this.yaw, 0);
      this.camera.updateMatrixWorld();

      // Keep directional sun shadow frustum centered near player for razor-sharp shadows
      if (!this.isSoftwareGl && this.sunLight.castShadow) {
        this.sunLight.position.set(
          interpX + this.currentMap.theme.sunPosition[0] * 0.65,
          this.currentMap.theme.sunPosition[1] * 0.85,
          interpZ + this.currentMap.theme.sunPosition[2] * 0.65,
        );
        this.sunLight.target.position.set(interpX, 0, interpZ);
      }

      // Viewmodel-only tactile feedback (zero camera/raycast effect)
      this.updateWeaponViewmodel(rawDt, hSpeed);

      // Smoothly interpolate all remote human players from timed snapshot buffer
      this.updateRemotePlayers(rawDt);
      this.updatePools(rawDt);
      this.renderFrame(!this.scoped && this.alive);
      this.drawMinimap(interpX, interpZ);

      this.hudThrottle += rawDt;
      if (this.hudThrottle >= 0.08) {
        this.hudThrottle = 0;
        this.emitHud();
      }
    } else {
      // Paused / Gameover: keep clean static frame
      this.renderFrame(!this.scoped && this.alive);
    }

    this.scheduleAfterRender();
  }

  private scheduleAfterRender() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (this.disposed) return;
          if (!sync || gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
            if (sync) gl.deleteSync(sync);
            this.syncTimer = window.setTimeout(() => this.scheduleNextFrame(), 24);
          } else {
            this.syncTimer = window.setTimeout(poll, 10);
          }
        };
        this.syncTimer = window.setTimeout(poll, 16);
        return;
      }
      this.syncTimer = window.setTimeout(() => this.scheduleNextFrame(), 40);
      return;
    }
    this.scheduleNextFrame();
  }

  private updateWeaponViewmodel(dt: number, hSpeed: number) {
    if (!this.weaponRig) return;
    const damp = 1 - Math.exp(-16 * dt);
    this.viewmodelKickZ *= 1 - damp;
    this.boltOffset *= 1 - Math.min(1, dt * 24);
    this.swayX *= 1 - Math.min(1, dt * 12);
    this.swayY *= 1 - Math.min(1, dt * 12);

    const bobX = this.kin.grounded && hSpeed > 0.6 ? Math.cos(this.headBobPhase * 0.5) * 0.008 : 0;
    const bobY = this.kin.grounded && hSpeed > 0.6 ? Math.abs(Math.sin(this.headBobPhase * 0.5)) * 0.009 : 0;

    // Reload magazine drop & subtle tilt
    let reloadDrop = 0;
    let reloadTilt = 0;
    if (this.reloading) {
      const spec = WEAPONS[this.currentWeapon];
      const prog = Math.max(0, Math.min(1, 1 - this.reloadTimer / spec.reloadTime));
      reloadDrop = Math.sin(prog * Math.PI) * 0.14;
      reloadTilt = Math.sin(prog * Math.PI) * 0.28;
      this.weaponRig.magNode.position.y = -Math.sin(prog * Math.PI) * 0.18;
    } else {
      this.weaponRig.magNode.position.y = 0;
    }

    // Crisp F-key weapon inspect rotation
    const inspRoll = this.inspectTimer > 0 ? Math.sin((this.inspectTimer / 2.4) * Math.PI) * 0.62 : 0;
    const inspYaw = this.inspectTimer > 0 ? Math.sin((this.inspectTimer / 2.4) * Math.PI * 2) * 0.35 : 0;

    this.weaponRig.group.position.set(
      0.21 + this.swayX + bobX,
      -0.185 + this.swayY - bobY - reloadDrop,
      -0.36 + this.viewmodelKickZ,
    );
    this.weaponRig.group.rotation.set(reloadTilt * 0.5, this.swayX * 1.4 + inspYaw, reloadTilt + inspRoll);
    this.weaponRig.boltNode.position.z = this.boltOffset;

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      this.weaponRig.muzzleFlash.visible = true;
      this.weaponRig.muzzleFlash.rotation.z = Math.random() * Math.PI;
      // Place world muzzle light in front of camera
      forwardFromYawPitch(this.yaw, this.pitch, _vDir);
      this.muzzleLight.position.set(
        this.camera.position.x + _vDir.x * 1.1,
        this.camera.position.y + _vDir.y * 1.1 - 0.12,
        this.camera.position.z + _vDir.z * 1.1,
      );
    } else {
      this.weaponRig.muzzleFlash.visible = false;
      this.muzzleLight.intensity = 0;
    }
  }

  /**
   * Timed Snapshot Buffer Interpolation + <=80ms Jitter Extrapolation
   * + State-Blended Skeletal Operator Animation.
   */
  private updateRemotePlayers(dt: number) {
    const renderTime = this.net.estimatedServerTime - INTERP_DELAY_MS;

    for (const peer of this.remotePeers.values()) {
      const s = peer.samples;
      if (s.length === 0) continue;

      let ix = s[s.length - 1].x;
      let iy = s[s.length - 1].y;
      let iz = s[s.length - 1].z;
      let ivx = s[s.length - 1].vx;
      let ivz = s[s.length - 1].vz;
      let iyaw = s[s.length - 1].yaw;
      let ipitch = s[s.length - 1].pitch;
      let crouching = s[s.length - 1].crouching;
      let sprinting = s[s.length - 1].sprinting;
      let alive = s[s.length - 1].alive;
      let hitFlash = s[s.length - 1].hitFlash;

      if (renderTime <= s[0].serverTime) {
        ix = s[0].x;
        iy = s[0].y;
        iz = s[0].z;
        iyaw = s[0].yaw;
        ipitch = s[0].pitch;
        alive = s[0].alive;
      } else if (renderTime >= s[s.length - 1].serverTime) {
        // Extrapolate briefly capped strictly at <= 80ms on minor packet jitter
        const overMs = Math.min(MAX_EXTRAP_MS, renderTime - s[s.length - 1].serverTime);
        const overSec = overMs / 1000;
        ix += ivx * overSec;
        iz += ivz * overSec;
      } else {
        for (let i = s.length - 2; i >= 0; i--) {
          const a = s[i];
          const b = s[i + 1];
          if (renderTime >= a.serverTime && renderTime <= b.serverTime) {
            const span = b.serverTime - a.serverTime;
            const t = span > 0.001 ? (renderTime - a.serverTime) / span : 0;
            ix = a.x + (b.x - a.x) * t;
            iy = a.y + (b.y - a.y) * t;
            iz = a.z + (b.z - a.z) * t;
            ivx = a.vx + (b.vx - a.vx) * t;
            ivz = a.vz + (b.vz - a.vz) * t;
            iyaw = lerpAngle(a.yaw, b.yaw, t);
            ipitch = a.pitch + (b.pitch - a.pitch) * t;
            crouching = t >= 0.5 ? b.crouching : a.crouching;
            sprinting = t >= 0.5 ? b.sprinting : a.sprinting;
            alive = a.alive && b.alive;
            hitFlash = Math.max(a.hitFlash, b.hitFlash);
            break;
          }
        }
      }

      peer.x = ix;
      peer.y = iy;
      peer.z = iz;
      peer.rig.root.position.set(ix, iy, iz);
      // Camera forward is -Z at yaw=0; operator rig faces +Z in local space => yaw + Math.PI
      peer.rig.root.rotation.y = iyaw + Math.PI;

      // Death collapse / KO topple transition
      if (!alive && peer.lastAlive) {
        peer.koTimer = 0.01;
      }
      peer.lastAlive = alive;

      if (!alive) {
        peer.koTimer = Math.min(1, peer.koTimer + dt * 3.8);
        peer.rig.body.rotation.x = peer.koTimer * (Math.PI * 0.48);
        peer.rig.body.position.y = Math.max(0.08, (1 - peer.koTimer) * 0.3);
        peer.rig.shadowDisc.visible = false;
        peer.rig.muzzleFlash.visible = false;
        continue;
      } else {
        peer.koTimer = 0;
        peer.rig.body.rotation.x = sprinting ? 0.14 : crouching ? 0.18 : 0;
        peer.rig.body.position.y = crouching ? -0.34 : 0;
        peer.rig.shadowDisc.visible = true;
      }

      // Upper-body aim pitch blend
      peer.rig.upperBody.rotation.x = -ipitch * 0.65;
      peer.rig.headGroup.rotation.x = -ipitch * 0.35;

      // Velocity-driven 8-way stride leg & knee swing
      const speed = Math.hypot(ivx, ivz);
      if (speed > 0.35) {
        peer.walkPhase += dt * speed * 1.9;
        const swing = Math.sin(peer.walkPhase) * (sprinting ? 0.68 : 0.48);
        peer.rig.leftLeg.rotation.x = swing;
        peer.rig.rightLeg.rotation.x = -swing;
        peer.rig.leftShin.rotation.x = Math.max(0, -swing * 0.75);
        peer.rig.rightShin.rotation.x = Math.max(0, swing * 0.75);

        // Spatialized enemy footstep audio
        peer.stepTimer -= dt;
        if (peer.stepTimer <= 0 && !crouching) {
          const dx = ix - this.kin.x;
          const dz = iz - this.kin.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 28) {
            const atten = Math.max(0.05, 1 - dist / 28);
            const pan = (dx * Math.cos(this.yaw) + dz * -Math.sin(this.yaw)) / Math.max(1, dist);
            this.audio.playFootstep(false, atten * 0.65, pan);
          }
          peer.stepTimer = sprinting ? 0.28 : 0.39;
        }
      } else {
        // Subtle idle breathing
        peer.walkPhase += dt * 1.8;
        peer.rig.leftLeg.rotation.x *= 0.85;
        peer.rig.rightLeg.rotation.x *= 0.85;
        peer.rig.leftShin.rotation.x = crouching ? 0.7 : 0.05;
        peer.rig.rightShin.rotation.x = crouching ? 0.7 : 0.05;
        peer.rig.upperBody.position.y = 0.99 + Math.sin(peer.walkPhase) * 0.012;
      }

      // Hit flash emissive pulse
      const emissiveAmt = hitFlash > 0.1 ? hitFlash * 0.8 : 0;
      for (const m of peer.rig.hitMats) {
        m.emissive.setHex(emissiveAmt > 0 ? 0xff4d3a : 0x000000);
        m.emissiveIntensity = emissiveAmt;
      }

      // Remote muzzle flash
      if (peer.muzzleTimer > 0) {
        peer.muzzleTimer -= dt;
        peer.rig.muzzleFlash.visible = true;
      } else {
        peer.rig.muzzleFlash.visible = false;
      }
    }
  }

  private updatePools(dt: number) {
    // Debris / sparks / concrete dust pool
    let pDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        pDirty = true;
        continue;
      }
      p.vy -= 18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.04) {
        p.y = 0.04;
        p.vy *= -0.35;
        p.vx *= 0.65;
        p.vz *= 0.65;
      }
      const s = p.scale * (p.life / p.maxLife);
      _scale.set(s, s, s);
      _vA.set(p.x, p.y, p.z);
      _quat.identity();
      _mat4.compose(_vA, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      pDirty = true;
    }
    if (pDirty) this.particleMesh.instanceMatrix.needsUpdate = true;

    // Brass shell casing pool
    let cDirty = false;
    for (let i = 0; i < MAX_CASINGS; i++) {
      const c = this.casings[i];
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        _mat4.makeScale(0, 0, 0);
        this.casingMesh.setMatrixAt(i, _mat4);
        cDirty = true;
        continue;
      }
      c.vy -= 22 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rx += c.vrx * dt;
      c.ry += c.vry * dt;
      if (c.y < 0.02) {
        c.y = 0.02;
        c.vy *= -0.45;
        c.vx *= 0.6;
        c.vz *= 0.6;
        c.vrx *= 0.6;
      }
      _vA.set(c.x, c.y, c.z);
      _euler.set(c.rx, c.ry, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_vA, _quat, _scale);
      this.casingMesh.setMatrixAt(i, _mat4);
      cDirty = true;
    }
    if (cDirty) this.casingMesh.instanceMatrix.needsUpdate = true;

    // Tracers
    for (let i = 0; i < MAX_TRACERS; i++) {
      const t = this.tracers[i];
      if (t.life > 0) {
        t.life -= dt;
        if (t.life <= 0) t.mesh.visible = false;
      }
    }

    // Active utility projectiles (visual arc)
    for (const p of this.thrownProjectiles) {
      p.vy -= 18 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.12, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 8;
      if (p.mesh.position.y <= 0.14) p.vy = Math.abs(p.vy) * 0.3;
    }
    for (let i = this.activeSmokeClouds.length - 1; i >= 0; i--) {
      this.activeSmokeClouds[i].remaining -= dt;
      if (this.activeSmokeClouds[i].remaining <= 0) {
        this.scene.remove(this.activeSmokeClouds[i].group);
        this.activeSmokeClouds.splice(i, 1);
      }
    }
    for (let i = this.activeMolotovs.length - 1; i >= 0; i--) {
      const m = this.activeMolotovs[i];
      m.remaining -= dt;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = 0.58 + Math.sin(performance.now() * 0.02) * 0.16;
      if (m.remaining <= 0) {
        this.scene.remove(m.mesh);
        this.activeMolotovs.splice(i, 1);
      }
    }
  }

  private updateAmbientEffects(dt: number) {
    // Rising vehicle smoke wisps (soft fading feathered sprites)
    for (const p of this.smokePuffs) {
      p.phase = (p.phase + dt * p.speed) % 1;
      const t = p.phase;
      p.sprite.position.set(
        p.origin.x + p.driftX * t * 3.8 + Math.sin(this.titleFlyTime * 0.8 + t * 6) * 0.18,
        p.origin.y + t * 5.6,
        p.origin.z + p.driftZ * t * 3.8,
      );
      const s = 1.15 + t * 3.2;
      p.sprite.scale.set(s, s, 1);
      p.mat.rotation += dt * p.rotSpeed;
      // Smooth fade-in then long gentle fade-out
      p.mat.opacity = Math.sin(t * Math.PI) * 0.34 * (1 - t * 0.4);
    }

    // Drifting sunlit dust motes
    if (this.dustPoints) {
      const pos = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * 0.08;
        if (y > 9.0) y = 0.4;
        pos.setY(i, y);
        pos.setX(i, pos.getX(i) + Math.sin(this.titleFlyTime + i) * dt * 0.05);
      }
      pos.needsUpdate = true;
    }

    // Rising faint glowing embers on burned-out MRAP
    if (this.emberPoints && this.smokeOrigins.length > 0) {
      const base = this.smokeOrigins[0];
      const pos = this.emberPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * (0.45 + (i % 4) * 0.18);
        if (y > base.y + 4.8) {
          y = base.y;
          pos.setX(i, base.x + (Math.random() - 0.5) * 1.1);
          pos.setZ(i, base.z + (Math.random() - 0.5) * 1.1);
        }
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
  }

  private renderFrame(showWeapon: boolean) {
    if (this.settings.preset === 'ultra_rt' && this.rtPipeline) {
      this.rtPipeline.render(
        this.renderer,
        this.scene,
        this.camera,
        this.currentMap.theme.skyHorizon,
        this.currentMap.theme.sunColor,
      );
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
    }
    if (showWeapon && this.weaponRig) {
      this.renderer.clearDepth();
      this.renderer.render(this.weaponScene, this.weaponCamera);
    }
  }

  private drawMinimap(px: number, pz: number) {
    const ctx = this.minimapCtx;
    const canvas = this.minimapCanvas;
    if (!ctx || !canvas) return;
    const w = canvas.width;
    const h = canvas.height;
    const scaleX = w / this.currentMap.width;
    const scaleZ = h / this.currentMap.depth;
    const ox = w * 0.5;
    const oz = h * 0.5;

    ctx.fillStyle = 'rgba(11, 14, 19, 0.84)';
    ctx.fillRect(0, 0, w, h);

    for (const b of this.currentMap.blocks) {
      if (b.noShadow) continue;
      ctx.fillStyle =
        b.material === 'catwalk' || b.material === 'stair'
          ? 'rgba(110, 130, 150, 0.42)'
          : b.material === 'container'
            ? 'rgba(130, 108, 92, 0.56)'
            : 'rgba(180, 174, 162, 0.36)';
      ctx.fillRect(
        ox + (b.x - b.w * 0.5) * scaleX,
        oz + (b.z - b.d * 0.5) * scaleZ,
        Math.max(1.5, b.w * scaleX),
        Math.max(1.5, b.d * scaleZ),
      );
    }

    // Remote human players
    for (const peer of this.remotePeers.values()) {
      if (!peer.lastAlive) continue;
      const rx = ox + peer.x * scaleX;
      const rz = oz + peer.z * scaleZ;
      ctx.fillStyle = peer.team === this.playerTeam ? '#6ab6e8' : '#e04f43';
      ctx.beginPath();
      ctx.arc(rx, rz, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Local player arrow cone
    const lx = ox + px * scaleX;
    const lz = oz + pz * scaleZ;
    ctx.save();
    ctx.translate(lx, lz);
    ctx.rotate(-this.yaw);
    ctx.fillStyle = '#f4f1ea';
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(3.5, 4);
    ctx.lineTo(-3.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private getCurrentCallout(): string {
    let best = 'Arena';
    let bestDist = Infinity;
    for (const z of this.currentMap.objectives) {
      const d = Math.hypot(this.kin.x - z.x, this.kin.z - z.z);
      if (d < bestDist) {
        bestDist = d;
        best = z.label;
      }
    }
    return best;
  }

  private getCurrentBombSite(): 'A' | 'B' | null {
    if (!this.currentMap.bombSites) return null;
    for (const s of this.currentMap.bombSites) {
      if (Math.hypot(this.kin.x - s.x, this.kin.z - s.z) <= s.radius) return s.id;
    }
    return null;
  }

  private emitHud() {
    const st = this.ammoByWeapon[this.currentWeapon];
    const spec = WEAPONS[this.currentWeapon];
    const scoreboard: HudState['scoreboard'] = [
      {
        id: this.net.clientId || 'self',
        name: this.playerName,
        team: this.playerTeam,
        kills: this.kills,
        deaths: this.deaths,
        headshots: this.headshots,
        cash: this.cash,
        ping: this.net.ping,
        alive: this.alive,
        speaking: false,
        isSelf: true,
      },
    ];
    let aliveA = this.playerTeam === 'alpha' && this.alive ? 1 : 0;
    let aliveB = this.playerTeam === 'beta' && this.alive ? 1 : 0;

    for (const p of this.remotePeers.values()) {
      if (p.lastAlive) {
        if (p.team === 'alpha') aliveA++;
        else aliveB++;
      }
      scoreboard.push({
        id: p.id,
        name: p.name,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths,
        headshots: p.headshots,
        cash: this.cashByPlayer.get(p.id) ?? 0,
        ping: p.ping,
        alive: p.lastAlive,
        speaking: p.speaking,
        isSelf: false,
      });
    }
    scoreboard.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

    this.cb.onHudUpdate({
      hp: Math.round(this.hp),
      hpGhost: Math.round(this.hpGhost),
      armor: Math.round(this.armor),
      hasHelmet: this.hasHelmet,
      hasDefuseKit: this.hasDefuseKit,
      cash: this.cash,
      inBuyZone: this.inBuyZone,
      ammo: st.ammo,
      reserve: st.reserve,
      reloading: this.reloading,
      reloadProgress: this.reloading ? Math.max(0, Math.min(1, 1 - this.reloadTimer / spec.reloadTime)) : 0,
      weapon: this.currentWeapon,
      ownedWeapons: this.ownedWeapons,
      utilities: { ...this.utilities },
      skin: this.playerSkin,
      scoped: this.scoped,
      mode: this.gameMode,
      roundNumber: this.roundNumber,
      roundPhase: this.roundPhase,
      alphaScore: this.alphaScore,
      betaScore: this.betaScore,
      roundTarget: this.roundTarget,
      timeRemaining: this.timeRemaining,
      kills: this.kills,
      deaths: this.deaths,
      headshots: this.headshots,
      alive: this.alive,
      spawnProtected: this.spawnProtected,
      respawnIn: Math.ceil(this.respawnIn),
      fps: this.currentFps,
      ping: this.net.ping,
      zoneCallout: this.getCurrentCallout(),
      playersAliveAlpha: aliveA,
      playersAliveBeta: aliveB,
      totalPlayers: scoreboard.length,
      waitingForPlayers: scoreboard.length < 2 && this.lastSnapReceivedAt > 0,
      killFeed: this.killFeed,
      hitMarker: this.hitMarker,
      damageFlash: this.damageFlash,
      flashAlpha: this.flashAlpha,
      roundBanner: this.roundBanner,
      pointerLocked: this.pointerLocked,
      voiceActive: this.voiceActive,
      voiceConnectedPeers: this.voicePeers,
      roomCode: this.roomCode,
      playerTeam: this.playerTeam,
      bomb: { ...this.bombState, inSiteZone: this.getCurrentBombSite() },
      scoreboard,
    });
  }

  public dispose() {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.syncTimer !== null) clearTimeout(this.syncTimer);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('visibilitychange', this.handleBlur);

    this.clearRemotePeers();
    this.rtPipeline?.dispose();
    this.weaponRig?.dispose();
    this.materials?.dispose();
    this.contactShadowTex.dispose();
    this.decalTex.dispose();
    this.envTexture.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.casingMesh.geometry.dispose();
    (this.casingMesh.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
