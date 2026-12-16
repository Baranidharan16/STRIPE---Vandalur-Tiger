import { useEffect, useReducer, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Drumstick, Radar, SkipForward } from 'lucide-react';
import { CONFIG as C } from '../game/config';
import { Game } from '../game/engine';
import { CRATE } from '../game/map';
import type { AbilityId, ForesightPreview, Mode } from '../game/types';
import { Renderer, type Hover } from '../render/renderer';

interface Props {
  mode: Mode;
  onDone: () => void;
}

type DrillStep = 0 | 1 | 2 | 3;

const STEP_COPY: Record<DrillStep, { title: string; instruction: string }> = {
  0: {
    title: '1/4 · Locate the autonomous tiger',
    instruction: 'Drone (1) is selected. Click the amber growl ping in the middle forest to lift the fog.',
  },
  1: {
    title: '2/4 · Preview & place a Bait lure',
    instruction: 'Bait (4) is selected. Hover 3–4 tiles left of the tiger to see Tactical Foresight, then click to lure it.',
  },
  2: {
    title: '3/4 · Watch how it reacts',
    instruction: 'STRIPE smells the bait and chooses to move toward it on its own, raising Trust.',
  },
  3: {
    title: '4/4 · Identify the Rescue Enclosure',
    instruction: 'The Crate is on the west edge. Reach Trust 70+ with Fear below 60 to let STRIPE walk home safely.',
  },
};

/**
 * Interactive 15-second practice drill running in an isolated sandbox BEFORE the official match starts.
 * Never affects official match RNG, state, or wall-clock deadline.
 */
export function Tutorial({ mode, onDone }: Props) {
  const [practice] = useState(() => {
    const g = new Game('demo');
    g.s.civilians = [];
    g.s.abilitiesUsed = 1;
    return g;
  });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const [step, setStep] = useState<DrillStep>(0);
  const [selected, setSelected] = useState<AbilityId | null>('drone');
  const foresightRef = useRef<ForesightPreview | null>(null);
  const stepClockRef = useRef(0);
  const [, refresh] = useReducer((n: number) => n + 1, 0);

  const live = useRef({ step, selected });
  live.current = { step, selected };

  useEffect(() => {
    const renderer = new Renderer(canvasRef.current!);
    let raf = 0;
    let last = performance.now();
    let hud = 0;
    let foresightClock = 0;
    let lastKey = '';

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      practice.advance(dt);
      const L = live.current;

      if (L.step === 2) {
        stepClockRef.current += dt;
        if (practice.s.baitsEaten >= 1 || stepClockRef.current >= 3.2) {
          stepClockRef.current = 0;
          setStep(3);
          setSelected(null);
        }
      }

      const h: Hover | null =
        hoverRef.current && L.selected
          ? { x: hoverRef.current.x, y: hoverRef.current.y, ability: L.selected, vertical: true }
          : null;

      foresightClock += dt;
      const key = h ? `${h.ability}:${h.x},${h.y}` : '';
      if (h && (key !== lastKey || foresightClock >= 0.14)) {
        lastKey = key;
        foresightClock = 0;
        foresightRef.current = practice.foresight(h.ability, h.x, h.y, h.vertical);
      } else if (!h && foresightRef.current) {
        lastKey = '';
        foresightRef.current = null;
      }

      renderer.draw(practice, dt, h, { foresight: h ? foresightRef.current : null });
      hud += dt;
      if (hud > 0.12) {
        hud = 0;
        refresh();
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [practice]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '1') setSelected('drone');
      else if (e.key === '4') setSelected('bait');
      else if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  const cellAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(C.grid.cols - 1, Math.max(0, Math.floor(((e.clientX - r.left) / e.currentTarget.clientWidth) * C.grid.cols))),
      y: Math.min(C.grid.rows - 1, Math.max(0, Math.floor(((e.clientY - r.top) / e.currentTarget.clientHeight) * C.grid.rows))),
    };
  };

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!selected) return;
    const { x, y } = cellAt(e);
    const res = practice.use(selected, x, y, true);
    if (!res.ok) return;

    if (step === 0 && selected === 'drone' && practice.tigerVisible) {
      setStep(1);
      setSelected('bait');
    } else if (step === 1 && selected === 'bait') {
      stepClockRef.current = 0;
      setStep(2);
      setSelected(null);
    }
    refresh();
  };

  const copy = STEP_COPY[step];

  return (
    <div className="practice-shell">
      <div className="practice-banner">
        <div>
          <span className="eyebrow">Pre-Mission Practice Sandbox · Clock Not Started ({C.modes[mode].label})</span>
          <h3>{copy.title}</h3>
          <p>{copy.instruction}</p>
        </div>
        <div className="practice-actions">
          <button
            className={`btn ${selected === 'drone' ? 'primary' : ''}`}
            onClick={() => setSelected('drone')}
          >
            <Radar size={15} /> Drone <kbd>1</kbd>
          </button>
          <button
            className={`btn ${selected === 'bait' ? 'amber' : ''}`}
            onClick={() => setSelected('bait')}
          >
            <Drumstick size={15} /> Bait <kbd>4</kbd>
          </button>
          {step === 3 ? (
            <button className="btn primary" onClick={onDone}>
              <CheckCircle2 size={16} /> Start Official Match <ArrowRight size={15} />
            </button>
          ) : (
            <button className="btn" onClick={onDone}>
              <SkipForward size={15} /> Skip Drill <kbd>Esc</kbd>
            </button>
          )}
        </div>
      </div>

      <div className="practice-stage">
        <div className="map-wrap">
          <canvas
            ref={canvasRef}
            className={selected ? 'aiming' : ''}
            onClick={onCanvasClick}
            onMouseMove={(e) => { hoverRef.current = cellAt(e); }}
            onMouseLeave={() => { hoverRef.current = null; }}
          />
          {step === 3 && (
            <div className="crate-callout" style={{ left: `${((CRATE.x + 1.5) / C.grid.cols) * 100}%`, top: `${(CRATE.y / C.grid.rows) * 100}%` }}>
              Rescue Enclosure (Crate) · Trust 70+ &amp; Fear &lt; 60
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
