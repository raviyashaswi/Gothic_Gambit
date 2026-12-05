import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square, type Move } from 'chess.js';
import { Piece } from './Piece';
import { MAGIC, spell, type Kind, type Side, type Beam, type Rune } from '../game/magic';

export type Effects = 'cinematic' | 'board' | 'off';

export interface Casting {
  from: Square;
  to: Square;
  /** Square of the piece being captured (differs from `to` for en passant). */
  victim: Square;
  kind: Kind;
  side: Side;
  durationMs: number;
}

interface BoardProps {
  fen: string;
  orientation: Side;
  /** Which colours the local player may move right now. */
  movable: Side[];
  onMove: (from: Square, to: Square) => void;
  casting: Casting | null;
  showMoveRunes: boolean;
  locked: boolean;
}

const FILES = 'abcdefgh';

function toXY(sq: Square, orientation: Side) {
  const f = FILES.indexOf(sq[0]);
  const r = Number(sq[1]);
  return orientation === 'w' ? { x: f, y: 8 - r } : { x: 7 - f, y: r - 1 };
}
function fromXY(x: number, y: number, orientation: Side): Square {
  const f = orientation === 'w' ? x : 7 - x;
  const r = orientation === 'w' ? 8 - y : y + 1;
  return `${FILES[f]}${r}` as Square;
}

type Tracked = { id: number; sq: Square; type: Kind; color: Side };
interface Tracking { fen: string; list: Tracked[]; next: number; moved: Array<{ id: number; from: Square; to: Square; type: Kind; color: Side }>; spawned: Set<number> }

const sqDist = (a: Square, b: Square) => Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(Number(a[1]) - Number(b[1]));
const NO_TARGETS: Array<[number, number]> = [];

/** Gives every piece a lasting id so it can glide from square to square instead of jumping. */
function track(prev: Tracking | null, fen: string, game: Chess): Tracking {
  const now: Array<Omit<Tracked, 'id'>> = [];
  for (const row of game.board()) for (const p of row) if (p) now.push({ sq: p.square, type: p.type as Kind, color: p.color });
  let next = prev?.next ?? 1;
  const old = prev?.list ?? [];
  const used = new Set<number>();
  const out: Array<Tracked | null> = now.map(() => null);
  const moved: Tracking['moved'] = [];
  const spawned = new Set<number>();
  now.forEach((n, i) => {
    const m = old.find((o) => !used.has(o.id) && o.sq === n.sq && o.type === n.type && o.color === n.color);
    if (m) { used.add(m.id); out[i] = { ...n, id: m.id }; }
  });
  // Moved pieces: same piece type first, then any piece of that colour (promotion).
  for (const sameType of [true, false]) {
    now.forEach((n, i) => {
      if (out[i]) return;
      let best: Tracked | null = null;
      for (const o of old) {
        if (used.has(o.id) || o.color !== n.color || (sameType && o.type !== n.type)) continue;
        if (!best || sqDist(o.sq, n.sq) < sqDist(best.sq, n.sq)) best = o;
      }
      if (best) {
        used.add(best.id);
        out[i] = { ...n, id: best.id };
        moved.push({ id: best.id, from: best.sq, to: n.sq, type: n.type, color: n.color });
      }
    });
  }
  now.forEach((n, i) => {
    if (out[i]) return;
    out[i] = { ...n, id: next++ };
    if (prev) spawned.add(next - 1);
  });
  return { fen, list: out as Tracked[], next, moved, spawned };
}

/** Rook's start and end squares for a castling move. */
function castleRook(m: Move): { from: Square; to: Square } | null {
  if (!m.flags.includes('k') && !m.flags.includes('q')) return null;
  const r = m.from[1];
  return m.flags.includes('k') ? { from: `h${r}` as Square, to: `f${r}` as Square } : { from: `a${r}` as Square, to: `d${r}` as Square };
}

const EP_COLOR = '#e0566b';
const CASTLE_COLOR = '#c2b08a';

type Hint =
  | { type: 'move'; x: number; y: number; color: string; key: string }
  | { type: 'ep'; x: number; y: number; color: string; key: string; vx: number; vy: number }
  | { type: 'castle'; x: number; y: number; color: string; key: string; rx: number; ry: number; rtx: number; rty: number };

