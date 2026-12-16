import { X } from 'lucide-react';
import { CONFIG as C } from '../game/config';
import { ABILITY_META } from './abilities';

export function Instructions({ onClose, deadlineNote }: { onClose: () => void; deadlineNote?: boolean }) {
  return (
    <div className="overlay" role="dialog" aria-label="Field manual">
      <div className="panel instructions">
        <button className="icon-btn close" onClick={onClose} aria-label="Close instructions">
          <X size={18} />
        </button>
        <h3>Field Manual · Operation Safe Return</h3>
        {deadlineNote && (
          <p className="deadline-banner">
            Competition Timer Rule: The real-world match deadline continues running while this manual is open.
          </p>
        )}
        <div className="rules">
          <p>
            <b className="good">Win:</b> STRIPE enters the green <b>CRATE</b> on its own. It will accept rescue only with{' '}
            <b>Trust {C.crate.trustNeeded}+</b> and <b>Fear under {C.crate.stressMax}</b>, within {C.crate.senseRadius} tiles.
          </p>
          <p>
            <b className="bad">Lose:</b> Match clock reaches 0 · Tiger holds a red <b>CITY</b> tile for {C.tiger.escapeHold}s · Fear stays at 100 for {C.tiger.meltdownHold}s · Civilian Safety drops to 0%.
          </p>
          <p>
            <b>Tactical Foresight:</b> Select an ability and hover over the map before clicking to preview the predicted corridor, Fear/Trust shifts, civilian exposure risk, and forecast confidence.
          </p>
          <p>
            <b>Intelligent Behaviour:</b> The tiger weighs competing intentions (explore, shelter, food, threat avoidance, city escape, rescue, panic), remembers disturbed sectors, and experiences temporary satiation after eating bait.
          </p>
        </div>
        <ul className="ability-help">
          {ABILITY_META.map((a, i) => (
            <li key={a.id}>
              <kbd>{i + 1}</kbd>
              <a.icon size={16} />
              <b>{a.name}</b>
              <span>
                {a.does}. <i>{a.cost}.</i>
              </span>
            </li>
          ))}
        </ul>
        <p className="keys">
          <kbd>1–6</kbd> select · <kbd>Click</kbd> deploy · <kbd>Q</kbd> / right-click rotate barricade · <kbd>Esc</kbd> cancel · <kbd>Space</kbd> pause · <kbd>R</kbd> restart · <kbd>M</kbd> mute · <kbd>H</kbd> manual
        </p>
      </div>
    </div>
  );
}
