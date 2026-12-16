import { useState } from 'react';
import { BookOpen, Play, Zap } from 'lucide-react';
import type { Mode } from '../game/types';
import { Instructions } from './Instructions';

export function Menu({ onStart }: { onStart: (m: Mode) => void }) {
  const [help, setHelp] = useState(false);
  return (
    <div className="menu">
      <div className="menu-card">
        <p className="eyebrow">Chennai Forest Division · Rescue Command</p>
        <h1>STRIPE</h1>
        <h2>Operation Safe Return</h2>
        <p className="pitch">A tiger is loose. You can’t move it. You can only change what it <em>wants</em>.</p>
        <ol className="steps">
          <li><b>1. Find it</b><span>Scan the fog with a drone</span></li>
          <li><b>2. Earn its trust</b><span>Feed it bait until trust hits 70</span></li>
          <li><b>3. Bring it home</b><span>Lure it, calm, to the crate</span></li>
        </ol>
        <div className="menu-buttons">
          <button className="btn primary" onClick={() => onStart('standard')}><Play size={18} /> Standard <small>180 s</small></button>
          <button className="btn amber" onClick={() => onStart('demo')}><Zap size={18} /> Live Demo <small>90 s · fixed map</small></button>
          <button className="btn" onClick={() => setHelp(true)}><BookOpen size={18} /> How to play</button>
        </div>
      </div>
      {help && <Instructions onClose={() => setHelp(false)} />}
    </div>
  );
}
