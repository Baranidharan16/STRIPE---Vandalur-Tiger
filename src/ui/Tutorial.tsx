import { useEffect, useState } from 'react';
import { CONFIG as C } from '../game/config';
import type { AbilityId } from '../game/types';

const STEPS = [
  { title: 'The tiger is hidden in the fog', body: 'Press 1 to pick up the Drone. It shows you where the tiger is.', want: 'drone' as AbilityId },
  { title: 'Food earns trust', body: 'Press 4 to pick up Bait. Drop it where the tiger can smell it, each one a bit closer to the crate.', want: 'bait' as AbilityId },
  { title: 'Fear ruins everything', body: 'Lights and barricades steer it but scare it. Keep it out of the red CITY tiles. Press 6 for Vet Calm.', want: 'calm' as AbilityId },
];

/** 15 seconds at most. The match clock does not run while it is open. */
export function Tutorial({ selected, onDone }: { selected: AbilityId | null; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [left, setLeft] = useState(C.tutorial.maxSeconds);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((v) => v - 0.1), 100);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => { if (left <= 0) onDone(); }, [left, onDone]);
  useEffect(() => {
    if (selected !== STEPS[step].want) return;
    if (step === STEPS.length - 1) onDone(); else setStep(step + 1);
  }, [selected, step, onDone]);
  const s = STEPS[step];
  return (
    <div className="tutorial">
      <div className="tutorial-bar" style={{ width: `${(Math.max(0, left) / C.tutorial.maxSeconds) * 100}%` }} />
      <small>Quick start {step + 1}/{STEPS.length} · clock is paused · {Math.ceil(Math.max(0, left))}s</small>
      <h4>{s.title}</h4>
      <p>{s.body}</p>
      <div className="row">
        <button className="btn" onClick={onDone}>Skip</button>
        <button className="btn primary" onClick={() => (step === STEPS.length - 1 ? onDone() : setStep(step + 1))}>{step === STEPS.length - 1 ? 'Start mission' : 'Next'}</button>
      </div>
    </div>
  );
}
