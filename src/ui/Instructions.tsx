import { X } from 'lucide-react';
import { CONFIG as C } from '../game/config';
import { ABILITY_META } from './abilities';

export function Instructions({ onClose }: { onClose: () => void }) {
  return (
    <div className="overlay" role="dialog" aria-label="How to play">
      <div className="panel instructions">
        <button className="icon-btn close" onClick={onClose} aria-label="Close instructions"><X size={18} /></button>
        <h3>How to play</h3>
        <div className="rules">
          <p><b className="good">Win:</b> the tiger walks into the crate. It only will with <b>trust {C.crate.trustNeeded}+</b> and <b>fear under {C.crate.stressMax}</b>, from within {C.crate.senseRadius} tiles.</p>
          <p><b className="bad">Lose:</b> time runs out · it holds a red CITY tile for {C.tiger.escapeHold}s · fear stays at 100 for {C.tiger.meltdownHold}s · civilian safety hits 0.</p>
          <p><b>Read it:</b> the dashed cyan line is the route the tiger has chosen. Above {C.tiger.panicStress} fear it panics: faster, ignores bait, charges through lights, and its fear keeps climbing until you use Vet Calm.</p>
        </div>
        <ul className="ability-help">
          {ABILITY_META.map((a, i) => (
            <li key={a.id}><kbd>{i + 1}</kbd><a.icon size={16} /><b>{a.name}</b><span>{a.does}. <i>{a.cost}.</i></span></li>
          ))}
        </ul>
        <p className="keys"><kbd>1–6</kbd> select · <kbd>Click</kbd> place · <kbd>Q</kbd> / right-click rotate barricade · <kbd>Esc</kbd> cancel · <kbd>Space</kbd> pause · <kbd>R</kbd> restart · <kbd>M</kbd> mute · <kbd>H</kbd> help</p>
      </div>
    </div>
  );
}
