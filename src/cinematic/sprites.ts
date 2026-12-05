import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Piece, PIECE_ART, type PieceProps } from '../components/Piece';

/** Texture size in pixels. */
export const TEX = 512;
/** Padding around the 45x45 piece art so the aura and lean are not clipped. */
const PAD = 12;
const VB = 45 + PAD * 2;
/** Where the piece's base sits, as a fraction of the texture height from the top. */
export const BASE_FRAC = (40 + PAD) / VB;
/** Converts piece-art coordinates (0..45) to texture fractions (0..1). */
export const toUV = (x: number, y: number) => [(x + PAD) / VB, (y + PAD) / VB] as const;

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Opaque pixel samples: u, v, r, g, b repeated. Used to turn the piece into dust. */
  samples: Float32Array;
  count: number;
}

const cache = new Map<string, Promise<Sprite>>();

export function pieceSprite(p: PieceProps): Promise<Sprite> {
  const key = JSON.stringify(p);
  let hit = cache.get(key);
  if (!hit) {
    hit = inlineArt(PIECE_ART[p.side][p.kind]).then((data) => {
      let svg = renderToStaticMarkup(createElement(Piece, p));
      svg = svg
        .replace(/href="[^"]*"/g, `href="${data}"`)
        .replace('<svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${TEX}" height="${TEX}"`)
        .replace('viewBox="0 0 45 45"', `viewBox="${-PAD} ${-PAD} ${VB} ${VB}"`);
      return svgSprite(svg);
    });
    cache.set(key, hit);
  }
  return hit;
}

/** SVG drawn as an image cannot fetch other files, so piece art is embedded as a data URL. */
const artCache = new Map<string, Promise<string>>();
function inlineArt(url: string): Promise<string> {
  let hit = artCache.get(url);
  if (!hit) {
    hit = fetch(url)
      .then((r) => r.blob())
      .then((b) => new Promise<string>((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result as string);
        fr.onerror = rej;
        fr.readAsDataURL(b);
      }))
      .catch(() => url);
    artCache.set(url, hit);
  }
  return hit;
}

let crown: Promise<Sprite> | null = null;
export function crownSprite(): Promise<Sprite> {
  crown ??= svgSprite(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TEX}" height="${TEX}" viewBox="14.5 3 16 16">` +
      `<path d="M16.2 14.6 L16.7 8 L19.6 11 L22.5 6.2 L25.4 11 L28.3 8 L28.8 14.6 Z" fill="#f2c14e" stroke="#7a5310" stroke-width="0.5" stroke-linejoin="round"/>` +
      `<rect x="16.2" y="13.6" width="12.6" height="1.6" rx="0.6" fill="#ffd166" stroke="#7a5310" stroke-width="0.4"/>` +
      `<circle cx="22.5" cy="11.9" r="1.1" fill="#7fd0ff" stroke="#1c2533" stroke-width="0.35"/>` +
      `<circle cx="19.3" cy="12.6" r="0.6" fill="#ff3b5c"/><circle cx="25.7" cy="12.6" r="0.6" fill="#ff3b5c"/>` +
      `</svg>`,
  );
  return crown;
}

async function svgSprite(svg: string): Promise<Sprite> {
  const img = new Image();
  await new Promise<void>((res) => {
    img.onload = () => res();
    img.onerror = () => res();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEX;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, TEX, TEX);

  const out: number[] = [];
  const step = 7;
  try {
    const d = ctx.getImageData(0, 0, TEX, TEX).data;
    for (let y = 0; y < TEX; y += step) {
      for (let x = 0; x < TEX; x += step) {
        const i = (y * TEX + x) * 4;
        if (d[i + 3] > 180) out.push(x / TEX, y / TEX, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
      }
    }
  } catch {
    // Some browsers block reading SVG pixels: fall back to a body-shaped cloud.
    for (let i = 0; i < 900; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
      out.push(0.5 + Math.cos(a) * r * 0.2, 0.55 + Math.sin(a) * r * 0.24, 0.8, 0.85, 0.95);
    }
  }
  return { canvas, samples: new Float32Array(out), count: out.length / 5 };
}
