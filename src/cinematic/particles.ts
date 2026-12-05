import * as THREE from 'three';

export interface Emit {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  r: number; g: number; b: number;
  size: number;
  ttl: number;
  /** Size change per second. */
  grow?: number;
  /** Downward acceleration (negative floats upward). */
  gravity?: number;
  /** Velocity damping per second (0..1). */
  drag?: number;
}

export interface Attractor { x: number; y: number; z: number; pull: number; swirl: number }

/** A pool of soft round particles. Additive pools glow; normal pools are solid dust or smoke. */
export class Particles {
  readonly points: THREE.Points;
  attractor: Attractor | null = null;
  private readonly max: number;
  private next = 0;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly ttl: Float32Array;
  private readonly grow: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private readonly mat: THREE.ShaderMaterial;
  private readonly geo: THREE.BufferGeometry;

  constructor(max: number, additive: boolean) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.ttl = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('palpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));

    this.mat = new THREE.ShaderMaterial({
      uniforms: { uViewH: { value: 800 } },
      vertexShader: `
        attribute float psize; attribute float palpha; attribute vec3 pcolor;
        uniform float uViewH;
        varying vec3 vC; varying float vA;
        void main() {
          vC = pcolor; vA = palpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = palpha <= 0.0 ? 0.0 : psize * projectionMatrix[1][1] * uViewH * 0.5 / max(0.05, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: additive
        ? `varying vec3 vC; varying float vA;
           void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC, a * a * vA); }`
        : `varying vec3 vC; varying float vA;
           void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = 1.0 - smoothstep(0.32, 0.5, d); gl_FragColor = vec4(vC, a * vA); }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
  }

  setViewHeight(px: number) {
    this.mat.uniforms.uViewH.value = px;
  }

  emit(e: Emit) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const j = i * 3;
    this.pos[j] = e.x; this.pos[j + 1] = e.y; this.pos[j + 2] = e.z;
    this.vel[j] = e.vx ?? 0; this.vel[j + 1] = e.vy ?? 0; this.vel[j + 2] = e.vz ?? 0;
    this.col[j] = e.r; this.col[j + 1] = e.g; this.col[j + 2] = e.b;
    this.size[i] = e.size;
    this.life[i] = 0;
    this.ttl[i] = e.ttl;
    this.grow[i] = e.grow ?? 0;
    this.grav[i] = e.gravity ?? 0;
    this.drag[i] = e.drag ?? 0;
    this.alpha[i] = 1;
  }

  clear() {
    this.alpha.fill(0);
    this.ttl.fill(0);
  }

  update(dt: number) {
    const a = this.attractor;
    for (let i = 0; i < this.max; i++) {
      if (this.ttl[i] <= 0) continue;
      this.life[i] += dt;
      const k = this.life[i] / this.ttl[i];
      if (k >= 1) { this.ttl[i] = 0; this.alpha[i] = 0; continue; }
      const j = i * 3;
      if (a) {
        const dx = a.x - this.pos[j], dy = a.y - this.pos[j + 1], dz = a.z - this.pos[j + 2];
        const d = Math.hypot(dx, dy, dz) + 0.05;
        this.vel[j] += (dx / d) * a.pull * dt + (-dz / d) * a.swirl * dt;
        this.vel[j + 1] += (dy / d) * a.pull * dt;
        this.vel[j + 2] += (dz / d) * a.pull * dt + (dx / d) * a.swirl * dt;
      }
      this.vel[j + 1] -= this.grav[i] * dt;
      const damp = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[j] *= damp; this.vel[j + 1] *= damp; this.vel[j + 2] *= damp;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      this.size[i] = Math.max(0, this.size[i] + this.grow[i] * dt);
      this.alpha[i] = k < 0.1 ? 1 : 1 - (k - 0.1) / 0.9;
    }
    for (const name of ['position', 'pcolor', 'psize', 'palpha']) this.geo.getAttribute(name).needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
