import * as THREE from 'three';
import { MAGIC, type Kind } from '../game/magic';
import { Particles } from './particles';
import { BASE_FRAC, crownSprite, pieceSprite, toUV, type Sprite } from './sprites';
import type { CinematicScene } from './types';

type Tick = (t: number, dt: number) => boolean;
type Fx = (dt: number) => boolean;
type RGB = [number, number, number];
interface Actor { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }
interface Spell { impactAt: number; update(lt: number, dt: number): void }
type CaptureScene = Extract<CinematicScene, { type: 'capture' }>;
type PromoteScene = Extract<CinematicScene, { type: 'promote' }>;

/** Fighter plane size in world units. */
const P = 3.2;
/** Plane centre height that puts the piece's base on the ground. */
const CY = P * (BASE_FRAC - 0.5);
const AX = -1.7;
const VX = 1.7;
const CELL = 1.7;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeIn = (t: number) => t * t * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const backOut = (t: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function randomDir() {
  const u = rand(-1, 1), th = rand(0, Math.PI * 2), s = Math.sqrt(1 - u * u);
  return V3(s * Math.cos(th), u, s * Math.sin(th));
}

/** sRGB floats straight from hex (the particle shader writes colours as-is). */
function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const FIRE: RGB[] = ['#fff2b0', '#ffd166', '#ffb347', '#ff8a4c', '#ff4d1a'].map(rgb);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const once = <T,>(f: () => T) => { let v: T | undefined; return () => (v ??= f()); };
function makeCanvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// ---------- procedural textures ----------

const groundCanvas = once(() => {
  const S = 1024, c = makeCanvas(S), g = c.getContext('2d')!;
  const n = 9, cs = S / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    g.fillStyle = (i + j) % 2 ? '#0b2142' : '#10305a';
    g.fillRect(i * cs, j * cs, cs + 1, cs + 1);
  }
  const sheen = g.createLinearGradient(0, 0, S, S);
  sheen.addColorStop(0, 'rgba(127,208,255,0.10)');
  sheen.addColorStop(0.5, 'rgba(127,208,255,0)');
  sheen.addColorStop(1, 'rgba(127,208,255,0.06)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(127,208,255,0.28)';
  g.lineWidth = 2;
  for (let i = 0; i <= n; i++) {
    g.beginPath(); g.moveTo(i * cs, 0); g.lineTo(i * cs, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * cs); g.lineTo(S, i * cs); g.stroke();
  }
  // Battle cracks.
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let k = 0; k < 6; k++) {
    let x = rand(S * 0.2, S * 0.8), y = rand(S * 0.2, S * 0.8), a = rand(0, Math.PI * 2);
    const pts: Array<[number, number]> = [[x, y]];
    for (let s = 0; s < 7; s++) {
      a += rand(-0.7, 0.7);
      x += Math.cos(a) * rand(25, 60);
      y += Math.sin(a) * rand(25, 60);
      pts.push([x, y]);
    }
    const line = () => { g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke(); };
    g.shadowBlur = 0; g.strokeStyle = '#02060e'; g.lineWidth = 7; line();
    g.shadowBlur = 10; g.shadowColor = '#7fd0ff'; g.strokeStyle = 'rgba(127,208,255,0.6)'; g.lineWidth = 1.6; line();
  }
  g.shadowBlur = 0;
  g.globalCompositeOperation = 'destination-in';
  const rg = g.createRadialGradient(S / 2, S / 2, S * 0.12, S / 2, S / 2, S * 0.5);
  rg.addColorStop(0, 'rgba(0,0,0,1)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  return c;
});

const runeCanvas = once(() => {
  const S = 512, c = makeCanvas(S), g = c.getContext('2d')!;
  g.translate(S / 2, S / 2);
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  const ring = (r: number, w: number) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  ring(244, 5); ring(226, 2); ring(160, 3); ring(60, 2);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, l = i % 6 === 0 ? 14 : 6;
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(Math.cos(a) * 228, Math.sin(a) * 228); g.lineTo(Math.cos(a) * (228 + l), Math.sin(a) * (228 + l)); g.stroke();
  }
  for (let i = 0; i < 16; i++) {
    g.save();
    g.rotate((i / 16) * Math.PI * 2);
    g.translate(0, -193);
    g.lineWidth = 3;
    for (let s = 0; s < 3; s++) {
      g.beginPath(); g.moveTo(rand(-11, 11), rand(-13, 13)); g.lineTo(rand(-11, 11), rand(-13, 13)); g.stroke();
    }
    if (i % 3 === 0) { g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.stroke(); }
    g.restore();
  }
  g.lineWidth = 3;
  for (const t of [0, Math.PI]) {
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = t + (k * Math.PI * 2) / 3 - Math.PI / 2;
      const x = Math.cos(a) * 158, y = Math.sin(a) * 158;
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.stroke();
  }
  return c;
});

const spearCanvas = once(() => {
  const c = makeCanvas(256, 32), g = c.getContext('2d')!;
  const lg = g.createLinearGradient(0, 0, 256, 0);
  lg.addColorStop(0, 'rgba(255,255,255,0)');
  lg.addColorStop(0.6, 'rgba(220,240,255,0.75)');
  lg.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = lg;
  g.globalAlpha = 0.3; g.fillRect(0, 6, 236, 20);
  g.globalAlpha = 1; g.fillRect(0, 13, 236, 6);
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(222, 7); g.lineTo(256, 16); g.lineTo(222, 25); g.closePath(); g.fill();
  return c;
});

const pillarCanvas = once(() => {
  const c = makeCanvas(16, 256), g = c.getContext('2d')!;
  const lg = g.createLinearGradient(0, 0, 0, 256);
  lg.addColorStop(0, 'rgba(255,255,255,0)');
  lg.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  lg.addColorStop(0.9, 'rgba(255,255,255,0.95)');
  lg.addColorStop(1, 'rgba(255,255,255,0.5)');
  g.fillStyle = lg;
  g.fillRect(0, 0, 16, 256);
  return c;
});

