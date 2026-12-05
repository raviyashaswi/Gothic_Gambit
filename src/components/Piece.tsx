import { memo, useId } from 'react';
import { MAGIC, type Kind, type Side } from '../game/magic';
import wK from '../assets/pieces/wK.png';
import wQ from '../assets/pieces/wQ.png';
import wB from '../assets/pieces/wB.png';
import wN from '../assets/pieces/wN.png';
import wR from '../assets/pieces/wR.png';
import wP from '../assets/pieces/wP.png';
import bK from '../assets/pieces/bK.png';
import bQ from '../assets/pieces/bQ.png';
import bB from '../assets/pieces/bB.png';
import bN from '../assets/pieces/bN.png';
import bR from '../assets/pieces/bR.png';
import bP from '../assets/pieces/bP.png';

export interface PieceProps {
  kind: Kind;
  side: Side;
  attack?: boolean;
  /** Target offsets in displayed squares: [dx right, dy up]. */
  targets?: Array<[number, number]>;
  face?: 'left' | 'right';
  aura?: boolean;
  inCheck?: boolean;
}

/** Piece art: dark-fantasy busts on chess pedestals (256px PNG, base at the bottom edge). */
export const PIECE_ART: Record<Side, Record<Kind, string>> = {
  w: { k: wK, q: wQ, b: wB, n: wN, r: wR, p: wP },
  b: { k: bK, q: bQ, b: bB, n: bN, r: bR, p: bP },
};

/** Which way the art looks by default. Only the reaper knight is clearly turned. */
const NATURAL: Partial<Record<Kind, 'left' | 'right'>> = { n: 'left' };

function PieceImpl({ kind, side, attack = false, targets = [], face, aura = false, inCheck = false }: PieceProps) {
  const magic = MAGIC[kind];
  const natural = NATURAL[kind];
  const flip = !!(face && natural && face !== natural);
  const dir = targets[0] ? Math.sign(targets[0][0]) : 0;
  const lean = attack ? (dir === 0 ? 0 : dir * 6) : 0;
  const auraColor = inCheck ? '#ff4d4d' : kind === 'n' ? '#3b1050' : magic;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const art = PIECE_ART[side][kind];
  const rim = side === 'w'
    ? 'drop-shadow(0 0 0.5px rgba(255,255,255,0.95)) drop-shadow(0 0 1.6px rgba(255,248,225,0.35))'
    : 'drop-shadow(0 0 0.6px rgba(214,222,240,0.95)) drop-shadow(0 0 1.8px rgba(170,185,215,0.45))';

  return (
    <svg viewBox="0 0 45 45" className="piece-svg" style={{ overflow: 'visible' }} aria-hidden="true">
      {(aura || inCheck || attack) && (
        <g className={inCheck ? 'aura check' : 'aura'}>
          <circle cx="22.5" cy="24" r="21" fill={auraColor} opacity={0.3} />
          <circle cx="22.5" cy="24" r="14" fill={inCheck ? auraColor : magic} opacity={0.25} />
        </g>
      )}
      <defs>
        <radialGradient id={`cs-${uid}`}>
          <stop offset="0" stopColor="#000" stopOpacity="0.45" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* contact shadow grounds the pedestal on the square */}
      <ellipse cx="22.5" cy="40.2" rx="10.5" ry="1.9" fill={`url(#cs-${uid})`} />
      <g transform={lean ? `rotate(${lean} 22.5 40)` : undefined} style={{ transition: 'transform 0.25s ease' }}>
        <g transform={flip ? 'translate(45 0) scale(-1 1)' : undefined}>
          {/* Inset so the pedestal sits just above the square edge (base at y≈40 of 45) and the tallest piece clears the top. */}
          <image href={art} x={3} y={1.5} width={39} height={39} preserveAspectRatio="xMidYMax meet" style={{ filter: `${rim} contrast(1.06)` }} />
        </g>
      </g>
    </svg>
  );
}

export const Piece = memo(PieceImpl);
