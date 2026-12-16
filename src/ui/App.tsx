import { useState } from 'react';
import type { Mode } from '../game/types';
import { GameScreen } from './GameScreen';
import { Menu } from './Menu';

export function App() {
  const [mode, setMode] = useState<Mode | null>(null);
  const [match, setMatch] = useState(0);
  const [tutorial, setTutorial] = useState(true);
  if (!mode) return <Menu onStart={(m) => { setMode(m); setMatch((n) => n + 1); }} />;
  return (
    <GameScreen
      key={match}
      mode={mode}
      showTutorial={tutorial}
      onTutorialDone={() => setTutorial(false)}
      onRestart={() => setMatch((n) => n + 1)}
      onMenu={() => setMode(null)}
    />
  );
}