const voidCanvas = once(() => {
  const S = 256, c = makeCanvas(S), g = c.getContext('2d')!;
  const rg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  rg.addColorStop(0, 'rgba(0,0,0,1)');
  rg.addColorStop(0.5, 'rgba(18,4,28,1)');
  rg.addColorStop(0.74, 'rgba(74,15,58,0.95)');
  rg.addColorStop(0.9, 'rgba(255,59,92,0.7)');
  rg.addColorStop(1, 'rgba(255,59,92,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  return c;
});

const voidRingCanvas = once(() => {
  const S = 256, c = makeCanvas(S), g = c.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 7; g.setLineDash([22, 12]);
  g.beginPath(); g.arc(S / 2, S / 2, 112, 0, Math.PI * 2); g.stroke();
  g.globalAlpha = 0.6; g.lineWidth = 2; g.setLineDash([6, 10]);
  g.beginPath(); g.arc(S / 2, S / 2, 92, 0, Math.PI * 2); g.stroke();
  return c;
});

const chevronGeometry = once(() => {
  const s = new THREE.Shape();
  s.moveTo(-0.3, 0.42); s.lineTo(0.02, 0.42); s.lineTo(0.36, 0); s.lineTo(0.02, -0.42); s.lineTo(-0.3, -0.42); s.lineTo(0.04, 0); s.closePath();
  return s;
});

function bolt(a: THREE.Vector3, b: THREE.Vector3, u1: THREE.Vector3, u2: THREE.Vector3, n: number, amp: number) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const p = a.clone().lerp(b, i / n);
    if (i > 0 && i < n) p.addScaledVector(u1, rand(-amp, amp)).addScaledVector(u2, rand(-amp, amp) * 0.6);
    pts.push(p);
  }
  return pts;
}

const additive = (color: THREE.ColorRepresentation, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, ...extra });

// ---------- stage ----------

/** One WebGL arena that plays capture and promotion cinematics in sequence. */
export class Stage {
  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
  private readonly group = new THREE.Group();
  private readonly glow = new Particles(3000, true);
  private readonly dust = new Particles(2600, false);
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly light = new THREE.PointLight(0xffffff, 0, 0, 2);
  private readonly hemi = new THREE.HemisphereLight(0x9cc7ff, 0x0a1426, 1.6);
  private readonly groundMat: THREE.MeshBasicMaterial;
  private readonly rocks: Array<{ mesh: THREE.Mesh; y: number; phase: number; spin: number }> = [];
  private readonly textures = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
  private readonly ro: ResizeObserver;
  private readonly camPos = V3(0, 4.2, 12);
  private readonly camLook = V3(0, 0.9, 0);
  private billboards: THREE.Object3D[] = [];
  private decals: THREE.Mesh[] = [];
  private fx: Fx[] = [];
  private tick: Tick | null = null;
  private finish: (() => void) | null = null;
  private t = 0;
  private time = 0;
  private last = 0;
  private raf = 0;
  private shake = 0;
  private disposed = false;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.localClippingEnabled = true;
    this.renderer.domElement.className = 'battle-canvas';
    host.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.Fog(0x061226, 11, 26);
    this.scene.add(this.camera, this.group, this.glow.points, this.dust.points);

    const sun = new THREE.DirectionalLight(0xcfe6ff, 1.4);
    sun.position.set(3, 6, 5);
    this.scene.add(this.hemi, sun, this.light);

    this.groundMat = new THREE.MeshBasicMaterial({ map: this.tex(groundCanvas()), transparent: true, depthWrite: false });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(CELL * 9, CELL * 9), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.renderOrder = 0;
    this.scene.add(ground);

