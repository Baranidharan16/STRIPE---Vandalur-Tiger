import { Home, RotateCcw } from 'lucide-react';
import { computeScore, OUTCOME_COPY } from '../game/scoring';
import type { GameState } from '../game/types';

export function EndScreen({ state, onRestart, onMenu }: { state: GameState; onRestart: () => void; onMenu: () => void }) {
  const copy = OUTCOME_COPY[state.outcome!], score = computeScore(state), won = state.outcome === 'rescued';
  const safe = state.civilians.filter((c) => c.state === 'safe').length;
  return (
    <div className="overlay end" role="dialog" aria-label="Mission result">
      <div className={`panel end-card ${won ? 'won' : 'lost'}`}>
        <p className="eyebrow">{won ? 'Mission success' : 'Mission failed'}</p>
        <h3>{copy.title}</h3>
        <p className="why">{copy.why}</p>
        <p className="tip">{copy.tip}</p>
        <div className="score-row">
          <div className="rank">{score.rank}</div>
          <div className="score-lines">
            {score.lines.map((l) => (
              <div key={l.label}><span>{l.label}</span><b>{l.points}<i>/{l.max}</i></b></div>
            ))}
            <div className="total"><span>Total</span><b>{score.total}<i>/1000</i></b></div>
          </div>
        </div>
        <div className="stats">
          <div><b>{Math.floor(state.time)}s</b><span>duration</span></div>
          <div><b>{Math.round(state.tiger.trust)}</b><span>final trust</span></div>
          <div><b>{Math.round(state.tiger.stress)}</b><span>final fear</span></div>
          <div><b>{Math.round(state.safety)}%</b><span>civilian safety</span></div>
          <div><b>{safe}/{state.civilians.length}</b><span>sheltered</span></div>
          <div><b>{state.baitsEaten}</b><span>baits eaten</span></div>
        </div>
        <div className="row center">
          <button className="btn primary" onClick={onRestart}><RotateCcw size={16} /> Play again <kbd>R</kbd></button>
          <button className="btn" onClick={onMenu}><Home size={16} /> Menu</button>
        </div>
      </div>
    </div>
  );
}