function captureSquare(m: Move): Square {
  if (m.flags.includes('e')) return `${m.to[0]}${m.from[1]}` as Square;
  return m.to as Square;
}

/** A small shining dot in the moving piece's spell colour: soft pulsing halo, coloured core with a thin dark rim, bright glint. */
function Dot({ cx, cy, color }: { cx: number; cy: number; color: string }) {
  return (
    <g className="dot">
      <circle className="dot-halo" cx={cx} cy={cy} r={0.12} fill={`url(#dotGlow-${color.slice(1)})`} />
      <circle cx={cx} cy={cy} r={0.045} fill={color} stroke="#0b0e14" strokeOpacity={0.5} strokeWidth={0.014} />
      <circle cx={cx - 0.014} cy={cy - 0.014} r={0.015} fill="#fff" opacity={0.9} />
    </g>
  );
}

const DOT_COLORS = Array.from(new Set([EP_COLOR, CASTLE_COLOR, ...Object.values(MAGIC)]));

function HintMark({ h }: { h: Hint }) {
  const cx = h.x + 0.5, cy = h.y + 0.5;
  if (h.type === 'move') return <g className="hint"><Dot cx={cx} cy={cy} color={h.color} /></g>;
  if (h.type === 'ep') {
    // Land on the empty square, strike the pawn that just passed beside it.
    const vx = h.vx + 0.5, vy = h.vy + 0.66;
    const mx = (cx + vx) / 2, my = Math.min(cy, vy) - 0.35;
    return (
      <g className="hint hint-ep">
        <Dot cx={cx} cy={cy} color={h.color} />
        <path d={`M${cx} ${cy - 0.07} Q${mx} ${my} ${vx} ${vy - 0.08}`} fill="none" stroke="#070b18" strokeOpacity={0.5} strokeWidth={0.06} />
        <path className="hint-link" d={`M${cx} ${cy - 0.07} Q${mx} ${my} ${vx} ${vy - 0.08}`} fill="none" stroke={h.color} strokeWidth={0.03} strokeDasharray="0.08 0.06" />
        <g transform={`translate(${vx} ${vy}) scale(1 0.38)`}>
          <circle r={0.34} fill={h.color} fillOpacity={0.18} stroke={h.color} strokeWidth={0.04} />
        </g>
        <text x={cx} y={h.y + 0.3} textAnchor="middle" className="hint-tag" fill={h.color}>en passant</text>
      </g>
    );
  }
  // Castling: the king lands here, the rook hops over to its far side.
  const rx = h.rx + 0.5, ry = h.ry + 0.83, tx = h.rtx + 0.5, ty = h.rty + 0.83;
  const end = ty - 0.3;
  const arc = `M${rx} ${ry - 0.15} Q${(rx + tx) / 2} ${ry - 0.85} ${tx} ${end}`;
  return (
    <g className="hint hint-castle">
      <Dot cx={cx} cy={cy} color={h.color} />
      <g transform={`translate(${rx} ${ry}) scale(1 0.38)`}>
        <circle r={0.36} fill="none" stroke={h.color} strokeWidth={0.035} className="castle-rook" />
      </g>
      <path d={arc} fill="none" stroke="#070b18" strokeOpacity={0.5} strokeWidth={0.06} />
      <path className="hint-link" d={arc} fill="none" stroke={h.color} strokeWidth={0.03} strokeDasharray="0.08 0.06" />
      <path d={`M${tx} ${end} l${rx > tx ? 0.05 : -0.05} -0.14 M${tx} ${end} l${rx > tx ? 0.14 : -0.14} -0.03`} stroke="#070b18" strokeOpacity={0.5} strokeWidth={0.07} strokeLinecap="round" />
      <path d={`M${tx} ${end} l${rx > tx ? 0.05 : -0.05} -0.14 M${tx} ${end} l${rx > tx ? 0.14 : -0.14} -0.03`} stroke={h.color} strokeWidth={0.035} strokeLinecap="round" />
      <text x={cx} y={h.y + 0.3} textAnchor="middle" className="hint-tag" fill={h.color}>castle</text>
    </g>
  );
}

