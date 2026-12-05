import { Chess, type Move } from 'chess.js';

/** Bot levels: Recruit, Soldier, Captain, General, Warlord. */
export const LEVELS = [
  { name: 'Recruit', elo: 600, depth: 1, timeMs: 300, blunder: 0.45 },
  { name: 'Soldier', elo: 1000, depth: 2, timeMs: 600, blunder: 0.15 },
  { name: 'Captain', elo: 1600, depth: 3, timeMs: 1200, blunder: 0 },
  { name: 'General', elo: 2000, depth: 4, timeMs: 2200, blunder: 0 },
  { name: 'Warlord', elo: 2500, depth: 6, timeMs: 3500, blunder: 0 },
] as const;

const VAL: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Piece-square tables from White's point of view, rank 8 first.
const PST: Record<string, number[]> = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};

/** Static evaluation in centipawns from the side to move's point of view. */
export function evaluate(game: Chess): number {
  let score = 0;
  const board = game.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      const idx = sq.color === 'w' ? r * 8 + f : (7 - r) * 8 + f;
      const v = VAL[sq.type] + PST[sq.type][idx];
      score += sq.color === 'w' ? v : -v;
    }
  }
  return game.turn() === 'w' ? score : -score;
}

const MATE = 100000;

function orderMoves(moves: Move[]): Move[] {
  return moves
    .map((m) => ({ m, s: (m.captured ? 10 * VAL[m.captured] - VAL[m.piece] : 0) + (m.promotion ? 800 : 0) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.m);
}

class Timeout extends Error {}

export function findBestMove(fen: string, level: number): { from: string; to: string; promotion?: string } | null {
  const cfg = LEVELS[Math.max(0, Math.min(LEVELS.length - 1, level))];
  const game = new Chess(fen);
  const root = game.moves({ verbose: true });
  if (root.length === 0) return null;

  if (cfg.blunder > 0 && Math.random() < cfg.blunder) {
    const m = root[Math.floor(Math.random() * root.length)];
    return { from: m.from, to: m.to, promotion: m.promotion };
  }

  const deadline = Date.now() + cfg.timeMs;
  let nodes = 0;

  const quiesce = (alpha: number, beta: number, qd: number): number => {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) throw new Timeout();
    const stand = evaluate(game);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (qd <= 0) return alpha;
    const caps = orderMoves(game.moves({ verbose: true }).filter((m) => m.captured));
    for (const m of caps) {
      game.move(m);
      const score = -quiesce(-beta, -alpha, qd - 1);
      game.undo();
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  };

  const negamax = (depth: number, alpha: number, beta: number, ply: number): number => {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) throw new Timeout();
    if (game.isCheckmate()) return -MATE + ply;
    if (game.isDraw()) return 0;
    if (depth === 0) return cfg.depth >= 3 ? quiesce(alpha, beta, 4) : evaluate(game);
    let best = -Infinity;
    for (const m of orderMoves(game.moves({ verbose: true }))) {
      game.move(m);
      const score = -negamax(depth - 1, -beta, -alpha, ply + 1);
      game.undo();
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  };

  let bestMove: Move = orderMoves(root)[0];
  let ordered = orderMoves(root);
  for (let depth = 1; depth <= cfg.depth; depth++) {
    try {
      let alpha = -Infinity;
      let iterBest = ordered[0];
      const scores = new Map<Move, number>();
      for (const m of ordered) {
        game.move(m);
        const score = -negamax(depth - 1, -Infinity, -alpha, 1);
        game.undo();
        scores.set(m, score);
        if (score > alpha) { alpha = score; iterBest = m; }
      }
      bestMove = iterBest;
      ordered = [...ordered].sort((a, b) => (scores.get(b) ?? -Infinity) - (scores.get(a) ?? -Infinity));
      if (alpha > MATE - 100) break;
    } catch (e) {
      if (e instanceof Timeout) {
        // Undo any moves left on the board by the interrupted search.
        while (game.fen() !== fen && game.history().length > 0) game.undo();
        break;
      }
      throw e;
    }
  }
  return { from: bestMove.from, to: bestMove.to, promotion: bestMove.promotion };
}

/** Rough evaluation used to decide whether the bot accepts a draw offer. */
export function staticScoreForWhite(fen: string): number {
  const g = new Chess(fen);
  const s = evaluate(g);
  return g.turn() === 'w' ? s : -s;
}
