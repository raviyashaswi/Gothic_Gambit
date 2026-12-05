export type Kind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Side = 'w' | 'b';

/** Each piece type casts its own colour of magic. The knight uses dark magic. */
export const MAGIC: Record<Kind, string> = {
  q: '#7fd0ff', // arcane blue
  k: '#ffd166', // royal gold
  b: '#c792ff', // violet lightning
  r: '#ff8a4c', // fire
  n: '#ff3b5c', // dark magic, crimson core
  p: '#ffffff', // light
};

export const SPELL_NAME: Record<Kind, string> = {
  q: 'Arcane helix',
  k: 'Royal decree',
  b: 'Violet lightning',
  r: 'Fire breath',
  n: 'Dark void',
  p: 'Light spear',
};

export interface Beam {
  kind: Kind;
  color: string;
  d: string;
  d2: string;
  ex: number;
  ey: number;
}

export interface Rune {
  kind: Kind;
  color: string;
  cx: number;
  cy: number;
  d: string;
}

const r2 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Builds the spell drawn from a piece to one target.
 * Coordinates are in board squares as displayed: x to the right, y downward,
 * (0,0) is the top-left corner of the board.
 */
export function spell(kind: Kind, fx: number, fy: number, tx: number, ty: number): { beam: Beam | null; rune: Rune } {
  const color = MAGIC[kind];
  const x1 = fx + 0.5, y1 = fy + 0.5, x2 = tx + 0.5, y2 = ty + 0.5;
  const L = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / L, uy = (y2 - y1) / L, px = -uy, py = ux;
  const sx = x1 + ux * 0.3, sy = y1 + uy * 0.3, ex = x2 - ux * 0.4, ey = y2 - uy * 0.4;
  const len = Math.hypot(ex - sx, ey - sy);
  const pt = (t: number, off: number) =>
    `${r2(sx + (ex - sx) * t + px * off)} ${r2(sy + (ey - sy) * t + py * off)}`;

  const poly = (sides: number, rad: number, rotDeg: number) => {
    let s = '';
    for (let i = 0; i < sides; i++) {
      const a = ((rotDeg + (i * 360) / sides) * Math.PI) / 180;
      s += `${i ? ' L' : 'M'}${r2(x2 + Math.cos(a) * rad)} ${r2(y2 + Math.sin(a) * rad)}`;
    }
    return s + ' Z';
  };
  const star = () => {
    let s = '';
    for (let i = 0; i < 16; i++) {
      const a = ((-90 + i * 22.5) * Math.PI) / 180, rad = i % 2 ? 0.3 : 0.45;
      s += `${i ? ' L' : 'M'}${r2(x2 + Math.cos(a) * rad)} ${r2(y2 + Math.sin(a) * rad)}`;
    }
    return s + ' Z';
  };
  const runeShape: Record<Kind, () => string> = {
    q: star,
    k: () => poly(12, 0.42, 0),
    b: () => poly(6, 0.43, 0),
    r: () => poly(4, 0.42, 45),
    n: () => '',
    p: () => poly(20, 0.36, 0),
  };
  const rune: Rune = { kind, color, cx: x2, cy: y2, d: runeShape[kind]() };

  // Dark magic: no beam. A void opens under the target instead.
  if (kind === 'n') return { beam: null, rune };

  const beam: Beam = { kind, color, d: '', d2: '', ex: r2(ex), ey: r2(ey) };
  if (kind === 'q') {
    const n = Math.max(14, Math.round(len * 16)), cyc = Math.max(1.5, len * 1.6);
    let a = '', c = '';
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const o = 0.11 * Math.sin(t * Math.PI * 2 * cyc) * Math.min(1, t * 6, (1 - t) * 6);
      a += `${i ? ' L' : 'M'}${pt(t, o)}`;
      c += `${i ? ' L' : 'M'}${pt(t, -o)}`;
    }
    beam.d = a;
    beam.d2 = c;
  } else if (kind === 'b') {
    const n = Math.max(4, Math.round(len * 6));
    let a = `M${pt(0, 0)}`;
    for (let i = 1; i < n; i++) a += ` L${pt(i / n, (i % 2 ? 1 : -1) * 0.13)}`;
    beam.d = a + ` L${pt(1, 0)}`;
  } else if (kind === 'k') {
    const n = Math.max(2, Math.floor(len / 0.16));
    let a = '';
    for (let i = 0; i <= n; i++) {
      const t = i / n, cx = sx + (ex - sx) * t, cy = sy + (ey - sy) * t;
      a += `M${r2(cx - ux * 0.08 + px * 0.1)} ${r2(cy - uy * 0.08 + py * 0.1)} L${r2(cx)} ${r2(cy)} L${r2(cx - ux * 0.08 - px * 0.1)} ${r2(cy - uy * 0.08 - py * 0.1)} `;
    }
    beam.d = a;
    beam.d2 = `M${pt(0, 0)} L${pt(1, 0)}`;
  } else if (kind === 'r') {
    beam.d = `M${pt(0, 0.03)} L${pt(1, 0.15)} L${pt(1, -0.15)} L${pt(0, -0.03)} Z`;
    beam.d2 = `M${pt(0, 0)} L${pt(1, 0)}`;
  } else {
    beam.d = `M${pt(0, 0)} L${pt(1, 0)}`;
  }
  return { beam, rune };
}
