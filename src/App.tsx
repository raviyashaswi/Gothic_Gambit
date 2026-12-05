import { useState } from 'react';
import { Lobby } from './components/Lobby';
import { GameScreen, type GameConfig } from './components/GameScreen';

export default function App() {
  const [config, setConfig] = useState<GameConfig | null>(null);
  const [gameKey, setGameKey] = useState(0);

  if (!config) {
    return <Lobby onStart={(c) => { setConfig(c); setGameKey((k) => k + 1); }} />;
  }
  return <GameScreen key={gameKey} config={config} onExit={() => setConfig(null)} />;
}
