import { useState } from 'react';
import { BookOpen, Flame, GraduationCap, Play, ShieldAlert, Zap } from 'lucide-react';
import type { Mode } from '../game/types';
import { Instructions } from './Instructions';

interface Props {
  onStart: (m: Mode, withPractice?: boolean) => void;
}

export function Menu({ onStart }: Props) {
  const [help, setHelp] = useState(false);

  return (
    <div className="menu">
      <div className="menu-card">
        <p className="eyebrow">Chennai Forest Division · Wildlife Emergency Command</p>
        <h1>STRIPE</h1>
        <h2>Operation Safe Return · 2.0</h2>
        <p className="pitch">
          You cannot command nature. You can only change its <em>choices</em>.
        </p>
        <p className="sub-pitch">
          A wild tiger is loose near residential Chennai. Control costs trust — guide it voluntarily into the rescue enclosure before time expires.
        </p>

        <ol className="steps">
          <li>
            <b>1. Locate &amp; Forecast</b>
            <span>Sweep fog with Drone &amp; preview consequences with Tactical Foresight</span>
          </li>
          <li>
            <b>2. Shape Its Choices</b>
            <span>Pace Bait, Floodlights, Barricades &amp; Vet Calm without causing panic</span>
          </li>
          <li>
            <b>3. Safe Return</b>
            <span>Reach Trust 70+ with Fear below 60 so it walks into the Crate</span>
          </li>
        </ol>

        <div className="menu-buttons">
          <button className="btn primary" onClick={() => onStart('standard')}>
            <Play size={18} /> Standard Operation <small>180 s</small>
          </button>
          <button className="btn amber" onClick={() => onStart('demo')}>
            <Zap size={18} /> Judge Challenge <small>90 s · fixed seed</small>
          </button>
          <button className="btn crisis" onClick={() => onStart('crisis')}>
            <Flame size={18} /> Monsoon Crisis <small>150 s · intense</small>
          </button>
        </div>

        <div className="menu-secondary">
          <button className="btn" onClick={() => onStart('standard', true)}>
            <GraduationCap size={17} /> 15s Interactive Drill
          </button>
          <button className="btn" onClick={() => setHelp(true)}>
            <BookOpen size={17} /> Field Manual
          </button>
        </div>

        <p className="disclaimer">
          <ShieldAlert size={13} /> Fictional tactical simulation model for wildlife rescue strategy — not a scientific model of real tiger psychology.
        </p>
      </div>
      {help && <Instructions onClose={() => setHelp(false)} />}
    </div>
  );
}
