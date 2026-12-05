import { useEffect, useRef, useState } from 'react';
import { SPELL_NAME } from '../game/magic';
import { Stage } from './stage';
import { PIECE_NAME, type CinematicScene } from './types';
import './battle.css';

export interface BattleOverlayProps {
  scenes: CinematicScene[];
  onDone: () => void;
}

function captionOf(s: CinematicScene): { title: string; sub: string } {
  if (s.type === 'capture') {
    return { title: `${PIECE_NAME[s.attacker]} · ${SPELL_NAME[s.attacker]}`, sub: `takes the ${PIECE_NAME[s.victim]}` };
  }
  return s.resurrection
    ? { title: 'Resurrection', sub: `The fallen ${PIECE_NAME[s.to]} returns` }
    : { title: 'Crowning', sub: `Pawn becomes ${PIECE_NAME[s.to]}` };
}

/** Full-board 3D cinematic. Plays every scene in order, then calls onDone once. Tap or Esc skips. */
export default function BattleOverlay({ scenes, onDone }: BattleOverlayProps) {
  const host = useRef<HTMLDivElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const finished = useRef(false);
  const skipRef = useRef<() => void>(() => {});
  const [idx, setIdx] = useState(0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let skipped = false;
    let stage: Stage | null = null;

    const finish = () => {
      if (cancelled || finished.current) return;
      finished.current = true;
      setLeaving(true);
      window.setTimeout(() => {
        if (!cancelled) doneRef.current();
      }, 220);
    };

    try {
      stage = new Stage(host.current!);
    } catch {
      if (!finished.current) {
        finished.current = true;
        doneRef.current();
      }
      return;
    }

    skipRef.current = () => {
      if (skipped) return;
      skipped = true;
      finish();
    };

    (async () => {
      for (let i = 0; i < scenes.length; i++) {
        if (cancelled || skipped) return;
        setIdx(i);
        await stage!.play(scenes[i]);
      }
      finish();
    })().catch(() => finish());

    return () => {
      cancelled = true;
      stage?.dispose();
    };
  }, [scenes]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skipRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cap = scenes[idx] ? captionOf(scenes[idx]) : null;

  return (
    <div
      className={`battle ${leaving ? 'leaving' : ''}`}
      onPointerDown={(e) => { e.stopPropagation(); skipRef.current(); }}
      role="dialog"
      aria-label="Battle cinematic. Tap to skip."
    >
      <div ref={host} className="battle-host" />
      <div className="battle-vignette" aria-hidden="true" />
      {cap && (
        <div key={idx} className="battle-caption">
          <div className="battle-title">{cap.title}</div>
          <div className="battle-sub">{cap.sub}</div>
        </div>
      )}
      <div className="battle-skip">Tap to skip</div>
    </div>
  );
}
