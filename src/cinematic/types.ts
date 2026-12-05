import type { Kind, Side } from '../game/magic';

export type CinematicScene =
  | { type: 'capture'; attacker: Kind; attackerSide: Side; victim: Kind; victimSide: Side }
  /** resurrection: the pawn is sacrificed to bring back the fallen queen. Otherwise the pawn is crowned. */
  | { type: 'promote'; side: Side; to: Kind; resurrection: boolean };

export const PIECE_NAME: Record<Kind, string> = {
  k: 'King', q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight', p: 'Pawn',
};
