import { useState } from 'react';
import type { Mode } from '../game/types';
import { GameScreen } from './GameScreen';
import { Menu } from './Menu';
import { Tutorial } from './Tutorial';

export function App() {
  const [mode, setMode] = useState<Mode | null>(null);
  const [match, setMatch] = useState(0);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [seenPractice, setSeenPractice] = useState(false);

  if (!mode) {
    return (
      <Menu
        onStart={(m, withPractice) => {
          setMode(m);
          setMatch((n) => n + 1);
          setPracticeOpen(withPractice ?? !seenPractice);
        }}
      />
    );
  }

  if (practiceOpen) {
    return (
      <Tutorial
        mode={mode}
        onDone={() => {
          setSeenPractice(true);
          setPracticeOpen(false);
          setMatch((n) => n + 1);
        }}
      />
    );
  }

  return (
    <GameScreen
      key={match}
      mode={mode}
      onRestart={() => setMatch((n) => n + 1)}
      onMenu={() => setMode(null)}
    />
  );
}
