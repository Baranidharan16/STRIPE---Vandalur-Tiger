import { useEffect, useRef, useState } from 'react';
import { Film, Home, Play, RotateCcw, Square } from 'lucide-react';
import { CONFIG as C } from '../game/config';
import { CRATE } from '../game/map';
import { analyzeMission, computeScore, OUTCOME_COPY } from '../game/scoring';
import type { GameState } from '../game/types';

function buildPolyline(points: { x: number; y: number }[]) {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function ReplayCanvas({ state }: { state: GameState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const playingRef = useRef(true);
  const elapsedRef = useRef(0);
  playingRef.current = playing;

  useEffect(() => {
    const frames = state.telemetry.replay;
    if (!frames.length) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { cols, rows } = C.grid;
    const cell = 16;
    const W = cols * cell;
    const H = rows * cell;
    canvas.width = W;
    canvas.height = H;

    let raf = 0;
    let last = performance.now();
    const totalPlaySec = 8;

    const drawFrame = (frac: number) => {
      const idx = Math.min(frames.length - 1, Math.floor(frac * (frames.length - 1)));
      const f = frames[idx];

      // Terrain background
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const t = state.terrain[y * cols + x];
          ctx.fillStyle =
            t === 'forest'
              ? '#113322'
              : t === 'road'
                ? '#262b2e'
                : t === 'building'
                  ? '#5c3328'
                  : t === 'water'
                    ? '#123a4d'
                    : t === 'exit'
                      ? '#7f1d1d'
                      : t === 'shelter'
                        ? '#4c1d95'
                        : t === 'fallen'
                          ? '#4a3520'
                          : '#183c28';
          ctx.fillRect(x * cell, y * cell, cell, cell);
        }
      }

      // Crate
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(CRATE.x * cell + 2, CRATE.y * cell + 2, cell - 4, cell - 4);

      // Historical tiger trail up to current replay index
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k <= idx; k++) {
        const px = (frames[k].tigerX + 0.5) * cell;
        const py = (frames[k].tigerY + 0.5) * cell;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Active tools at that frame
      for (const z of f.lights) {
        ctx.fillStyle = 'rgba(253, 224, 71, 0.28)';
        ctx.beginPath();
        ctx.arc((z.x + 0.5) * cell, (z.y + 0.5) * cell, C.abilities.light.radius * cell, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const z of f.calms) {
        ctx.fillStyle = 'rgba(74, 222, 128, 0.28)';
        ctx.beginPath();
        ctx.arc((z.x + 0.5) * cell, (z.y + 0.5) * cell, C.abilities.calm.radius * cell, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const b of f.baits) {
        ctx.fillStyle = '#f87171';
        ctx.beginPath();
        ctx.arc((b.x + 0.5) * cell, (b.y + 0.5) * cell, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const bar of f.barricades) {
        ctx.fillStyle = '#fb923c';
        for (const c of bar) ctx.fillRect(c.x * cell + 2, c.y * cell + 2, cell - 4, cell - 4);
      }

      // Tiger dot
      ctx.fillStyle = f.intent === 'panic' ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.arc((f.tigerX + 0.5) * cell, (f.tigerY + 0.5) * cell, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = 'rgba(0,0,0,0.68)';
      ctx.fillRect(6, 6, 210, 22);
      ctx.fillStyle = '#e2f5ea';
      ctx.font = '600 11px ui-monospace, monospace';
      ctx.fillText(`t=${f.t.toFixed(1)}s  Fear:${f.stress}  Trust:${f.trust}`, 12, 21);
    };

    drawFrame(0);

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (playingRef.current) {
        elapsedRef.current = Math.min(totalPlaySec, elapsedRef.current + dt);
        const frac = elapsedRef.current / totalPlaySec;
        setProgress(frac);
        drawFrame(frac);
        if (elapsedRef.current >= totalPlaySec) setPlaying(false);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  return (
    <div className="replay-box">
      <div className="replay-head">
        <span>8-Second Compressed Tactical Replay (Actual Recorded Telemetry)</span>
        <button
          className="btn small"
          onClick={() => {
            if (!playing && elapsedRef.current >= 8) elapsedRef.current = 0;
            setPlaying((p) => !p);
          }}
        >
          {playing ? <Square size={12} /> : <Play size={12} />} {playing ? 'Pause' : 'Replay'}
        </button>
      </div>
      <canvas ref={canvasRef} className="replay-canvas" />
      <div className="replay-bar">
        <div className="replay-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
    </div>
  );
}

export function EndScreen({ state, onRestart, onMenu }: { state: GameState; onRestart: () => void; onMenu: () => void }) {
  const [showReplay, setShowReplay] = useState(false);
  const copy = OUTCOME_COPY[state.outcome!];
  const score = computeScore(state);
  const debrief = analyzeMission(state);
  const won = state.outcome === 'rescued';

  // Build SVG telemetry chart coordinates
  const samples = state.telemetry.samples;
  const maxT = Math.max(1, state.time);
  const chartW = 440;
  const chartH = 104;
  const fearPts = samples.map((p) => ({ x: (p.t / maxT) * chartW, y: chartH - (p.stress / 100) * chartH }));
  const trustPts = samples.map((p) => ({ x: (p.t / maxT) * chartW, y: chartH - (p.trust / 100) * chartH }));

  return (
    <div className="overlay end" role="dialog" aria-label="Mission debrief">
      <div className={`panel end-card ${won ? 'won' : 'lost'}`}>
        <p className="eyebrow">
          {won ? 'Mission Success · Safe Return' : 'Mission Failed'} · {C.modes[state.mode].label}
        </p>
        <h3>{copy.title}</h3>
        <p className="why">{copy.why}</p>

        <div className="score-row">
          <div className="rank" aria-label={`Rank ${score.rank}`}>
            {score.rank}
          </div>
          <div className="score-lines">
            {score.lines.map((l) => (
              <div key={l.label}>
                <span>{l.label}</span>
                <b>
                  {l.points}
                  <i>/{l.max}</i>
                </b>
              </div>
            ))}
            <div className="total">
              <span>Total Score</span>
              <b>
                {score.total}
                <i>/1000</i>
              </b>
            </div>
          </div>
        </div>

        <div className="stats debrief-stats">
          <div>
            <b>{state.time.toFixed(1)}s</b>
            <span>match time</span>
          </div>
          <div>
            <b>{Math.round(state.tiger.trust)}</b>
            <span>final trust</span>
          </div>
          <div>
            <b>{Math.round(state.tiger.stress)}</b>
            <span>final fear</span>
          </div>
          <div>
            <b>{Math.round(debrief.avgStress)}</b>
            <span>avg fear</span>
          </div>
          <div>
            <b>{Math.round(state.safety)}%</b>
            <span>civilian safety</span>
          </div>
          <div>
            <b>
              {debrief.civsEvacuated}/{state.civilians.length}
            </b>
            <span>evacuated</span>
          </div>
          <div>
            <b>
              {debrief.resourcesUsed}/{debrief.resourcesTotal}
            </b>
            <span>charges used</span>
          </div>
          <div>
            <b>{state.baitsEaten}</b>
            <span>baits eaten</span>
          </div>
        </div>

        <div className="telemetry-chart">
          <div className="chart-legend">
            <span className="leg-fear">Fear</span>
            <span className="leg-trust">Trust</span>
            <span className="leg-ref">Dashed: 75 Panic / 70 Crate</span>
          </div>
          <svg viewBox={`0 0 ${chartW} ${chartH}`} role="img" aria-label="Fear and trust over time">
            <line x1="0" y1={chartH * 0.25} x2={chartW} y2={chartH * 0.25} stroke="#ef444444" strokeDasharray="4 4" />
            <line x1="0" y1={chartH * 0.3} x2={chartW} y2={chartH * 0.3} stroke="#22d3ee44" strokeDasharray="4 4" />
            {fearPts.length > 1 && (
              <polyline fill="none" stroke="#fb7185" strokeWidth="2.2" points={buildPolyline(fearPts)} />
            )}
            {trustPts.length > 1 && (
              <polyline fill="none" stroke="#22d3ee" strokeWidth="2.2" points={buildPolyline(trustPts)} />
            )}
          </svg>
        </div>

        <div className="debrief-insights">
          <div className="insight good">
            <b>Best Decision</b>
            <span>
              {debrief.bestDecision
                ? `${debrief.bestDecision.ability.toUpperCase()} at ${debrief.bestDecision.t.toFixed(0)}s (${debrief.bestDecision.note})`
                : 'No abilities deployed.'}
            </span>
          </div>
          <div className="insight warn">
            <b>Most Costly Decision</b>
            <span>
              {debrief.worstDecision
                ? `${debrief.worstDecision.ability.toUpperCase()} at ${debrief.worstDecision.t.toFixed(0)}s (${debrief.worstDecision.note})`
                : 'None recorded.'}
            </span>
          </div>
          <div className="insight info">
            <b>Major Emergencies ({state.telemetry.emergencies.length})</b>
            <span>
              {state.telemetry.emergencies.length
                ? state.telemetry.emergencies.map((e) => `${e.title} (${Math.round(e.t)}s)`).join(' · ')
                : 'No emergencies triggered before match end.'}
            </span>
          </div>
        </div>

        <p className="tip">Next Run: {debrief.improvementTip}</p>

        {showReplay && <ReplayCanvas state={state} />}

        <div className="row center">
          <button className="btn primary" onClick={onRestart}>
            <RotateCcw size={16} /> Play Again <kbd>R</kbd>
          </button>
          {state.telemetry.replay.length > 1 && (
            <button className="btn" onClick={() => setShowReplay((v) => !v)}>
              <Film size={16} /> {showReplay ? 'Hide 8s Replay' : 'Watch 8s Replay'}
            </button>
          )}
          <button className="btn" onClick={onMenu}>
            <Home size={16} /> Menu
          </button>
        </div>
      </div>
    </div>
  );
}
