/* RAF Garage - cinematic panther stage.
 *
 * One persistent, transparent WebGL stage that composites the rigged panther over the
 * page. The gait solvers (walk, run, sit-to-stand) are the ones shipped with the model;
 * what changed is everything around them: no studio grid, no orbit controls, no opaque
 * background, and no internal clock driving the story. Scroll owns pose, camera and light.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/* ---- rig description (from the supplied model's auto-rig) -------------------------- */

const CHAIN = {
  root: 'Bone_000', pelvis: 'Bone_001',
  spine: ['Bone_010', 'Bone_009', 'Bone_008'],
  neck: ['Bone_028', 'Bone_027', 'Bone_026', 'Bone_025'],
  earL: ['Bone_049', 'Bone_048'], earR: ['Bone_052', 'Bone_051'],
  tail: ['Bone_024', 'Bone_023', 'Bone_022', 'Bone_021', 'Bone_020', 'Bone_019', 'Bone_018', 'Bone_017'],
};

const LEG_BONES = {
  HL: ['Bone_007', 'Bone_006', 'Bone_005', 'Bone_004'],
  FL: ['Bone_040', 'Bone_039', 'Bone_038', 'Bone_037'],
  HR: ['Bone_016', 'Bone_015', 'Bone_014', 'Bone_013'],
  FR: ['Bone_034', 'Bone_033', 'Bone_032', 'Bone_031'],
};
const LEG_KIND = { HL: 'hind', HR: 'hind', FL: 'front', FR: 'front' };

const WALK = {
  cycle: 1.45, duty: 0.66, stride: 0.80,
  lift: { front: 0.20, hind: 0.23 }, ankleH: 0.10,
  phase: { HL: 0.00, FL: 0.25, HR: 0.50, FR: 0.75 },
  seed: { front: [-0.70, 0.90, -0.15], hind: [-0.65, 0.90, -0.65] },
  limits: {
    front: [[-1.15, 0.20], [0.20, 1.55], [-0.85, 0.40]],
    hind: [[-1.35, 0.45], [0.15, 1.75], [-1.45, 0.15]],
  },
};

const RUN = {
  cycle: 0.60, duty: 0.34, stride: 0.96,
  lift: { front: 0.34, hind: 0.40 }, ankleH: 0.10,
  phase: { HL: 0.00, HR: 0.12, FR: 0.45, FL: 0.57 },
  seed: { front: [-0.38, 1.10, -0.15], hind: [-0.65, 0.90, -0.65] },
  limits: WALK.limits,
  back: [-0.10, -0.28, -0.09], croup: -0.17,
  headLift: [-0.36, -0.26, -0.18, -0.16],
};

