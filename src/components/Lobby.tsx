import { useState } from 'react';
import { LEVELS } from '../engine/search';
import type { GameConfig } from './GameScreen';
import { Piece } from './Piece';
import type { Kind } from '../game/magic';

const TIMES: Array<{ label: string; s: number | null }> = [
  { label: '1 min', s: 60 },
  { label: '3 min', s: 180 },
  { label: '5 min', s: 300 },
  { label: '10 min', s: 600 },
  { label: 'No clock', s: null },
];

type Mode = 'local' | 'bot' | 'online';

export function Lobby({ onStart }: { onStart: (c: GameConfig) => void }) {
  const [mode, setMode] = useState<Mode>('bot');
  const [level, setLevel] = useState(2);
  const [color, setColor] = useState<'w' | 'b' | 'random'>('w');
  const [time, setTime] = useState(3);
  const [flip, setFlip] = useState(false);

  const start = () => {
    if (mode === 'online') return;
    const humanColor = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    onStart({ mode, level, humanColor, timeSeconds: TIMES[time].s, flipEachMove: flip });
  };

  const modes: Array<{ id: Mode; tag: string; title: string; desc: string }> = [
    { id: 'local', tag: 'OFFLINE', title: 'Local 1v1', desc: 'Two players, one device. Pass and play.' },
    { id: 'bot', tag: 'OFFLINE', title: 'Play vs Bot', desc: 'Five strength levels, from Recruit to Warlord.' },
    { id: 'online', tag: 'ONLINE', title: 'Play a friend', desc: 'Invite links and live games. Coming in the next update.' },
  ];

  const summary = mode === 'bot' ? `vs Bot · ${LEVELS[level].name}` : mode === 'local' ? 'Local 1v1' : 'Online · coming soon';

  return (
    <div className="lobby">
      <div className="lobby-inner">
        <header className="lobby-head">
          <div className="logo"><span className="logo-a">GOTHIC</span> <span className="logo-b">GAMBIT</span></div>
        </header>

        <div className="hero">
          <div>
            <h1>Choose your battle</h1>
            <p>Standard chess rules. Every piece is a magician, and every capture is a spell.</p>
          </div>
          <div className="hero-pieces" aria-hidden="true">
            {(['r', 'n', 'b', 'q', 'k', 'p'] as Kind[]).map((k, i) => (
              <div key={k} className="hero-piece"><Piece kind={k} side={i % 2 ? 'b' : 'w'} /></div>
            ))}
          </div>
        </div>

        <div className="mode-grid">
          {modes.map((m) => (
            <button key={m.id} className={`mode glass ${mode === m.id ? 'on' : ''}`} onClick={() => setMode(m.id)} aria-pressed={mode === m.id}>
              <span className="tag">{m.tag}</span>
              <span className="title">{m.title}</span>
              <span className="desc">{m.desc}</span>
            </button>
          ))}
        </div>

        <div className="lobby-bottom">
          <section className="glass options">
            {mode === 'bot' && (
              <>
                <div className="opt">
                  <div className="opt-title">Bot strength</div>
                  <div className="pills">
                    {LEVELS.map((l, i) => (
                      <button key={l.name} className={`pill ${level === i ? 'on' : ''}`} onClick={() => setLevel(i)} aria-pressed={level === i}>
                        {l.name} · {l.elo}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="opt">
                  <div className="opt-title">Play as</div>
                  <div className="pills">
                    {([['w', 'White'], ['b', 'Black'], ['random', 'Random']] as const).map(([v, label]) => (
                      <button key={v} className={`pill ${color === v ? 'on' : ''}`} onClick={() => setColor(v)} aria-pressed={color === v}>{label}</button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {mode === 'local' && (
              <div className="opt">
                <div className="opt-title">Same device</div>
                <label className="check">
                  <input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} />
                  Flip the board after each move
                </label>
              </div>
            )}
            {mode === 'online' && (
              <div className="opt">
                <div className="opt-title">Online play</div>
                <p className="muted">Online games with invite links arrive in the next update. Local 1v1 and the bot work offline now.</p>
              </div>
            )}
            {mode !== 'online' && (
              <div className="opt">
                <div className="opt-title">Time control</div>
                <div className="pills">
                  {TIMES.map((t, i) => (
                    <button key={t.label} className={`pill ${time === i ? 'on' : ''}`} onClick={() => setTime(i)} aria-pressed={time === i}>{t.label}</button>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="glass ready">
            <div>
              <div className="tag">READY</div>
              <div className="ready-title">{summary}</div>
              {mode !== 'online' && <div className="muted">{TIMES[time].label}</div>}
            </div>
            <button className="start" onClick={start} disabled={mode === 'online'}>START BATTLE</button>
          </section>
        </div>
      </div>
    </div>
  );
}