export function Board({ fen, orientation, movable, onMove, casting, showMoveRunes, locked }: BoardProps) {
  const game = useMemo(() => new Chess(fen), [fen]);
  const [selected, setSelected] = useState<Square | null>(null);
  const [drag, setDrag] = useState<{ sq: Square; left: number; top: number } | null>(null);
  const [dropTo, setDropTo] = useState<Square | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const dragElRef = useRef<HTMLDivElement>(null);
  const dragOffset = useRef({ x: 0, y: 0 });
  const trackRef = useRef<Tracking | null>(null);

  if (trackRef.current?.fen !== fen) trackRef.current = track(trackRef.current, fen, game);
  const tracking = trackRef.current;

  useEffect(() => { setSelected(null); setDrag(null); setDropTo(null); }, [fen]);
  useEffect(() => { if (locked) { setSelected(null); setDrag(null); } }, [locked]);

  const legal = useMemo(() => (selected ? game.moves({ square: selected, verbose: true }) : []), [game, selected]);
  const legalTo = useMemo(() => new Set(legal.map((m) => m.to)), [legal]);
  /** Lets the player castle by tapping the rook as well as the king's landing square. */
  const castleByRook = useMemo(() => {
    const map = new Map<Square, Square>();
    for (const m of legal) { const r = castleRook(m); if (r) map.set(r.from, m.to as Square); }
    return map;
  }, [legal]);

  const turn = game.turn();
  const canMove = (sq: Square) => {
    const p = game.get(sq);
    return !!p && !locked && p.color === turn && movable.includes(p.color);
  };

  // Which piece is attacking, and at what.
  const attacker = casting
    ? { sq: casting.from, targets: [casting.victim] as Square[] }
    : selected
      ? { sq: selected, targets: Array.from(new Set(legal.filter((m) => m.captured).map(captureSquare))) }
      : null;

  const inCheckSq = useMemo(() => {
    if (!game.inCheck()) return null;
    for (const row of game.board()) for (const p of row) if (p && p.type === 'k' && p.color === game.turn()) return p.square;
    return null;
  }, [game]);

  const fx = useMemo(() => {
    const beams: Beam[] = [];
    const runes: Rune[] = [];
    if (!attacker || attacker.targets.length === 0) return { beams, runes };
    const piece = game.get(attacker.sq);
    const kind = (casting?.kind ?? piece?.type) as Kind;
    if (!kind) return { beams, runes };
    const a = toXY(attacker.sq, orientation);
    for (const t of attacker.targets) {
      const b = toXY(t, orientation);
      const s = spell(kind, a.x, a.y, b.x, b.y);
      if (s.beam) beams.push(s.beam);
      runes.push(s.rune);
    }
    return { beams, runes };
  }, [attacker?.sq, attacker?.targets.join(','), orientation, game, casting]);

  const hints = useMemo<Hint[]>(() => {
    if (!selected || !showMoveRunes) return [];
    const p = game.get(selected);
    if (!p) return [];
    const color = MAGIC[p.type as Kind];
    const out: Hint[] = [];
    const seen = new Set<string>();
    for (const m of legal) {
      if (seen.has(m.to)) continue;
      const { x, y } = toXY(m.to as Square, orientation);
      const rook = castleRook(m);
      if (m.flags.includes('e')) {
        const v = toXY(captureSquare(m), orientation);
        out.push({ type: 'ep', x, y, color: EP_COLOR, key: m.to, vx: v.x, vy: v.y });
      } else if (rook) {
        const a = toXY(rook.from, orientation), b = toXY(rook.to, orientation);
        out.push({ type: 'castle', x, y, color: CASTLE_COLOR, key: m.to, rx: a.x, ry: a.y, rtx: b.x, rty: b.y });
      } else if (!m.captured) {
        out.push({ type: 'move', x, y, color, key: m.to });
      } else continue;
      seen.add(m.to);
    }
    return out;
  }, [legal, selected, showMoveRunes, orientation, game]);

  const squareAt = (clientX: number, clientY: number): Square | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return fromXY(x, y, orientation);
  };

  const tryMove = (to: Square, dropped = false) => {
    if (selected && !legalTo.has(to) && castleByRook.has(to)) to = castleByRook.get(to)!;
    if (selected && legalTo.has(to)) {
      // A dropped piece is already under the pointer: land it in place instead of sliding.
      if (dropped && !legal.some((m) => m.to === to && (m.captured || castleRook(m)))) setDropTo(to);
      onMove(selected, to);
      setSelected(null);
      return true;
    }
    return false;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (locked) return;
    const sq = squareAt(e.clientX, e.clientY);
    if (!sq) return;
    if (selected && sq !== selected && tryMove(sq)) return;
    if (canMove(sq)) {
      setSelected(sq);
      const rect = boardRef.current!.getBoundingClientRect();
      dragOffset.current = { x: rect.left + rect.width / 16, y: rect.top + rect.height / 16 };
      setDrag({ sq, left: e.clientX - dragOffset.current.x, top: e.clientY - dragOffset.current.y });
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } else {
      setSelected(null);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    // Move the floating piece directly so dragging never re-renders the board.
    const el = dragElRef.current;
    if (drag && el) {
      el.style.left = `${e.clientX - dragOffset.current.x}px`;
      el.style.top = `${e.clientY - dragOffset.current.y}px`;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const sq = squareAt(e.clientX, e.clientY);
    setDrag(null);
    if (sq && sq !== drag.sq) tryMove(sq, true);
  };

  const squares = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const sq = fromXY(x, y, orientation);
      const light = (x + y) % 2 === 0;
      squares.push(
        <div key={sq} className={`sq ${light ? 'light' : 'dark'}`} style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}>
          {x === 0 && <span className="coord rank">{sq[1]}</span>}
          {y === 7 && <span className="coord file">{sq[0]}</span>}
        </div>,
      );
    }
  }

  const movedIds = new Set(tracking.moved.map((m) => m.id));
  const pieces = [];
  {
    for (const tp of tracking.list) {
      const p = { square: tp.sq, type: tp.type, color: tp.color };
      const { x, y } = toXY(p.square, orientation);
      const isAttacker = attacker?.sq === p.square && attacker.targets.length > 0;
      const isSelected = selected === p.square;
      const isVictim = casting?.victim === p.square;
      const isDragged = drag?.sq === p.square;
      let targets = NO_TARGETS;
      if (isAttacker) {
        targets = attacker!.targets.map((t) => {
          const b = toXY(t, orientation);
          return [b.x - x, y - b.y] as [number, number];
        });
      }
      const face = targets.length && targets[0][0] !== 0 ? (targets[0][0] > 0 ? 'right' : 'left') : undefined;
      const victimClass = isVictim ? (casting!.kind === 'n' ? 'swallowed' : `hit hit-${casting!.kind}`) : '';
      pieces.push(
        <div
          key={tp.id}
          className={`pc k-${p.type} ${isSelected ? 'selected' : ''} ${isAttacker ? 'attacking' : ''} ${victimClass} ${isDragged ? 'ghost' : ''} ${movedIds.has(tp.id) ? 'moved' : ''} ${tracking.spawned.has(tp.id) ? 'spawn' : ''} ${dropTo === p.square ? 'instant' : ''}`}
          style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%`, ['--cast-ms' as string]: `${casting?.durationMs ?? 0}ms` }}
        >
          <Piece
            kind={p.type as Kind}
            side={p.color}
            attack={isAttacker}
            targets={targets}
            face={face}
            aura={isAttacker || isSelected}
            inCheck={inCheckSq === p.square}
          />
        </div>,
      );
    }
  }

  const dragPiece = drag ? game.get(drag.sq) : null;

  return (
    <div
      ref={boardRef}
      className={`board ${locked ? 'locked' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      role="grid"
      aria-label="Chess board"
    >
      {squares}
      <div className="sheen" aria-hidden="true" />
      <svg className="fx under" viewBox="0 0 8 8" aria-hidden="true">
        <defs>
          {DOT_COLORS.map((c) => (
            <radialGradient key={c} id={`dotGlow-${c.slice(1)}`}>
              <stop offset="0" stopColor={c} stopOpacity="0.8" />
              <stop offset="0.45" stopColor={c} stopOpacity="0.35" />
              <stop offset="1" stopColor={c} stopOpacity="0" />
            </radialGradient>
          ))}
          <radialGradient id="voidGrad">
            <stop offset="0" stopColor="#000000" />
            <stop offset="0.55" stopColor="#12041c" />
            <stop offset="0.8" stopColor="#4a0f3a" stopOpacity="0.9" />
            <stop offset="1" stopColor="#ff3b5c" stopOpacity="0" />
          </radialGradient>
        </defs>
        {tracking.moved.slice(0, 1).map((m) => {
          const a = toXY(m.from, orientation), b = toXY(m.to, orientation);
          const c = MAGIC[m.type];
          return (
            <g key={`land-${fen}`}>
              <circle className="footprint" cx={a.x + 0.5} cy={a.y + 0.5} r={0.14} fill={c} />
              <circle className="landing" cx={b.x + 0.5} cy={b.y + 0.62} r={0.42} fill="none" stroke={c} strokeWidth={0.04} />
            </g>
          );
        })}
        {hints.map((h) => <HintMark key={h.key} h={h} />)}
        {fx.runes.filter((r) => r.kind === 'n').map((r, i) => (
          <g key={`v${i}`} className="void" style={{ transformOrigin: `${r.cx}px ${r.cy}px` }}>
            <ellipse cx={r.cx} cy={r.cy + 0.3} rx={0.46} ry={0.16} fill="url(#voidGrad)" />
            <ellipse className="void-ring" cx={r.cx} cy={r.cy + 0.3} rx={0.42} ry={0.14} fill="none" stroke="#ff3b5c" strokeWidth={0.025} strokeDasharray="0.12 0.06" />
          </g>
        ))}
      </svg>
      {pieces}
      <svg className="fx over" viewBox="0 0 8 8" aria-hidden="true">
        {fx.runes.filter((r) => r.kind !== 'n').map((r, i) => (
          <path key={`r${i}`} d={r.d} fill={r.color} fillOpacity={0.16} stroke={r.color} strokeWidth={0.035} />
        ))}
        {fx.beams.map((b, i) => (
          <g key={`b${i}`} className={casting ? 'beam casting' : 'beam'}>
            {b.kind === 'q' && (
              <>
                <path d={b.d} fill="none" stroke={b.color} strokeWidth={0.13} opacity={0.25} />
                <path d={b.d} fill="none" stroke={b.color} strokeWidth={0.045} />
                <path d={b.d2} fill="none" stroke="#fff" strokeWidth={0.03} opacity={0.9} />
                <circle cx={b.ex} cy={b.ey} r={0.09} fill="#fff" stroke={b.color} strokeWidth={0.03} />
              </>
            )}
            {b.kind === 'b' && (
              <>
                <path d={b.d} fill="none" stroke={b.color} strokeWidth={0.17} strokeLinejoin="miter" opacity={0.35} />
                <path d={b.d} fill="none" stroke="#f6efff" strokeWidth={0.045} strokeLinejoin="miter" />
              </>
            )}
            {b.kind === 'k' && (
              <>
                <path d={b.d2} fill="none" stroke={b.color} strokeWidth={0.1} opacity={0.2} strokeLinecap="round" />
                <path d={b.d} fill="none" stroke="#7a5200" strokeWidth={0.08} strokeLinecap="round" strokeLinejoin="round" opacity={0.35} />
                <path d={b.d} fill="none" stroke={b.color} strokeWidth={0.05} strokeLinecap="round" strokeLinejoin="round" />
              </>
            )}
            {b.kind === 'r' && (
              <>
                <path d={b.d} fill={b.color} opacity={0.55} />
                <path d={b.d2} fill="none" stroke="#ffd166" strokeWidth={0.05} strokeLinecap="round" />
                <circle cx={b.ex} cy={b.ey} r={0.19} fill="#ff5a1f" opacity={0.6} />
                <circle cx={b.ex} cy={b.ey} r={0.1} fill="#ffd166" />
              </>
            )}
            {b.kind === 'p' && (
              <>
                <path d={b.d} fill="none" stroke="#1c2533" strokeWidth={0.08} opacity={0.3} strokeLinecap="round" />
                <path d={b.d} fill="none" stroke="#fff" strokeWidth={0.05} strokeDasharray="0.18 0.08" strokeLinecap="round" />
              </>
            )}
          </g>
        ))}
      </svg>
      {dragPiece && drag && (
        <div ref={dragElRef} className="pc dragging" style={{ left: drag.left, top: drag.top }}>
          <Piece kind={dragPiece.type as Kind} side={dragPiece.color} aura />
        </div>
      )}
    </div>
  );
}