const SIT = {
  y: -0.63, pitch: -0.70,
  spine: [-0.66, -0.60, -0.53], neck: [-0.30, -0.22, -0.16, -0.12],
  dz: { front: 0.08, hind: 0.18 },
  seed: { front: [-0.25, 0.55, -0.10], hind: [-1.55, 1.60, -1.20] },
};
const STAND = {
  y: 0, pitch: -0.05,
  spine: [-0.08, -0.16, -0.05], neck: [-0.22, -0.16, -0.11, -0.10],
  dz: { front: 0, hind: 0 },
  seed: { front: [-0.38, 1.05, -0.15], hind: [-0.65, 0.90, -0.65] },
};
const SIT_RIG = {
  ankleH: 0.10,
  limits: {
    front: [[-1.15, 0.30], [0.05, 1.55], [-0.90, 0.45]],
    hind: [[-1.75, 0.50], [0.05, 2.25], [-1.85, 0.25]],
  },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

const AXIS_X = new THREE.Vector3(1, 0, 0);
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();
const _eu = new THREE.Euler();
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vc = new THREE.Vector3();

/* Three-segment planar IK with absolute pitch angles (positive swings backward).
   CCD with per-joint limits keeps knees and elbows bending the anatomical way. */
function jointPos(L, th, j) {
  let z = 0, y = 0;
  for (let i = 0; i < j; i++) { z -= L[i] * Math.sin(th[i]); y -= L[i] * Math.cos(th[i]); }
  return [z, y];
}
function solveIK(L, th, target, lim) {
  for (let it = 0; it < 16; it++) {
    for (let j = 2; j >= 0; j--) {
      const [pz, py] = jointPos(L, th, j);
      const [ez, ey] = jointPos(L, th, 3);
      const az = ez - pz, ay = ey - py, bz = target.z - pz, by = target.y - py;
      const cross = az * by - ay * bz, dot = az * bz + ay * by;
      const d = -Math.atan2(cross, dot) * 0.55;
      for (let k = j; k < 3; k++) th[k] = clamp(th[k] + d, lim[k][0], lim[k][1]);
    }
  }
}

/* ---- device tiering ---------------------------------------------------------------- */

export function detectTier() {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const narrow = window.innerWidth < 900;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (coarse || narrow) return (cores <= 4 || mem <= 3) ? 'low' : 'mid';
  return cores <= 4 ? 'mid' : 'high';
}

const TIER = {
  low: { dpr: 1.35, shadows: false, shadowMap: 512, model: 'mobile' },
  mid: { dpr: 1.6, shadows: true, shadowMap: 1024, model: 'mobile' },
  high: { dpr: 2, shadows: true, shadowMap: 2048, model: 'full' },
};

/* ---- the stage ---------------------------------------------------------------------- */

export class PantherStage {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.tier = opts.tier || detectTier();
    this.cfg = TIER[this.tier];
    this.srcFull = opts.srcFull;
    this.srcMobile = opts.srcMobile;

    this.mode = 'sit';        // 'sit' | 'walk' | 'run'
    this.rise = 0;            // 0 sitting, 1 standing (sit mode)
    this.phase = 0;           // gait phase 0..1 (walk / run)
    this.travel = 0;          // metres travelled along +Z
    this.yaw = 0;             // rig heading, radians
    this.visible = false;
    this.loaded = false;
    this.paused = true;

    this._t = 0;
    this._raf = 0;
    this._last = 0;
    this._headlight = 0;      // 0..1, mirrors the car's headlights coming on
    this._exposure = 1;
    this._camTarget = { pos: [3.6, 1.1, 3.2], look: [0, 0.9, 0.4], fov: 34 };
    this._camPos = new THREE.Vector3(3.6, 1.1, 3.2);
    this._camLook = new THREE.Vector3(0, 0.9, 0.4);
    this._camSnap = true;
    this.portraitLift = 1.15;

    this._buildScene();
  }

  _buildScene() {
    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: this.tier !== 'low', alpha: true, powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.cfg.dpr));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = this.cfg.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = null;
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.05, 120);
    this.camera.position.copy(this._camPos);

    /* Night-garage light rig. Nothing here floods the model: the panther should read as a
       silhouette until the car's headlights find it. */
    this.ambient = new THREE.AmbientLight(0x1a2030, 0.55);
    scene.add(this.ambient);

    // The headlight. Warm, low, from the front, ramped by the hero's headlight beat.
    this.head = new THREE.SpotLight(0xffd9a8, 0, 30, Math.PI / 4.6, 0.75, 1.2);
    this.head.position.set(0.9, 1.15, 7.4);
    this.head.castShadow = this.cfg.shadows;
    if (this.cfg.shadows) {
      this.head.shadow.mapSize.set(this.cfg.shadowMap, this.cfg.shadowMap);
      this.head.shadow.bias = -0.0022;
      this.head.shadow.radius = 4;
      this.head.shadow.camera.near = 1;
      this.head.shadow.camera.far = 26;
    }
    scene.add(this.head, this.head.target);

    // Cold rim from behind, so the silhouette has an edge even in the dark.
    this.rim = new THREE.DirectionalLight(0x8ea6c8, 1.5);
    this.rim.position.set(-4.5, 3.4, -5.2);
    scene.add(this.rim, this.rim.target);

    // Barely-there fill so the near side is not pure black.
    this.fill = new THREE.DirectionalLight(0xb9c6da, 0.16);
    this.fill.position.set(3.2, 1.4, 3.6);
    scene.add(this.fill);

    // Invisible catcher: gives a real contact shadow with no visible floor.
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.ShadowMaterial({ opacity: 0.5 })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = this.cfg.shadows;
    this.ground.visible = this.cfg.shadows;
    scene.add(this.ground);

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(this.canvas.parentElement || this.canvas);
    this.resize();
  }

  resize() {
    const host = this.canvas.parentElement || this.canvas;
    const w = host.clientWidth || window.innerWidth;
    const h = host.clientHeight || window.innerHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.cfg.dpr));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  async load() {
    if (this.loaded || this._loading) return this._loading;
    const url = this.cfg.model === 'mobile' && this.srcMobile ? this.srcMobile : this.srcFull;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    this._loading = loader.loadAsync(url).then((gltf) => {
      const model = gltf.scene;
      model.traverse((o) => {
        if (o.isMesh || o.isSkinnedMesh) {
          o.castShadow = this.cfg.shadows;
          o.receiveShadow = false;
          o.frustumCulled = false;
          const m = o.material;
          if (m) {
            // Wet, dark, automotive. The supplied baked texture is far too matte and light
            // for a night scene, so the surface response is retuned rather than replaced.
            m.metalness = 0.04;
            m.roughness = clamp(m.roughness ?? 0.7, 0.68, 0.94);
            m.color?.multiplyScalar(0.46);
            m.envMapIntensity = 0.25;
          }
        }
      });
      const rig = new THREE.Group();
      rig.add(model);
      this.scene.add(rig);
      this._rig = rig;
      this._model = model;
      this._setupRig(model);
      this.loaded = true;
      this._loading = null;
      this.canvas.dispatchEvent(new CustomEvent('panther:loaded', { bubbles: true }));
      return this;
    });
    return this._loading;
  }

  _setupRig(model) {
    const B = {};
    model.traverse((o) => { if (o.isBone) B[o.name] = o; });
    this._B = B;
    const down = new THREE.Vector3(0, -1, 0);
    const wq = (b) => b.getWorldQuaternion(new THREE.Quaternion());
    const wp = (b) => b.getWorldPosition(new THREE.Vector3());

    this._rest = {};
    [CHAIN.pelvis, ...CHAIN.spine, ...CHAIN.neck, ...CHAIN.earL, ...CHAIN.earR, ...CHAIN.tail]
      .forEach((n) => { if (B[n]) this._rest[n] = wq(B[n]); });

    // Seated tail: a gentle downward arc rather than the rest curl.
    this._tailSit = CHAIN.tail.map((n, i) => {
      const b = B[n];
      const child = b && b.children.find((c) => c.isBone);
      const dir = child ? wp(child).sub(wp(b)).normalize() : new THREE.Vector3(0, 0, -1);
      const tgt = new THREE.Vector3(0, -0.10 - i * 0.025, -1).normalize();
      return new THREE.Quaternion().setFromUnitVectors(dir, tgt).multiply(wq(b));
    });

    this._legs = Object.keys(LEG_BONES).map((id) => {
      const bones = LEG_BONES[id].map((n) => B[n]);
      const align = [], L = [];
      for (let i = 0; i < 4; i++) {
        const child = bones[i].children.find((c) => c.isBone) || bones[i].children[0];
        const dir = wp(child).sub(wp(bones[i]));
        L.push(dir.length());
        dir.normalize();
        align.push(new THREE.Quaternion().setFromUnitVectors(dir, down).multiply(wq(bones[i])));
      }
      const hipLocal = this._rig.worldToLocal(wp(bones[0]));
      return { id, kind: LEG_KIND[id], bones, align, L, hipLocal, th: WALK.seed[LEG_KIND[id]].slice() };
    });
  }

  /* ---- public controls (scroll drives all of these) ------------------------------- */

  setMode(mode) { if (mode !== this.mode) { this.mode = mode; } return this; }
  setRise(r) { this.rise = clamp(r, 0, 1); return this; }
  setPhase(p) { this.phase = p - Math.floor(p); return this; }
  setTravel(z) { this.travel = z; return this; }
  setYaw(y) { this.yaw = y; return this; }
  setHeadlight(v) { this._headlight = clamp(v, 0, 1); return this; }
  setExposure(v) { this._exposure = v; return this; }

  /** Camera framing. `snap` skips the damping, for a hard cut between acts. */
  setCamera(pos, look, fov, snap = false) {
    this._camTarget = { pos, look, fov };
    if (snap) this._camSnap = true;
    return this;
  }

  setVisible(v) {
    this.visible = !!v;
    this.canvas.style.opacity = v ? '1' : '0';
    return this;
  }

  start() {
    if (!this.paused) return;
    this.paused = false;
    this._last = performance.now();
    const tick = () => {
      if (this.paused) return;
      this._raf = requestAnimationFrame(tick);
      this._frame();
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() { this.paused = true; cancelAnimationFrame(this._raf); }

  dispose() {
    this.stop();
    this._ro?.disconnect();
    this.renderer?.dispose();
  }

  _frame() {
    const now = performance.now();
    const dt = Math.min((now - this._last) / 1000, 0.05);
    this._last = now;
    this._t += dt;
    if (!this.loaded) return;
    this._pose(dt);
    this._lights();
    this._camera(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _lights() {
    const h = this._headlight;
    // The spot tracks the animal so the beam stays on it as it travels.
    this.head.target.position.set(0, 0.75, this.travel);
    this.head.target.updateMatrixWorld();
    this.head.position.set(0.9, 1.15, this.travel + 7.4);
    this.head.intensity = 15 * h * h;
    this.rim.target.position.set(0, 0.8, this.travel);
    this.rim.target.updateMatrixWorld();
    this.rim.position.set(-4.5, 3.4, this.travel - 5.2);
    this.rim.intensity = 0.6 + 1.5 * h;
    this.fill.intensity = 0.10 + 0.22 * h;
    this.ambient.intensity = 0.34 + 0.34 * h;
    this.ground.position.z = this.travel;
    if (this.cfg.shadows) this.ground.material.opacity = 0.20 + 0.42 * h;
    this.renderer.toneMappingExposure = this._exposure;
  }

  /* Camera fov is vertical, so a portrait viewport would crop a 4.7m animal in half.
     On anything narrower than 16:9 the fov is widened to hold the same horizontal
     framing, which is what actually matters for a subject this long. */
  _framedFov(fov) {
    const a = this.camera.aspect || 1.6;
    const REF = 16 / 9;
    if (a >= REF) return fov;
    const halfH = Math.tan((fov * Math.PI) / 360);
    const wide = (2 * Math.atan((halfH * REF) / a) * 180) / Math.PI;
    // Holding the full horizontal framing on a phone turns the lens into a fisheye,
    // so the widening is capped and the camera closes the rest of the distance.
    return Math.min(wide, fov * 1.42, 46);
  }

  _camera(dt) {
    const look0 = this._camTarget.look;
    const fov = this._framedFov(this._camTarget.fov);
    // Portrait crops a long subject hard, so the camera steps back; and because the copy
    // owns the top of a phone screen, the aim lifts to drop the animal into the free
    // lower third instead of behind the headline.
    const portrait = this.camera.aspect < 1.1;
    const tight = portrait ? 1.45 : (this.camera.aspect < 1.5 ? 1.18 : 1);
    const lift = portrait ? this.portraitLift : 0;
    const look = [look0[0], look0[1] + lift, look0[2]];
    const pos = [
      look0[0] + (this._camTarget.pos[0] - look0[0]) * tight,
      look0[1] + lift + (this._camTarget.pos[1] - look0[1]) * tight,
      look0[2] + (this._camTarget.pos[2] - look0[2]) * tight,
    ];
    const z = this.travel;
    _vb.set(pos[0], pos[1], z + pos[2]);
    _vc.set(look[0], look[1], z + look[2]);
    if (this._camSnap) {
      this._camPos.copy(_vb); this._camLook.copy(_vc);
      this.camera.fov = fov;
      this._camSnap = false;
    } else {
      this._camPos.lerp(_vb, 1 - Math.exp(-4.2 * dt));
      this._camLook.lerp(_vc, 1 - Math.exp(-5.0 * dt));
      if (Math.abs(this.camera.fov - fov) > 0.01) this.camera.fov = lerp(this.camera.fov, fov, 1 - Math.exp(-4.2 * dt));
    }
    // A hand-held float, small enough to read as a camera operator rather than a wobble.
    const n = this._t * 0.32;
    this.camera.position.copy(this._camPos).add(
      _va.set(Math.sin(n * 1.7) * 0.014, Math.sin(n * 2.3) * 0.011, Math.cos(n * 1.3) * 0.014)
    );
    this.camera.lookAt(this._camLook);
    this.camera.updateProjectionMatrix();
  }

  _setW(bone, q) {
    const pq = bone.parent.getWorldQuaternion(_qa).invert();
    bone.quaternion.copy(pq.multiply(q));
    bone.updateWorldMatrix(false, false);
  }

  _addW(name, rx, ry, rz) {
    const b = this._B[name]; if (!b) return;
    _qb.setFromEuler(_eu.set(rx, ry, rz || 0));
    this._setW(b, _qb.multiply(this._rest[name]));
  }

  _pose(dt) {
    if (this.mode === 'sit') this._poseSit(dt);
    else this._poseGait(dt, this.mode === 'run' ? RUN : WALK);
  }

  _poseGait(dt, G) {
    const p = this.phase, tau = Math.PI * 2, t = this._t;
    const run = G === RUN;
    const addW = this._addW.bind(this);

    const bob = run
      ? Math.sin(tau * p - 0.6) * 0.085 + Math.sin(tau * 2 * p) * 0.018
      : Math.sin(tau * 2 * p) * 0.017;
    const sway = Math.sin(tau * p) * (run ? 0.020 : 0.014);
    this._rig.position.set(sway * (run ? 0.5 : 0.6), (run ? 0.055 : 0) + bob, this.travel);
    this._rig.rotation.y = this.yaw;

    const roll = Math.sin(tau * p + 0.4) * (run ? 0.026 : 0.030);
    const yaw = Math.sin(tau * p) * (run ? 0.018 : 0.022);

    if (run) {
      const flex = Math.sin(tau * p + 1.3);
      addW(CHAIN.pelvis, RUN.croup + flex * 0.018, yaw, roll);
      addW(CHAIN.spine[0], RUN.back[0] + flex * 0.014, -yaw * 0.4, -roll * 0.4);
      addW(CHAIN.spine[1], RUN.back[1] + flex * 0.010, -yaw * 0.6, -roll * 0.6);
      addW(CHAIN.spine[2], RUN.back[2] + flex * 0.006, -yaw * 0.35, -roll * 0.5);
      const lift = RUN.headLift, breathe = Math.sin(t * 2.2) * 0.010;
      addW(CHAIN.neck[0], lift[0] + flex * 0.030 + breathe, -yaw * 0.3, -roll * 0.4);
      addW(CHAIN.neck[1], lift[1] + flex * 0.022, -yaw * 0.25, -roll * 0.3);
      addW(CHAIN.neck[2], lift[2] + flex * 0.016, -yaw * 0.2, -roll * 0.2);
      addW(CHAIN.neck[3], lift[3] - flex * 0.040, Math.sin(tau * 0.5 * p) * 0.015, -roll * 0.15);
      const flick = Math.max(0, Math.sin(t * 1.1)) ** 12 * 0.18;
      addW(CHAIN.earL[0], 0.10 - flick, 0.10, 0.05);
      addW(CHAIN.earR[0], 0.10 - flick * 0.6, -0.10, -0.05);
      CHAIN.tail.forEach((n, i) => {
        const ph = tau * (p - i * 0.060), amp = 0.026 + i * 0.010;
        addW(n, Math.sin(ph + 1.6) * amp * 0.6 - 0.09 - i * 0.015, Math.sin(ph) * amp * 1.5, 0);
      });
    } else {
      addW(CHAIN.pelvis, Math.sin(tau * 2 * p + 1.1) * 0.014, yaw, roll);
      addW(CHAIN.spine[0], Math.sin(tau * 2 * p + 0.6) * 0.012, -yaw * 0.5, -roll * 0.4);
      addW(CHAIN.spine[1], Math.sin(tau * 2 * p) * 0.010, -yaw * 0.7, -roll * 0.7);
      addW(CHAIN.spine[2], -bob * 0.35, -yaw * 0.4, -roll * 0.5);
      const breathe = Math.sin(t * 1.5) * 0.008;
      addW(CHAIN.neck[0], -bob * 0.9 + 0.02 + breathe, -yaw * 0.4, -roll * 0.5);
      addW(CHAIN.neck[1], -bob * 0.7, -yaw * 0.3, -roll * 0.35);
      addW(CHAIN.neck[2], -bob * 0.5, -yaw * 0.2, -roll * 0.2);
      addW(CHAIN.neck[3], Math.sin(tau * p + 2.2) * 0.010 - bob * 0.4, Math.sin(tau * 0.5 * p) * 0.02, -roll * 0.15);
      const flick = Math.max(0, Math.sin(t * 0.7)) ** 12 * 0.22;
      addW(CHAIN.earL[0], -flick, 0.05, 0.03);
      addW(CHAIN.earR[0], -flick * 0.6, -0.05, -0.03);
      CHAIN.tail.forEach((n, i) => {
        const ph = tau * (p - i * 0.075), amp = 0.030 + i * 0.012;
        addW(n, Math.sin(ph + 1.6) * amp * 0.5 - (i === 0 ? 0.10 : 0.02), Math.sin(ph) * amp, 0);
      });
    }

    for (const leg of this._legs) {
      const lp = (p + G.phase[leg.id]) % 1;
      const stance = lp < G.duty;
      const u = stance ? lp / G.duty : (lp - G.duty) / (1 - G.duty);
      const S2 = G.stride / 2;
      let tz, ty, digit;
      if (stance) {
        tz = S2 - G.stride * u;
        ty = G.ankleH;
        const knee = run ? 0.55 : 0.30, at = run ? 0.55 : 0.7;
        digit = -Math.PI / 2 + (u > at ? (u - at) / (1 - at) * knee : 0) - (1 - u) * (run ? 0.08 : 0.05);
      } else {
        const e = smooth(clamp(u * 1.05, 0, 1));
        tz = -S2 + G.stride * e;
        ty = G.ankleH + G.lift[leg.kind] * Math.sin(Math.PI * Math.pow(u, 0.86));
        const a = run ? 0.55 : 0.34, b = run ? 0.22 : 0.16;
        digit = -Math.PI / 2 + a * Math.sin(Math.PI * u) - b * smooth(clamp((u - 0.6) / 0.4, 0, 1));
      }
      const hip = this._rig.worldToLocal(leg.bones[0].getWorldPosition(_va));
      const target = { z: leg.hipLocal.z + tz - hip.z, y: ty - hip.y };
      const seed = G.seed[leg.kind], lim = G.limits[leg.kind], th = leg.th;
      for (let i = 0; i < 3; i++) th[i] = lerp(th[i], seed[i], 0.35);
      solveIK(leg.L, th, target, lim);
      for (let i = 0; i < 3; i++) {
        _qb.setFromAxisAngle(AXIS_X, th[i]);
        this._setW(leg.bones[i], _qb.multiply(leg.align[i]));
      }
      _qb.setFromAxisAngle(AXIS_X, digit);
      this._setW(leg.bones[3], _qb.multiply(leg.align[3]));
    }
  }

  _poseSit() {
    const t = this._t, r = this.rise, tau = Math.PI * 2;
    const addW = this._addW.bind(this);
    const P = (k) => lerp(SIT[k], STAND[k], r);
    const A = (k, i) => lerp(SIT[k][i], STAND[k][i], r);

    const breath = Math.sin(t * 1.5) * 0.006;
    const settle = Math.sin(Math.PI * r) * 0.03;
    this._rig.position.set(0, P('y') - settle + breath * 0.5, this.travel - 0.10 * Math.sin(Math.PI * r));
    this._rig.rotation.y = this.yaw;

    const sway = Math.sin(t * 0.6) * 0.006;
    addW(CHAIN.pelvis, P('pitch') + breath, sway * 0.5, 0);
    addW(CHAIN.spine[0], A('spine', 0) + breath * 0.7, -sway * 0.3, 0);
    addW(CHAIN.spine[1], A('spine', 1) + breath * 0.5, -sway * 0.3, 0);
    addW(CHAIN.spine[2], A('spine', 2) + breath * 0.3, -sway * 0.2, 0);

    const antic = -0.09 * Math.sin(Math.PI * clamp(r * 1.6, 0, 1)) * (1 - r) * 2;
    const scan = Math.sin(t * 0.45) * 0.05;
    addW(CHAIN.neck[0], A('neck', 0) - antic * 0.4, scan * 0.3, 0);
    addW(CHAIN.neck[1], A('neck', 1) - antic * 0.3, scan * 0.4, 0);
    addW(CHAIN.neck[2], A('neck', 2) - antic * 0.2, scan * 0.5, 0);
    addW(CHAIN.neck[3], A('neck', 3) - antic * 0.2 + Math.sin(t * 1.1) * 0.008, scan, 0);

    const flick = Math.max(0, Math.sin(t * 0.8)) ** 14 * 0.26;
    addW(CHAIN.earL[0], -flick, 0.06, 0.03);
    addW(CHAIN.earR[0], -flick * 0.5, -0.06, -0.03);

    CHAIN.tail.forEach((n, i) => {
      const b = this._B[n]; if (!b) return;
      const ph = t * 0.9 - i * 0.28;
      const amp = (0.020 + i * 0.009) * (1 - 0.35 * r);
      const base = _qc.copy(this._tailSit[i]).slerp(this._rest[n], r);
      _qb.setFromEuler(_eu.set(Math.sin(ph + 1.4) * amp * 0.5 - 0.05 * r, Math.sin(ph) * amp * 1.4, 0));
      this._setW(b, _qb.multiply(base));
    });

    const step = smooth(clamp((r - 0.22) / 0.5, 0, 1));
    const stepLift = Math.sin(Math.PI * clamp((r - 0.22) / 0.5, 0, 1));
    for (const leg of this._legs) {
      const hind = leg.kind === 'hind';
      const dz = hind ? lerp(SIT.dz.hind, STAND.dz.hind, step) : lerp(SIT.dz.front, STAND.dz.front, r);
      const ty = SIT_RIG.ankleH + (hind ? 0.09 * stepLift : 0) - this._rig.position.y;
      const hip = this._rig.worldToLocal(leg.bones[0].getWorldPosition(_va));
      const footZ = hind ? leg.hipLocal.z + dz : lerp(hip.z + 0.03, leg.hipLocal.z, r);
      const target = { z: footZ - hip.z, y: ty - hip.y };
      const seed = [0, 1, 2].map((i) => lerp(SIT.seed[leg.kind][i], STAND.seed[leg.kind][i], r));
      const lim = SIT_RIG.limits[leg.kind], th = leg.th;
      for (let i = 0; i < 3; i++) th[i] = lerp(th[i], seed[i], 0.85);
      solveIK(leg.L, th, target, lim);
      if (hind && r < 1) { const w = 1 - r; for (let i = 0; i < 3; i++) th[i] = lerp(th[i], SIT.seed.hind[i], w); }
      for (let i = 0; i < 3; i++) {
        _qb.setFromAxisAngle(AXIS_X, th[i]);
        this._setW(leg.bones[i], _qb.multiply(leg.align[i]));
      }
      _qb.setFromAxisAngle(AXIS_X, -Math.PI / 2 + (hind ? 0.30 * stepLift : 0));
      this._setW(leg.bones[3], _qb.multiply(leg.align[3]));
    }
  }
}

export { WALK, RUN };
