import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Board, type Casting, type Effects } from './Board';
import { Piece } from './Piece';
import { LEVELS, staticScoreForWhite } from '../engine/search';
import type { Kind, Side } from '../game/magic';
import type { CinematicScene } from '../cinematic/types';

const loadBattle = () => import('../cinematic/BattleOverlay');
const BattleOverlay = lazy(loadBattle);

export interface GameConfig {
  mode: 'local' | 'bot';
  level: number;
  humanColor: Side;
  timeSeconds: number | null;
  flipEachMove: boolean;
}

interface Result { winner: Side | null; reason: string }

/** How long the spell shows on the board before the move lands (cinematic then cuts to the 3D battle). */
const CAST_MS: Record<Effects, number> = { cinematic: 650, board: 1100, off: 0 };

function fmt(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function GameScreen({ config, onExit }: { config: GameConfig; onExit: () => void }) {
  const gameRef = useRef(new Chess());
  const [fen, setFen] = useState(gameRef.current.fen());
  const [history, setHistory] = useState<string[]>([]);
  const [casting, setCasting] = useState<Casting | null>(null);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [effects, setEffects] = useState<Effects>('cinematic');
  const [showRunes, setShowRunes] = useState(true);
  const [manualFlip, setManualFlip] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [clock, setClock] = useState({ w: (config.timeSeconds ?? 0) * 1000, b: (config.timeSeconds ?? 0) * 1000 });
  const [scenes, setScenes] = useState<CinematicScene[] | null>(null);
  const afterScenes = useRef<(() => void) | null>(null);
  const effectsRef = useRef(effects);
  effectsRef.current = effects;
  const pausedRef = useRef(false);
  pausedRef.current = !!casting || !!scenes;

  // Load the 3D engine early so the first capture starts instantly.
  useEffect(() => { if (effects === 'cinematic') loadBattle().catch(() => {}); }, [effects]);

  const game = gameRef.current;
  const turn = game.turn();
  const vsBot = config.mode === 'bot';
  const botColor: Side = config.humanColor === 'w' ? 'b' : 'w';

  const finishIfOver = useCallback(() => {
    const g = gameRef.current;
    if (g.isCheckmate()) setResult({ winner: g.turn() === 'w' ? 'b' : 'w', reason: 'Checkmate' });
    else if (g.isStalemate()) setResult({ winner: null, reason: 'Stalemate' });
    else if (g.isThreefoldRepetition()) setResult({ winner: null, reason: 'Threefold repetition' });
    else if (g.isInsufficientMaterial()) setResult({ winner: null, reason: 'Insufficient material' });
    else if (g.isDraw()) setResult({ winner: null, reason: 'Fifty-move rule' });
  }, []);

  const commit = useCallback((from: Square, to: Square, promotion?: string) => {
    const g = gameRef.current;
    try {
      g.move({ from, to, promotion });
    } catch {
      return;
    }
    setFen(g.fen());
    setHistory(g.history());
    finishIfOver();
  }, [finishIfOver]);

  /** Plays a move, running the capture spell first when there is one. */
  const play = useCallback((from: Square, to: Square, promotion?: string) => {
    const g = gameRef.current;
    const move = g.moves({ square: from, verbose: true }).find((m) => m.to === to && (!promotion || m.promotion === promotion));
    if (!move) return;
    const eff = effectsRef.current;
    const ms = CAST_MS[eff];
    const side = move.color as Side;
    const list: CinematicScene[] = [];
    if (eff === 'cinematic') {
      if (move.captured) {
        list.push({ type: 'capture', attacker: move.piece as Kind, attackerSide: side, victim: move.captured as Kind, victimSide: side === 'w' ? 'b' : 'w' });
      }
      if (move.promotion) {
        const hasQueen = g.board().some((row) => row.some((p) => p && p.type === 'q' && p.color === side));
        list.push({ type: 'promote', side, to: move.promotion as Kind, resurrection: move.promotion === 'q' && !hasQueen });
      }
    }
    const land = () => {
      setCasting(null);
      if (list.length) {
        afterScenes.current = () => commit(from, to, promotion);
        setScenes(list);
      } else {
        commit(from, to, promotion);
      }
    };
    if (move.captured && ms > 0) {
      const victim = (move.flags.includes('e') ? `${to[0]}${from[1]}` : to) as Square;
      setCasting({ from, to, victim, kind: move.piece as Kind, side, durationMs: ms });
      window.setTimeout(land, ms);
    } else {
      land();
    }
  }, [commit]);

  const onMove = (from: Square, to: Square) => {
    const needsPromo = game.moves({ square: from, verbose: true }).some((m) => m.to === to && m.promotion);
    if (needsPromo) setPromo({ from, to });
    else play(from, to);
  };

  // Bot
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);
  useEffect(() => {
    if (!vsBot) return;
    const w = new Worker(new URL('../engine/bot.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    return () => w.terminate();
  }, [vsBot]);

  useEffect(() => {
    if (!vsBot || result || casting || scenes || promo || turn !== botColor) return;
    const w = workerRef.current;
    if (!w) return;
    const id = ++reqId.current;
    setThinking(true);
    const started = Date.now();
    w.onmessage = (e: MessageEvent<{ id: number; move: { from: Square; to: Square; promotion?: string } | null }>) => {
      if (e.data.id !== reqId.current) return;
      const wait = Math.max(0, 450 - (Date.now() - started));
      window.setTimeout(() => {
        setThinking(false);
        if (e.data.move) play(e.data.move.from, e.data.move.to, e.data.move.promotion);
      }, wait);
    };
    w.postMessage({ id, fen, level: config.level });
  }, [fen, vsBot, result, casting, scenes, promo, turn, botColor, config.level, play]);

  // Clocks: start after White's first move.
  useEffect(() => {
    if (!config.timeSeconds || result || history.length === 0) return;
    let last = Date.now();
    const t = window.setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      if (pausedRef.current) return; // clocks stop while spells and battles play
      setClock((c) => {
        const side = gameRef.current.turn();
        const next = { ...c, [side]: c[side] - dt };
        if (next[side] <= 0) {
          next[side] = 0;
          setResult({ winner: side === 'w' ? 'b' : 'w', reason: 'Time ran out' });
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(t);
  }, [config.timeSeconds, result, history.length]);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2500);
  };

  const takeback = () => {
    if (casting || scenes || thinking || result) return;
    const g = gameRef.current;
    if (vsBot) {
      if (g.history().length === 0) return;
      g.undo();
      if (g.turn() !== config.humanColor && g.history().length > 0) g.undo();
    } else {
      g.undo();
    }
    setFen(g.fen());
    setHistory(g.history());
  };

  const offerDraw = () => {
    if (result) return;
    if (!vsBot) {
      setResult({ winner: null, reason: 'Draw agreed' });
      return;
    }
    const score = staticScoreForWhite(gameRef.current.fen());
    const botScore = botColor === 'w' ? score : -score;
    if (history.length >= 30 && botScore < 50) setResult({ winner: null, reason: 'Draw agreed' });
    else flash('The bot declines the draw.');
  };

  const resign = () => {
    if (result) return;
    const loser: Side = vsBot ? config.humanColor : turn;
    setResult({ winner: loser === 'w' ? 'b' : 'w', reason: `${loser === 'w' ? 'White' : 'Black'} resigned` });
  };

  const rematch = () => {
    gameRef.current = new Chess();
    setFen(gameRef.current.fen());
    setHistory([]);
    setResult(null);
    setCasting(null);
    setScenes(null);
    afterScenes.current = null;
    setClock({ w: (config.timeSeconds ?? 0) * 1000, b: (config.timeSeconds ?? 0) * 1000 });
  };

  const orientation: Side = vsBot
    ? config.humanColor
    : config.flipEachMove
      ? turn
      : manualFlip ? 'b' : 'w';
  const shownOrientation: Side = vsBot && manualFlip ? (orientation === 'w' ? 'b' : 'w') : orientation;
  const movable: Side[] = result ? [] : vsBot ? [config.humanColor] : ['w', 'b'];

  // Captured pieces for each side.
  const captured = useMemo(() => {
    const out: Record<Side, Kind[]> = { w: [], b: [] };
    const g = new Chess();
    for (const san of history) {
      const m = g.move(san);
      if (m.captured) out[m.color].push(m.captured as Kind);
    }
    const order: Kind[] = ['q', 'r', 'b', 'n', 'p'];
    out.w.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    out.b.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return out;
  }, [history]);

  const topSide: Side = shownOrientation === 'w' ? 'b' : 'w';
  const bottomSide: Side = shownOrientation;
  const nameOf = (s: Side) =>
    vsBot ? (s === botColor ? `Bot · ${LEVELS[config.level].name}` : 'You') : s === 'w' ? 'White' : 'Black';
  const subOf = (s: Side) =>
    vsBot && s === botColor ? `Rating ${LEVELS[config.level].elo}${thinking ? ' · thinking…' : ''}` : s === 'w' ? 'White' : 'Black';

  // Plain render helper, not a component: a component declared here would be a new type on every
  // render (the clock ticks constantly), remounting the bar and making the piece images flash on mobile.
  const playerBar = (side: Side) => (
    <div className={`player glass ${turn === side && !result ? 'active' : ''}`}>
      <div className={`avatar ${side}`}>
        <div className="mini"><Piece kind="k" side={side} /></div>
      </div>
      <div className="who">
        <div className="name">{nameOf(side)}</div>
        <div className="sub">{subOf(side)}</div>
      </div>
      <div className={`captured caps-${side === 'w' ? 'b' : 'w'}`} aria-label="Captured pieces">
        {captured[side].map((k, i) => (
          <div key={i} className="cap"><Piece kind={k} side={side === 'w' ? 'b' : 'w'} /></div>
        ))}
      </div>
      {config.timeSeconds ? <div className={`clock ${turn === side && !result ? 'running' : ''}`}>{fmt(clock[side])}</div> : null}
    </div>
  );

  const pairs: Array<[number, string, string]> = [];
  for (let i = 0; i < history.length; i += 2) pairs.push([i / 2 + 1, history[i], history[i + 1] ?? '']);

  return (
    <div className="game-layout">
      <nav className="side-nav glass" aria-label="Main">
        <div className="logo"><span className="logo-a">GOTHIC</span> <span className="logo-b">GAMBIT</span></div>
        <button className="nav-btn" onClick={onExit}>New game</button>
      </nav>

      <main className="game-main">
        <div className="board-col">
          {playerBar(topSide)}
          <div className="board-wrap">
            <Board
              fen={fen}
              orientation={shownOrientation}
              movable={movable}
              onMove={onMove}
              casting={casting}
              showMoveRunes={showRunes}
              locked={!!casting || !!scenes || !!promo || !!result || (vsBot && turn === botColor)}
            />
            {scenes && (
              <Suspense fallback={null}>
                <BattleOverlay
                  scenes={scenes}
                  onDone={() => {
                    const next = afterScenes.current;
                    afterScenes.current = null;
                    setScenes(null);
                    next?.();
                  }}
                />
              </Suspense>
            )}
            {promo && (
              <div className="overlay">
                <div className="promo glass">
                  <div className="promo-title">Promote to</div>
                  <div className="promo-row">
                    {(['q', 'r', 'b', 'n'] as Kind[]).map((k) => (
                      <button
                        key={k}
                        className="promo-btn"
                        aria-label={{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[k as 'q']}
                        onClick={() => { const p = promo; setPromo(null); play(p.from, p.to, k); }}
                      >
                        <Piece kind={k} side={turn} />
                      </button>
                    ))}
                  </div>
                  <button className="btn ghost" onClick={() => setPromo(null)}>Cancel</button>
                </div>
              </div>
            )}
            {result && (
              <div className="overlay">
                <div className="result glass">
                  <div className="result-kicker">{result.reason}</div>
                  <div className="result-title">
                    {result.winner ? `${vsBot ? (result.winner === config.humanColor ? 'You win' : 'The bot wins') : result.winner === 'w' ? 'White wins' : 'Black wins'}` : 'Draw'}
                  </div>
                  <div className="result-actions">
                    <button className="btn primary" onClick={rematch}>Rematch</button>
                    <button className="btn" onClick={onExit}>New game</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          {playerBar(bottomSide)}
        </div>

        <aside className="panel-col">
          <section className="glass panel">
            <div className="panel-title">Moves</div>
            <div className="moves">
              {pairs.length === 0 && <div className="muted">No moves yet.</div>}
              {pairs.map(([n, w, b]) => (
                <div key={n} className="move-row">
                  <span className="mn">{n}.</span><span>{w}</span><span>{b}</span>
                </div>
              ))}
            </div>
          </section>

          {notice && <div className="glass notice" role="status">{notice}</div>}

          <section className="glass panel controls">
            <div className="btn-grid">
              <button className="btn" onClick={takeback} disabled={history.length === 0 || !!result}>Takeback</button>
              <button className="btn" onClick={() => setManualFlip((f) => !f)}>Flip board</button>
              <button className="btn" onClick={offerDraw} disabled={!!result}>Offer draw</button>
              <button className="btn danger" onClick={resign} disabled={!!result}>Resign</button>
            </div>
            <label className="row-label">
              Battle effects
              <select value={effects} onChange={(e) => setEffects(e.target.value as Effects)}>
                <option value="cinematic">3D battles</option>
                <option value="board">Board spells only</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label className="row-label">
              Show move runes
              <input type="checkbox" checked={showRunes} onChange={(e) => setShowRunes(e.target.checked)} />
            </label>
          </section>
        </aside>
      </main>
    </div>
  );
}