    const n = 420, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = rand(0, Math.PI * 2), ph = rand(0.05, 1.25), r = rand(30, 40);
      pos[i * 3] = r * Math.cos(ph) * Math.sin(th);
      pos[i * 3 + 1] = r * Math.sin(ph);
      pos[i * 3 + 2] = -Math.abs(r * Math.cos(ph) * Math.cos(th));
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x9cc7ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false })));

    for (let i = 0; i < 10; i++) {
      const a = rand(Math.PI * 1.08, Math.PI * 1.92), r = rand(4.5, 8.5);
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(rand(0.15, 0.45), 0),
        new THREE.MeshStandardMaterial({ color: 0x1b2c48, emissive: 0x050c1a, flatShading: true, roughness: 0.8 }),
      );
      const y = rand(0.8, 4);
      m.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      m.rotation.set(rand(0, 3), rand(0, 3), 0);
      this.scene.add(m);
      this.rocks.push({ mesh: m, y, phase: rand(0, 6), spin: rand(0.2, 0.6) });
    }

    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false });
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), this.flashMat);
    flash.position.z = -1;
    flash.renderOrder = 99;
    this.camera.add(flash);

    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Plays one scene; resolves when it ends or the stage is disposed. */
  async play(s: CinematicScene): Promise<void> {
    if (this.disposed) return;
    const tick = s.type === 'capture' ? await this.capture(s) : s.resurrection ? await this.resurrect(s) : await this.crowning(s);
    if (this.disposed || !tick) return;
    this.t = 0;
    await new Promise<void>((res) => { this.tick = tick; this.finish = res; });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    const f = this.finish;
    this.finish = null;
    this.tick = null;
    f?.();
    this.scene.traverse((o) => disposeObject(o));
    this.glow.dispose();
    this.dust.dispose();
    this.textures.forEach((t) => t.dispose());
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // ---------- frame loop ----------

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const vh = h * this.renderer.getPixelRatio();
    this.glow.setViewHeight(vh);
    this.dust.setViewHeight(vh);
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.t += dt;
    this.time += dt;

    for (const r of this.rocks) {
      r.mesh.position.y = r.y + Math.sin(this.time * 0.8 + r.phase) * 0.15;
      r.mesh.rotation.y += r.spin * dt;
      r.mesh.rotation.x += r.spin * 0.5 * dt;
    }
    for (const d of this.decals) d.rotation.z += dt * 0.35;

    // Dev-only: window.__battleSeek = seconds jumps the scene forward (used for screenshots).
    const seek = import.meta.env.DEV ? (window as unknown as { __battleSeek?: number }).__battleSeek : undefined;
    const seekTick = this.tick;
    if (seek !== undefined && seekTick) {
      while (this.t < seek) {
        const step = 1 / 60;
        this.t += step;
        if (seekTick(this.t, step)) break;
        this.fx = this.fx.filter((f) => !f(step));
        this.glow.update(step);
        this.dust.update(step);
      }
      (window as unknown as { __battleSeek?: number }).__battleSeek = undefined;
    }
    if (this.tick && this.tick(this.t, dt)) {
      const f = this.finish;
      this.tick = null;
      this.finish = null;
      f?.();
    }
    this.fx = this.fx.filter((f) => !f(dt));
    this.glow.update(dt);
    this.dust.update(dt);

    this.flashMat.opacity = Math.max(0, this.flashMat.opacity - dt * 2.4);
    this.light.intensity *= Math.exp(-dt * 5);
    this.camera.position.copy(this.camPos);
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 7);
    }
    this.camera.lookAt(this.camLook);
    for (const b of this.billboards) b.rotation.y = Math.atan2(this.camera.position.x - b.position.x, this.camera.position.z - b.position.z);
    this.renderer.render(this.scene, this.camera);
  };

  // ---------- helpers ----------

  private reset() {
    this.tick = null;
    this.fx = [];
    this.billboards = [];
    this.decals = [];
    this.glow.clear();
    this.dust.clear();
    this.glow.attractor = null;
    this.dust.attractor = null;
    this.group.traverse((o) => disposeObject(o));
    this.group.clear();
    this.groundMat.opacity = 1;
    this.hemi.intensity = 1.6;
    this.shake = 0;
    this.flashMat.opacity = 0;
    this.camPos.set(0, 4.2, 12);
    this.camLook.set(0, 0.9, 0);
  }

  private tex(c: HTMLCanvasElement) {
    let t = this.textures.get(c);
    if (!t) {
      t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      this.textures.set(c, t);
    }
    return t;
  }

  private actor(s: Sprite, x: number): Actor {
    const mat = new THREE.MeshBasicMaterial({ map: this.tex(s.canvas), transparent: true, depthWrite: false, fog: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(P, P), mat);
    mesh.position.set(x, CY, 0);
    mesh.renderOrder = 3;
    this.group.add(mesh);
    this.billboards.push(mesh);
    return { mesh, mat };
  }

  /** World position of a point given in 45-unit piece-art coordinates. */
  private at(mesh: THREE.Object3D, px: number, py: number) {
    const [u, v] = toUV(px, py);
    mesh.updateMatrixWorld(true);
    return V3((u - 0.5) * P, (0.5 - v) * P, 0).applyMatrix4(mesh.matrixWorld);
  }

  private samplePoint(a: Actor, s: Sprite) {
    const i = Math.floor(Math.random() * s.count) * 5;
    a.mesh.updateMatrixWorld(true);
    return V3((s.samples[i] - 0.5) * P, (0.5 - s.samples[i + 1]) * P, 0).applyMatrix4(a.mesh.matrixWorld);
  }

  private decal(x: number, color: string) {
    const mat = additive(color, { map: this.tex(runeCanvas()), opacity: 0.35 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.02, 0);
    m.renderOrder = 1;
    this.group.add(m);
    this.decals.push(m);
    return m;
  }

  private shockwave(x: number, z: number, color: string, maxR: number, dur = 0.6) {
    const mat = additive(color, { opacity: 0.9 });
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.04, z);
    m.renderOrder = 2;
    this.group.add(m);
    let t = 0;
    this.fx.push((dt) => {
      t += dt;
      const k = clamp01(t / dur);
      m.scale.setScalar(0.15 + easeOut(k) * maxR);
      mat.opacity = 0.9 * (1 - k);
      if (k >= 1) { m.visible = false; return true; }
      return false;
    });
  }

  private burst(p: THREE.Vector3, c: RGB, n: number, speed: number, size = 0.12, ttl = 0.55, gravity = 0) {
    for (let i = 0; i < n; i++) {
      const v = randomDir().multiplyScalar(speed * rand(0.4, 1));
      this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, r: c[0], g: c[1], b: c[2], size: size * rand(0.6, 1.3), ttl: ttl * rand(0.7, 1.2), drag: 2.2, gravity });
    }
  }

  private impact(p: THREE.Vector3, color: string, strength = 1) {
    this.flashMat.color.set(color);
    this.flashMat.opacity = Math.min(0.6, 0.45 * strength);
    this.light.color.set(color);
    this.light.position.set(p.x, p.y + 0.6, p.z + 1.2);
    this.light.intensity = 60 * strength;
    this.shake = Math.max(this.shake, 0.16 * strength);
    this.shockwave(p.x, 0, color, 1.6 + 1.2 * strength);
    this.burst(p, rgb(color), Math.round(50 * strength), 3.2);
    this.burst(p, [1, 1, 1], Math.round(18 * strength), 2, 0.09, 0.35);
  }

  /** Turns an actor's sprite into a cloud of particles and hides the actor. */
  private dustify(
    a: Actor,
    s: Sprite,
    vel: (p: THREE.Vector3) => THREE.Vector3,
    o: { gravity?: number; ttl?: [number, number]; size?: number; drag?: number; tint?: [number, number, number, number]; ember?: number } = {},
  ) {
    a.mesh.updateMatrixWorld(true);
    const m = a.mesh.matrixWorld;
    const stride = Math.max(1, Math.ceil(s.count / 1300));
    const size = (o.size ?? 0.075) * Math.sqrt(stride);
    const [t0, t1] = o.ttl ?? [0.9, 1.3];
    const p = V3();
    for (let i = 0; i < s.count; i += stride) {
      const j = i * 5;
      p.set((s.samples[j] - 0.5) * P, (0.5 - s.samples[j + 1]) * P, 0).applyMatrix4(m);
      let r = s.samples[j + 2], g = s.samples[j + 3], b = s.samples[j + 4];
      if (o.tint) {
        const k = o.tint[3];
        r = r * (1 - k) + o.tint[0] * k; g = g * (1 - k) + o.tint[1] * k; b = b * (1 - k) + o.tint[2] * k;
      }
      const v = vel(p);
      if (o.ember && Math.random() < o.ember) {
        const f = pick(FIRE);
        this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, r: f[0], g: f[1], b: f[2], size: size * 1.1, ttl: rand(t0, t1), gravity: o.gravity ?? 0, drag: o.drag ?? 0.8 });
      } else {
        this.dust.emit({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, r, g, b, size, ttl: rand(t0, t1), gravity: o.gravity ?? 0, drag: o.drag ?? 0.8 });
      }
    }
    a.mesh.visible = false;
  }

  // ---------- capture ----------

  private async capture(s: CaptureScene): Promise<Tick | null> {
    const [aRest, aAtk, vRest] = await Promise.all([
      pieceSprite({ kind: s.attacker, side: s.attackerSide, face: 'right' }),
      pieceSprite({ kind: s.attacker, side: s.attackerSide, attack: true, targets: [[2, 0.05]], face: 'right' }),
      pieceSprite({ kind: s.victim, side: s.victimSide, face: 'left' }),
    ]);
    if (this.disposed) return null;
    this.reset();

    const kind = s.attacker;
    const color = MAGIC[kind];
    const c = rgb(color);
    const A = this.actor(aRest, AX);
    const V = this.actor(vRest, VX);
    if (kind === 'n') V.mat.clippingPlanes = [new THREE.Plane(V3(0, 1, 0), 0)];
    const decA = this.decal(AX, color);
    const decV = this.decal(VX, MAGIC[s.victim]);
    const decAMat = decA.material as THREE.MeshBasicMaterial;
    const TIPS: Record<Kind, [number, number]> = { k: [50, 24], q: [37, 21], b: [48, 23], n: [36, 20], r: [42, 17], p: [40, 28] };
    const tipAt = TIPS[kind];

    let tip = V3();
    let target = V3();
    let spell: Spell | null = null;
    let death: ((lt: number, dt: number) => void) | null = null;
    let impactT = Infinity;
    let charged = false;
    let rested = false;
    let hopT = 0;
    const camStart = V3(0, 4.2, 12), camMid = V3(0, 1.8, 7.6), camEnd = V3(AX * 0.55, 1.45, 6.2);
    const lookMid = V3(0, 0.9, 0), lookEnd = V3(AX * 0.45, 0.95, 0);
    const after = (t: number, a: number, b: number) => (impactT === Infinity ? 0 : seg(t, impactT + a, impactT + b));
    A.mat.opacity = 0;
    V.mat.opacity = 0;

    return (t, dt) => {
      this.camPos.lerpVectors(camStart, camMid, easeInOut(seg(t, 0, 0.95)));
      this.camLook.copy(lookMid);
      const push = easeInOut(after(t, 0.7, 1.75)) * 0.7;
      this.camPos.lerp(camEnd, push);
      this.camLook.lerp(lookEnd, push);

      if (t < 0.62) {
        const sc = Math.max(0.001, backOut(seg(t, 0.05, 0.55)));
        for (const a of [A, V]) {
          a.mesh.scale.setScalar(sc);
          a.mesh.position.y = CY * sc;
          a.mat.opacity = seg(t, 0, 0.3);
        }
        const dk = Math.max(0.001, easeOut(seg(t, 0, 0.6)));
        decA.scale.setScalar(dk);
        decV.scale.setScalar(dk);
      }

      if (!charged && t >= 0.55) {
        charged = true;
        for (const a of [A, V]) { a.mesh.scale.setScalar(1); a.mesh.position.y = CY; a.mat.opacity = 1; }
        A.mat.map = this.tex(aAtk.canvas);
        tip = this.at(A.mesh, tipAt[0], tipAt[1]);
        target = this.at(V.mesh, 22.5, 26);
      }
      decAMat.opacity = 0.35 + 0.5 * seg(t, 0.55, 0.9) * (1 - after(t, 0.4, 1.2));

      if (charged && t < 0.9) {
        const ramp = seg(t, 0.55, 0.9);
        for (let i = 0; i < 3; i++) {
          const d = randomDir().multiplyScalar(rand(0.4, 0.8));
          const p = tip.clone().add(d);
          if (kind === 'n') {
            this.dust.emit({ x: p.x, y: p.y, z: p.z, vx: -d.x * 2.2, vy: -d.y * 2.2, vz: -d.z * 2.2, r: 0.1, g: 0.02, b: 0.14, size: 0.09, ttl: 0.4 });
          } else {
            this.glow.emit({ x: p.x, y: p.y, z: p.z, vx: -d.x * 2.2, vy: -d.y * 2.2, vz: -d.z * 2.2, r: c[0], g: c[1], b: c[2], size: 0.1, ttl: 0.4 });
          }
        }
        const core: RGB = kind === 'n' ? rgb('#ff3b5c') : [1, 1, 1];
        this.glow.emit({ x: tip.x, y: tip.y, z: tip.z, r: core[0], g: core[1], b: core[2], size: 0.05 + 0.25 * ramp, ttl: 0.06 });
      }

      if (!spell && t >= 0.9) {
        spell = this.spell(kind, tip, target, V);
        impactT = 0.9 + spell.impactAt;
      }
      spell?.update(t - 0.9, dt);

      if (!death && t >= impactT) {
        this.impact(target, kind === 'n' ? '#ff3b5c' : color, kind === 'n' ? 0.45 : 1);
        death = this.death(kind, V, vRest, tip, target);
      }
      death?.(t - impactT, dt);

      if (!rested && impactT < Infinity && t >= impactT + 0.85) {
        rested = true;
        hopT = t;
        A.mat.map = this.tex(aRest.canvas);
      }
      if (rested) A.mesh.position.y = CY + Math.sin(Math.PI * seg(t, hopT, hopT + 0.4)) * 0.22;

      return impactT < Infinity && t >= impactT + 1.75;
    };
  }

  private spell(kind: Kind, tip: THREE.Vector3, tgt: THREE.Vector3, V: Actor): Spell {
    const dir = tgt.clone().sub(tip).normalize();
    const u1 = V3(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
    const u2 = dir.clone().cross(u1).normalize();
    const c = rgb(MAGIC[kind]);

    switch (kind) {
      case 'q': {
        const dur = 0.75;
        return {
          impactAt: dur,
          update: (lt) => {
            if (lt > dur) return;
            const s = easeInOut(clamp01(lt / dur));
            const head = tip.clone().lerp(tgt, s);
            const r = 0.08 + 0.3 * Math.sin(Math.PI * s);
            for (let k = 0; k < 2; k++) {
              const ph = s * Math.PI * 6 + k * Math.PI;
              const p = head.clone().addScaledVector(u1, Math.cos(ph) * r).addScaledVector(u2, Math.sin(ph) * r);
              for (let i = 0; i < 3; i++) {
                this.glow.emit({
                  x: p.x, y: p.y, z: p.z, vx: rand(-0.2, 0.2), vy: rand(-0.2, 0.2), vz: rand(-0.2, 0.2),
                  r: i ? c[0] : 1, g: i ? c[1] : 1, b: i ? c[2] : 1, size: i ? 0.16 : 0.08, ttl: 0.5,
                });
              }
            }
            this.glow.emit({ x: head.x, y: head.y, z: head.z, r: 0.85, g: 0.95, b: 1, size: 0.3, ttl: 0.08 });
          },
        };
      }

      case 'k': {
        const ang = Math.atan2(dir.y, dir.x);
        const chev = [0, 1, 2, 3].map(() => {
          const m = new THREE.Mesh(new THREE.ShapeGeometry(chevronGeometry()), additive('#ffd166', { opacity: 0 }));
          m.rotation.z = ang;
          m.renderOrder = 6;
          m.visible = false;
          this.group.add(m);
          return m;
        });
        const flight = 0.42, gap = 0.14;
        const landed = [false, false, false, false];
        return {
          impactAt: flight + gap * 3,
          update: (lt) => {
            chev.forEach((m, i) => {
              const k = (lt - i * gap) / flight;
              if (k < 0 || landed[i]) return;
              if (k >= 1) {
                landed[i] = true;
                m.visible = false;
                this.burst(tgt, c, 14, 2.6, 0.1, 0.4);
                this.shake = Math.max(this.shake, 0.05);
                return;
              }
              m.visible = true;
              m.position.copy(tip).lerp(tgt, easeIn(k) * 0.6 + k * 0.4);
              m.scale.setScalar(0.45 + 0.45 * k);
              (m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 5);
              this.glow.emit({ x: m.position.x, y: m.position.y, z: m.position.z, vx: -dir.x * 0.6, vy: rand(-0.3, 0.3), r: c[0], g: c[1], b: c[2], size: 0.13, ttl: 0.28 });
            });
          },
        };
      }

      case 'b': {
        const glowMat = additive('#c792ff', { opacity: 0.55 });
        const coreMat = additive('#f6efff', { opacity: 1 });
        const meshes: THREE.Mesh[] = [];
        const clear = () => {
          for (const m of meshes) { m.geometry.dispose(); this.group.remove(m); }
          meshes.length = 0;
        };
        let next = 0;
        let ended = false;
        const build = () => {
          clear();
          const main = bolt(tip, tgt, u1, u2, 9, 0.28);
          const bs = main[2 + Math.floor(Math.random() * 5)];
          const bend = bs.clone().addScaledVector(dir, rand(0.5, 1)).addScaledVector(u1, rand(-0.8, 0.8)).addScaledVector(u2, rand(-0.5, 0.5));
          [main, bolt(bs, bend, u1, u2, 4, 0.15)].forEach((pp, idx) => {
            const path = new THREE.CurvePath<THREE.Vector3>();
            for (let i = 0; i < pp.length - 1; i++) path.add(new THREE.LineCurve3(pp[i], pp[i + 1]));
            const w = idx ? 0.5 : 1;
            for (const [mat, rad] of [[glowMat, 0.085 * w], [coreMat, 0.026 * w]] as const) {
              const m = new THREE.Mesh(new THREE.TubeGeometry(path, (pp.length - 1) * 4, rad, 5, false), mat);
              m.renderOrder = 6;
              this.group.add(m);
              meshes.push(m);
            }
          });
          for (let i = 0; i < 6; i++) {
            const v = randomDir().multiplyScalar(rand(1, 2.5));
            this.glow.emit({ x: tgt.x, y: tgt.y, z: tgt.z, vx: v.x, vy: v.y, vz: v.z, r: c[0], g: c[1], b: c[2], size: 0.09, ttl: 0.3, drag: 2 });
          }
        };
        return {
          impactAt: 0.12,
          update: (lt) => {
            if (ended) return;
            if (lt > 0.8) {
              ended = true;
              clear();
              glowMat.dispose();
              coreMat.dispose();
              return;
            }
            if (lt >= next) { next = lt + 0.05; build(); }
            const f = Math.random();
            glowMat.opacity = 0.35 + 0.4 * f;
            coreMat.opacity = 0.7 + 0.3 * f;
            if (Math.random() < 0.25) {
              this.flashMat.color.set('#c792ff');
              this.flashMat.opacity = Math.max(this.flashMat.opacity, 0.12);
            }
          },
        };
      }

      case 'r': {
        return {
          impactAt: 0.82,
          update: (lt) => {
            if (lt < 0.55) {
              const spread = 0.12 + lt * 0.9;
              for (let i = 0; i < 9; i++) {
                const sp = rand(3.4, 5.2);
                const v = dir.clone().multiplyScalar(sp)
                  .addScaledVector(u1, rand(-1, 1) * spread * sp * 0.25)
                  .addScaledVector(u2, rand(-1, 1) * spread * sp * 0.25);
                const f = pick(FIRE);
                this.glow.emit({ x: tip.x, y: tip.y, z: tip.z, vx: v.x, vy: v.y, vz: v.z, r: f[0], g: f[1], b: f[2], size: 0.1, grow: 0.9, ttl: rand(0.35, 0.6), drag: 1.6, gravity: -1.2 });
              }
              if (Math.random() < 0.5) {
                const v = dir.clone().multiplyScalar(rand(1.5, 2.5));
                this.dust.emit({ x: tip.x, y: tip.y, z: tip.z - 0.05, vx: v.x, vy: v.y + 0.5, vz: v.z, r: 0.14, g: 0.1, b: 0.09, size: 0.16, grow: 0.7, ttl: 0.9, drag: 1, gravity: -0.8 });
              }
            }
            if (lt >= 0.4 && lt < 0.82) {
              const head = tip.clone().lerp(tgt, easeIn(seg(lt, 0.4, 0.82)));
              for (let i = 0; i < 5; i++) {
                const f = pick(FIRE);
                this.glow.emit({
                  x: head.x + rand(-0.08, 0.08), y: head.y + rand(-0.08, 0.08), z: head.z,
                  vx: rand(-0.5, 0.5), vy: rand(0, 0.8), vz: rand(-0.5, 0.5),
                  r: f[0], g: f[1], b: f[2], size: rand(0.18, 0.3), ttl: rand(0.25, 0.45), drag: 2, grow: -0.2,
                });
              }
              this.glow.emit({ x: head.x, y: head.y, z: head.z, r: 1, g: 0.95, b: 0.75, size: 0.45, ttl: 0.05 });
            }
          },
        };
      }

      case 'p': {
        const L = 1.3;
        const mat = additive('#ffffff', { map: this.tex(spearCanvas()), opacity: 0 });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.22), mat);
        m.rotation.z = Math.atan2(dir.y, dir.x);
        m.renderOrder = 6;
        this.group.add(m);
        const start = tip.clone().addScaledVector(dir, 0.55);
        return {
          impactAt: 0.46,
          update: (lt) => {
            if (lt > 0.46) { m.visible = false; return; }
            let head = start;
            if (lt < 0.2) {
              const k = easeOut(lt / 0.2);
              m.scale.set(Math.max(0.01, k), 1, 1);
              mat.opacity = k;
            } else {
              m.scale.set(1, 1, 1);
              mat.opacity = 1;
              head = start.clone().lerp(tgt, easeIn(seg(lt, 0.2, 0.46)));
              if (Math.floor(lt * 45) % 2 === 0) {
                for (let i = 0; i < 3; i++) {
                  const back = head.clone().addScaledVector(dir, -L * rand(0.7, 1.1));
                  this.glow.emit({ x: back.x, y: back.y + rand(-0.03, 0.03), z: back.z, r: 1, g: 1, b: 1, size: 0.08, ttl: 0.25 });
                }
              }
            }
            m.position.copy(head).addScaledVector(dir, -(L * m.scale.x) / 2);
            this.glow.emit({ x: head.x, y: head.y, z: head.z, r: 1, g: 1, b: 1, size: 0.22, ttl: 0.05 });
          },
        };
      }

      default: {
        // Knight: dark magic. No beam: a void opens under the victim and swallows it.
        const crimson = rgb('#ff3b5c');
        const voidMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map: this.tex(voidCanvas()), transparent: true, depthWrite: false, fog: false }));
        voidMesh.rotation.x = -Math.PI / 2;
        voidMesh.position.set(VX, 0.03, 0);
        voidMesh.renderOrder = 2;
        voidMesh.scale.setScalar(0.001);
        const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), additive('#ff3b5c', { map: this.tex(voidRingCanvas()) }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(VX, 0.035, 0);
        ring.renderOrder = 2;
        ring.scale.setScalar(0.001);
        this.group.add(voidMesh, ring);
        let pulsed = false;
        let closed = false;
        return {
          impactAt: 0.6,
          update: (lt, dt) => {
            if (!pulsed) {
              pulsed = true;
              for (let i = 0; i < 40; i++) {
                const v = randomDir().multiplyScalar(rand(0.6, 1.6));
                this.dust.emit({ x: tip.x, y: tip.y, z: tip.z, vx: v.x, vy: v.y, vz: v.z, r: 0.09, g: 0.02, b: 0.13, size: 0.12, ttl: 0.6, drag: 2 });
              }
              this.burst(tip, crimson, 16, 1.6, 0.1, 0.4);
            }
            const open = backOut(seg(lt, 0.15, 0.6)) * (1 - easeIn(seg(lt, 1.6, 1.95)));
            const s = Math.max(0.001, open);
            voidMesh.scale.setScalar(s);
            ring.scale.setScalar(s * 1.05);
            ring.rotation.z += dt * 2.2;

            if (lt > 0.15 && lt < 1.65) {
              this.glow.attractor = { x: VX, y: 0.05, z: 0, pull: 5, swirl: 4 };
              this.dust.attractor = { x: VX, y: -0.2, z: 0, pull: 4, swirl: 3 };
              for (let i = 0; i < 3; i++) {
                const a = rand(0, Math.PI * 2), r = 1.1 * Math.max(0, open) + 0.1;
                this.glow.emit({ x: VX + Math.cos(a) * r, y: rand(0.02, 0.25), z: Math.sin(a) * r, vx: -Math.sin(a) * 1.4, vz: Math.cos(a) * 1.4, r: crimson[0], g: crimson[1], b: crimson[2], size: 0.09, ttl: 0.7 });
              }
              if (Math.random() < 0.6) {
                const a = rand(0, Math.PI * 2), r = 1.2 * Math.max(0, open);
                this.dust.emit({ x: VX + Math.cos(a) * r, y: rand(0.02, 0.4), z: Math.sin(a) * r, vx: -Math.sin(a), vz: Math.cos(a), r: 0.12, g: 0.03, b: 0.16, size: 0.1, ttl: 0.8 });
              }
            } else if (lt >= 1.65) {
              this.glow.attractor = null;
              this.dust.attractor = null;
            }

            if (lt >= 0.6) {
              const k = seg(lt, 0.6, 1.5);
              V.mesh.position.y = CY - easeIn(k) * P * 0.98;
              V.mesh.rotation.z = Math.sin(lt * 26) * 0.07 * (1 - k);
              const d = 1 - 0.75 * k;
              V.mat.color.setRGB(d, d * 0.8, d);
              if (k < 1 && Math.random() < 0.8) {
                this.dust.emit({ x: VX + rand(-0.5, 0.5), y: rand(0.02, 0.3), z: rand(-0.2, 0.2), vy: rand(0, 0.5), r: 0.16, g: 0.05, b: 0.2, size: 0.08, ttl: 0.6 });
              }
            }

            if (!closed && lt >= 1.95) {
              closed = true;
              voidMesh.visible = false;
              ring.visible = false;
              this.shockwave(VX, 0, '#ff3b5c', 2.2, 0.5);
              this.flashMat.color.set('#ff3b5c');
              this.flashMat.opacity = 0.25;
              this.shake = Math.max(this.shake, 0.08);
            }
          },
        };
      }
    }
  }

  /** How the victim dies, by attacker kind. */
  private death(kind: Kind, V: Actor, sprite: Sprite, tip: THREE.Vector3, tgt: THREE.Vector3): (lt: number, dt: number) => void {
    const dir = tgt.clone().sub(tip).normalize();
    switch (kind) {
      case 'q':
        this.dust.attractor = { x: VX + 0.8, y: 1.8, z: 0, pull: 0.6, swirl: 2.2 };
        this.dustify(V, sprite, () => V3(dir.x * 1.4 + rand(-0.4, 0.4), rand(0.5, 1.4), rand(-0.5, 0.5)), { gravity: -0.4, ttl: [1.0, 1.5], drag: 0.5 });
        return () => {};

      case 'k':
        this.dustify(V, sprite, (p) => p.clone().sub(tgt).normalize().multiplyScalar(rand(1.5, 3.4)).add(V3(0, rand(1, 2.4), 0)), { gravity: 7, ttl: [0.9, 1.3], size: 0.09, drag: 0.3 });
        this.burst(tgt, rgb('#ffd166'), 40, 3.5, 0.12, 0.7, 2);
        return () => {};

      case 'b': {
        let done = false;
        return (lt) => {
          if (done) return;
          if (lt < 0.38) {
            if (Math.floor(lt * 22) % 2 === 0) V.mat.color.setRGB(2.2, 1.9, 2.8);
            else V.mat.color.setRGB(0.75, 0.55, 1.1);
            V.mesh.position.x = VX + rand(-0.04, 0.04);
            return;
          }
          done = true;
          V.mat.color.setRGB(1, 1, 1);
          this.dustify(V, sprite, (p) => p.clone().sub(tgt).normalize().multiplyScalar(rand(1.8, 3.6)).add(V3(0, 0.6, 0)), { gravity: 2.2, ttl: [0.7, 1.1], tint: [0.78, 0.57, 1, 0.35] });
          this.burst(tgt, rgb('#c792ff'), 50, 3.4);
        };
      }

      case 'r': {
        let done = false;
        return (lt) => {
          if (done) return;
          if (lt < 0.42) {
            const k = lt / 0.42;
            const hot = k < 0.5 ? k * 2 : 1;
            const char = k < 0.5 ? 0 : (k - 0.5) * 2;
            V.mat.color.setRGB(1 + hot * 0.9 - char * 1.6, 1 - hot * 0.1 - char * 0.85, 1 - hot * 0.6 - char * 0.3);
            for (let i = 0; i < 4; i++) {
              const p = this.samplePoint(V, sprite);
              const f = pick(FIRE);
              this.glow.emit({ x: p.x, y: p.y, z: p.z + 0.02, vx: rand(-0.2, 0.2), vy: rand(0.6, 1.4), r: f[0], g: f[1], b: f[2], size: rand(0.12, 0.22), ttl: rand(0.3, 0.5), grow: 0.2 });
            }
            return;
          }
          done = true;
          this.dustify(V, sprite, () => V3(rand(-0.35, 0.35), rand(0.6, 1.8), rand(-0.3, 0.3)), { gravity: -0.6, ttl: [1.0, 1.5], drag: 0.6, tint: [0.18, 0.12, 0.1, 0.55], ember: 0.3 });
          this.burst(tgt, rgb('#ff8a4c'), 40, 2.8, 0.16, 0.6, -1);
        };
      }

      case 'p':
        this.dustify(V, sprite, () => dir.clone().multiplyScalar(rand(2, 4.5)).add(randomDir().multiplyScalar(0.7)), { gravity: 3, ttl: [0.7, 1.1] });
        for (let i = 0; i < 30; i++) {
          const v = dir.clone().multiplyScalar(rand(2, 5)).add(randomDir().multiplyScalar(0.8));
          this.glow.emit({ x: tgt.x, y: tgt.y, z: tgt.z, vx: v.x, vy: v.y, vz: v.z, r: 1, g: 1, b: 1, size: 0.08, ttl: 0.5, drag: 1.5 });
        }
        return () => {};

      default:
        // The knight's void already swallows the victim.
        return () => {};
    }
  }

  // ---------- promotion ----------

  private async crowning(s: PromoteScene): Promise<Tick | null> {
    const [pawn, piece, crown] = await Promise.all([
      pieceSprite({ kind: 'p', side: s.side, face: 'right' }),
      pieceSprite({ kind: s.to, side: s.side, face: 'right', aura: true }),
      crownSprite(),
    ]);
    if (this.disposed) return null;
    this.reset();

    const gold = rgb('#ffd166');
    const A = this.actor(pawn, 0);
    const dec = this.decal(0, '#ffd166');
    const decMat = dec.material as THREE.MeshBasicMaterial;
    const cm = new THREE.MeshBasicMaterial({ map: this.tex(crown.canvas), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, opacity: 0 });
    const cr = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), cm);
    cr.renderOrder = 4;
    cr.visible = false;
    const pm = additive('#ffd166', { map: this.tex(pillarCanvas()), opacity: 0 });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 9, 32, 1, true), pm);
    pillar.position.set(0, 4.5, 0);
    pillar.renderOrder = 4;
    this.group.add(cr, pillar);

    const camStart = V3(0, 4.2, 12), camEnd = V3(0, 1.6, 7.0);
    this.camPos.copy(camStart);
    A.mat.opacity = 0;
    let head: THREE.Vector3 | null = null;
    let center = V3(0, 0.8, 0);
    let crowned = false;
    let popT = 0;

    return (t) => {
      this.camPos.lerpVectors(camStart, camEnd, easeInOut(seg(t, 0, 1.1)));
      this.camLook.set(0, 1.0, 0);
      if (t < 0.6) {
        const sc = Math.max(0.001, backOut(seg(t, 0.05, 0.55)));
        A.mesh.scale.setScalar(sc);
        A.mesh.position.y = CY * sc;
        A.mat.opacity = seg(t, 0, 0.3);
      }
      dec.scale.setScalar(Math.max(0.001, easeOut(seg(t, 0, 0.6))));

      if (t >= 0.5 && !crowned) {
        if (!head) {
          A.mesh.scale.setScalar(1);
          A.mesh.position.y = CY;
          A.mat.opacity = 1;
          head = this.at(A.mesh, 22.5, 8);
          center = this.at(A.mesh, 22.5, 26);
        }
        const k = seg(t, 0.5, 1.4);
        cr.visible = true;
        cr.position.set(head.x, 5.5 + (head.y + 0.3 - 5.5) * easeOut(k), 0.05);
        cr.rotation.y = (1 - easeOut(k)) * Math.PI * 5;
        cm.opacity = seg(t, 0.5, 0.7);
        for (let i = 0; i < 2; i++) {
          this.glow.emit({ x: cr.position.x + rand(-0.35, 0.35), y: cr.position.y - 0.2, z: rand(-0.1, 0.1), vy: rand(-0.6, -0.2), r: gold[0], g: gold[1], b: gold[2], size: 0.08, ttl: 0.6, gravity: 2 });
        }
        if (k >= 1) {
          crowned = true;
          popT = t;
          cr.visible = false;
          A.mat.map = this.tex(piece.canvas);
          this.impact(center, '#ffd166', 1);
        }
      }

      if (crowned) {
        const k = seg(t, popT, popT + 0.4);
        const sc = 1.3 - 0.3 * backOut(k);
        A.mesh.scale.setScalar(sc);
        A.mesh.position.y = CY * sc;
        pm.opacity = 0.8 * seg(t, popT, popT + 0.08) * (1 - seg(t, popT + 0.2, popT + 1.2));
        decMat.opacity = 0.35 + 0.5 * (1 - seg(t, popT, popT + 1.2));
        if (t < popT + 1.0) {
          for (let i = 0; i < 2; i++) {
            const a = rand(0, Math.PI * 2);
            this.glow.emit({ x: Math.cos(a) * 0.8, y: rand(0, 0.4), z: Math.sin(a) * 0.8, vy: rand(1, 2), r: gold[0], g: gold[1], b: gold[2], size: 0.09, ttl: 0.8 });
          }
        }
      }
      return crowned && t >= popT + 1.45;
    };
  }

  private async resurrect(s: PromoteScene): Promise<Tick | null> {
    const [pawn, queen] = await Promise.all([
      pieceSprite({ kind: 'p', side: s.side, face: 'right' }),
      pieceSprite({ kind: s.to, side: s.side, face: 'right', aura: true }),
    ]);
    if (this.disposed) return null;
    this.reset();
    this.groundMat.opacity = 0.55;
    this.hemi.intensity = 0.7;

    const A = this.actor(pawn, 0);
    const Q = this.actor(queen, 0);
    Q.mesh.visible = false;
    Q.mat.opacity = 0;
    const dec = this.decal(0, '#7fd0ff');
    const decMat = dec.material as THREE.MeshBasicMaterial;

    const pg = new THREE.CylinderGeometry(0.8, 0.8, 9, 32, 1, true);
    pg.translate(0, -4.5, 0);
    const pm = additive('#cfe9ff', { map: this.tex(pillarCanvas()), opacity: 0 });
    const pillar = new THREE.Mesh(pg, pm);
    pillar.position.y = 9.5;
    pillar.scale.y = 0.001;
    pillar.renderOrder = 4;
    this.group.add(pillar);

    // Particles that assemble into the returning queen.
    Q.mesh.updateMatrixWorld(true);
    const stride = Math.max(1, Math.ceil(queen.count / 1500));
    const n = Math.ceil(queen.count / stride);
    const target = new Float32Array(n * 3), start = new Float32Array(n * 3), cur = new Float32Array(n * 3), col = new Float32Array(n * 3), delay = new Float32Array(n);
    const p = V3(), tmp = new THREE.Color();
    for (let i = 0, k = 0; i < queen.count && k < n; i += stride, k++) {
      const j = i * 5;
      p.set((queen.samples[j] - 0.5) * P, (0.5 - queen.samples[j + 1]) * P, 0).applyMatrix4(Q.mesh.matrixWorld);
      target.set([p.x, p.y, p.z], k * 3);
      const st = V3(0, 2.2, 0).add(randomDir().multiplyScalar(rand(1.5, 3.5)));
      start.set([st.x, Math.max(0.1, st.y), st.z], k * 3);
      cur.set([st.x, st.y, st.z], k * 3);
      tmp.setRGB(queen.samples[j + 2], queen.samples[j + 3], queen.samples[j + 4], THREE.SRGBColorSpace);
      col.set([tmp.r, tmp.g, tmp.b], k * 3);
      delay[k] = rand(0, 0.35);
    }
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(cur, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ptsMat = new THREE.PointsMaterial({ size: 0.075 * Math.sqrt(stride), vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const pts = new THREE.Points(geo, ptsMat);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    this.group.add(pts);

    const camStart = V3(0, 4.6, 12.5), camMid = V3(0, 1.7, 7.2), camEnd = V3(0, 1.5, 6.4);
    this.camPos.copy(camStart);
    A.mat.opacity = 0;
    let center = V3(0, 0.8, 0);
    let dissolved = false;
    let rose = false;

    return (t) => {
      this.camPos.lerpVectors(camStart, camMid, easeInOut(seg(t, 0, 1.1)));
      this.camPos.lerp(camEnd, easeInOut(seg(t, 2.4, 3.4)));
      this.camLook.set(0, 1.1, 0);

      if (t < 0.6) {
        const sc = Math.max(0.001, backOut(seg(t, 0.05, 0.55)));
        A.mesh.scale.setScalar(sc);
        A.mesh.position.y = CY * sc;
        A.mat.opacity = seg(t, 0, 0.3);
      }
      dec.scale.setScalar(Math.max(0.001, easeOut(seg(t, 0, 0.6))));

      if (t >= 0.5 && !dissolved) {
        const k = easeOut(seg(t, 0.5, 0.85));
        A.mat.opacity = 1;
        A.mesh.scale.set(1, 1 - 0.14 * k, 1);
        A.mesh.position.y = CY * (1 - 0.14 * k);
        A.mat.color.setScalar(1 + 0.6 * k);
      }
      if (!dissolved && t >= 0.9) {
        dissolved = true;
        center = this.at(A.mesh, 22.5, 26);
        this.dustify(A, pawn, () => V3(rand(-0.25, 0.25), rand(1.0, 2.2), rand(-0.2, 0.2)), { gravity: -1.2, ttl: [0.9, 1.4], drag: 0.4, tint: [0.85, 0.93, 1, 0.4] });
        this.burst(center, rgb('#cfe9ff'), 30, 1.6);
      }

      pillar.scale.y = Math.max(0.001, easeOut(seg(t, 0.85, 1.4)));
      pm.opacity = 0.75 * seg(t, 0.85, 1.0) * (1 - seg(t, 2.6, 3.3));

      if (t >= 1.1) {
        ptsMat.opacity = seg(t, 1.1, 1.4) * (1 - seg(t, 2.45, 2.75));
        for (let i = 0; i < n; i++) {
          const k = easeInOut(seg(t, 1.15 + delay[i], 2.05 + delay[i]));
          const j = i * 3;
          const x = start[j] + (target[j] - start[j]) * k;
          const z = start[j + 2] + (target[j + 2] - start[j + 2]) * k;
          const a = (1 - k) * Math.PI * 1.2;
          cur[j] = x * Math.cos(a) - z * Math.sin(a);
          cur[j + 1] = start[j + 1] + (target[j + 1] - start[j + 1]) * k;
          cur[j + 2] = x * Math.sin(a) + z * Math.cos(a);
        }
        posAttr.needsUpdate = true;
      }

      if (!rose && t >= 2.4) {
        rose = true;
        Q.mesh.visible = true;
        this.impact(center, '#7fd0ff', 1);
      }
      if (rose) Q.mat.opacity = seg(t, 2.4, 2.65);
      decMat.opacity = 0.35 + 0.45 * seg(t, 0.85, 1.4) * (1 - seg(t, 2.6, 3.4));

      return t >= 3.4;
    };
  }
}

function disposeObject(o: THREE.Object3D) {
  const m = o as THREE.Mesh;
  if (m.geometry) m.geometry.dispose();
  const mat = m.material as THREE.Material | THREE.Material[] | undefined;
  if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
}
