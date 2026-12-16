import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Check, HelpCircle, Home, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { sfx } from '../audio/sfx';
import { CONFIG as C } from '../game/config';
import { ABILITY_IDS, Game } from '../game/engine';
import { CRATE } from '../game/map';
import type { AbilityId, Mode } from '../game/types';
import { Renderer, type Hover } from '../render/renderer';
import { ABILITY_META } from './abilities';
import { EndScreen } from './EndScreen';
import { Instructions } from './Instructions';
import { Tutorial } from './Tutorial';

interface Props { mode: Mode; showTutorial: boolean; onTutorialDone: () => void; onRestart: () => void; onMenu: () => void }

const fmt = (s: number) => { const n = Math.ceil(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

function coach(game: Game, seenOnce: boolean): string {
  const t = game.s.tiger;
  if (t.escapeHold > 0) return 'It is at the perimeter! Floodlight it or drop bait inland.';
  if (t.stress >= C.tiger.panicStress) return 'It is panicking. Drop Vet Calm on it now.';
  if (!seenOnce) return 'Find the tiger: Drone (1), then click near a growl.';
  if (t.trust < C.crate.trustNeeded) return 'Build trust: Bait (4) close to the tiger, toward the crate.';
  if (t.stress >= C.crate.stressMax) return 'It trusts you but is too scared. Use Vet Calm (6).';
  if (Math.hypot(t.x - CRATE.x, t.y - CRATE.y) > C.crate.senseRadius) return 'It is ready. Lure it inside the green ring around the crate.';
  return 'It is going home. Keep its path clear.';
}

export function GameScreen({ mode, showTutorial, onTutorialDone, onRestart, onMenu }: Props) {
  const [game] = useState(() => new Game(mode));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hover = useRef<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<AbilityId | null>(null);
  const [vertical, setVertical] = useState(true);
  const [paused, setPaused] = useState(false);
  const [help, setHelp] = useState(false);
  const [tutorial, setTutorial] = useState(showTutorial);
  const [muted, setMuted] = useState(sfx.muted);
  const [notice, setNotice] = useState('');
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const seen = useRef(false);

  const frozen = paused || help || tutorial;
  const live = useRef({ frozen, selected, vertical });
  live.current = { frozen, selected, vertical };

  // The one and only game loop. Cancelled on unmount, so restarts never stack loops.
  useEffect(() => {
    const renderer = new Renderer(canvasRef.current!);
    let raf = 0, last = performance.now(), hud = 0, ended = false;
    const frame = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const L = live.current;
      if (!L.frozen) game.advance(dt);
      if (game.tigerVisible) seen.current = true;
      for (const cue of game.s.cues.splice(0)) sfx.play(cue);
      const h: Hover | null = hover.current && L.selected && !L.frozen ? { ...hover.current, ability: L.selected, vertical: L.vertical } : null;
      renderer.draw(game, L.frozen ? 0 : dt, h);
      hud += dt;
      if ((hud > 0.1 && !ended) || (game.s.outcome && !ended)) { hud = 0; ended = !!game.s.outcome; refresh(); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
    return () => cancelAnimationFrame(raf);
  }, [game]);

  useEffect(() => {
    const onHide = () => { if (document.hidden && !game.s.outcome) setPaused(true); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [game]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(''), 2200);
    return () => window.clearTimeout(id);
  }, [notice]);

  const toggleMute = useCallback(() => {
    sfx.muted = !sfx.muted;
    try { localStorage.setItem('stripe-muted', sfx.muted ? '1' : '0'); } catch { /* optional */ }
    setMuted(sfx.muted);
  }, []);

  const finishTutorial = useCallback(() => { setTutorial(false); onTutorialDone(); }, [onTutorialDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const n = Number(k);
      if (n >= 1 && n <= 6 && !game.s.outcome && !help) setSelected(ABILITY_IDS[n - 1]);
      else if (k === 'escape') { setSelected(null); setHelp(false); }
      else if (k === 'q') setVertical((v) => !v);
      else if (k === ' ') { e.preventDefault(); if (!game.s.outcome && !help && !tutorial) setPaused((p) => !p); }
      else if (k === 'r') onRestart();
      else if (k === 'm') toggleMute();
      else if (k === 'h' && !game.s.outcome) setHelp((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, help, tutorial, onRestart, toggleMute]);

  const cellAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(C.grid.cols - 1, Math.max(0, Math.floor(((e.clientX - r.left - e.currentTarget.clientLeft) / e.currentTarget.clientWidth) * C.grid.cols))),
      y: Math.min(C.grid.rows - 1, Math.max(0, Math.floor(((e.clientY - r.top - e.currentTarget.clientTop) / e.currentTarget.clientHeight) * C.grid.rows))),
    };
  };

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (frozen || game.s.outcome) return;
    if (!selected) { setNotice('Pick an ability first (keys 1–6)'); return; }
    const { x, y } = cellAt(e);
    const res = game.use(selected, x, y, vertical);
    setNotice(res.ok ? '' : res.reason);
    refresh();
  };

  const s = game.s, t = s.tiger;
  const fearTone = t.stress >= C.tiger.panicStress ? 'red' : t.stress >= C.crate.stressMax ? 'amber' : 'green';
  const day = Math.min(C.days, 1 + Math.floor((s.time / s.duration) * C.days));
  const near = Math.hypot(t.x - CRATE.x, t.y - CRATE.y) <= C.crate.senseRadius;
  const objectives = [
    { done: seen.current, text: 'Locate the tiger' },
    { done: t.trust >= C.crate.trustNeeded, text: `Trust ${C.crate.trustNeeded}+` },
    { done: t.stress < C.crate.stressMax, text: `Fear under ${C.crate.stressMax}` },
    { done: s.outcome === 'rescued' || (game.crateReady && near), text: 'Lure it into crate range' },
  ];
  const meta = ABILITY_META.find((a) => a.id === selected);

  return (
    <div className="game">
      <header>
        <div className="brand"><b>STRIPE</b><span>Operation Safe Return{mode === 'demo' ? ' · Live Demo' : ''}</span></div>
        <div className="clock">
          <span className="day">DAY {day}/{C.days}</span>
          <span className={`timer ${game.timeLeft <= 20 ? 'urgent' : ''}`} data-testid="timer">{fmt(game.timeLeft)}</span>
          <span className="phase">{C.phases[s.phase].name}</span>
        </div>
        <div className="tools">
          <button className="icon-btn" title="Pause (Space)" aria-label="Pause" disabled={!!s.outcome} onClick={(e) => { setPaused(!paused); e.currentTarget.blur(); }}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>
          <button className="icon-btn" title="Restart (R)" aria-label="Restart" onClick={onRestart}><RotateCcw size={18} /></button>
          <button className="icon-btn" title="Sound (M)" aria-label="Sound" onClick={(e) => { toggleMute(); e.currentTarget.blur(); }}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
          <button className="icon-btn" title="Help (H)" aria-label="Help" disabled={!!s.outcome} onClick={(e) => { setHelp(true); e.currentTarget.blur(); }}><HelpCircle size={18} /></button>
          <button className="icon-btn" title="Menu" aria-label="Menu" onClick={onMenu}><Home size={18} /></button>
        </div>
      </header>

      <main>
        <div className="stage">
          <div className="map-wrap">
            <canvas
              ref={canvasRef}
              className={selected ? 'aiming' : ''}
              onClick={onClick}
              onMouseMove={(e) => { hover.current = cellAt(e); }}
              onMouseLeave={() => { hover.current = null; }}
              onContextMenu={(e) => { e.preventDefault(); setVertical((v) => !v); }}
            />
            {notice && <div className="notice">{notice}</div>}
            {paused && !help && !s.outcome && <div className="paused" onClick={() => setPaused(false)}>PAUSED<small>Space to resume</small></div>}
            {tutorial && !help && !s.outcome && <Tutorial selected={selected} onDone={finishTutorial} />}
          </div>
        </div>

        <aside>
          <section className="card">
            <h5>Tiger</h5>
            <Meter label="Fear" value={t.stress} tone={fearTone} mark={C.crate.stressMax} />
            <Meter label="Trust" value={t.trust} tone="cyan" mark={C.crate.trustNeeded} />
            <h5>Public</h5>
            <Meter label="Civilian safety" value={s.safety} tone={s.safety < 35 ? 'red' : s.safety < 65 ? 'amber' : 'green'} suffix="%" />
          </section>
          <section className="card">
            <h5>Objectives</h5>
            <ul className="objectives">
              {objectives.map((o) => <li key={o.text} className={o.done ? 'done' : ''}><i>{o.done && <Check size={12} />}</i>{o.text}</li>)}
            </ul>
            {!s.outcome && <p className="coach">{coach(game, seen.current)}</p>}
          </section>
          <section className="card feed">
            <h5>Mission feed</h5>
            <ul>
              {s.feed.map((f) => <li key={f.id} className={f.tone}><time>{fmt(f.t)}</time>{f.text}</li>)}
            </ul>
          </section>
        </aside>
      </main>

      <footer>
        {ABILITY_META.map((a, i) => {
          const st = s.abilities[a.id], max = C.abilities[a.id];
          return (
            <button
              key={a.id}
              data-testid={`ability-${a.id}`}
              className={`ability ${a.id} ${selected === a.id ? 'selected' : ''} ${st.charges === 0 ? 'empty' : ''}`}
              disabled={!!s.outcome}
              title={`${a.does}. ${a.cost}.`}
              onClick={(e) => { setSelected(selected === a.id ? null : a.id); e.currentTarget.blur(); }}
            >
              <kbd>{i + 1}</kbd>
              <a.icon size={22} />
              <span className="name">{a.name}</span>
              <span className="charges">{st.charges}/{max.charges}</span>
              {st.cooldown > 0 && st.charges > 0 && (
                <span className="cooldown" style={{ height: `${(st.cooldown / max.cooldown) * 100}%` }}><em>{Math.ceil(st.cooldown)}</em></span>
              )}
            </button>
          );
        })}
        <div className="selected-info">
          {meta ? <><b>{meta.name}</b><span>{meta.does}</span><i>{meta.cost}</i>{selected === 'barricade' && <i>Orientation: {vertical ? 'vertical' : 'horizontal'}</i>}</> : <span>Select an ability, then click the map.</span>}
        </div>
      </footer>

      {help && <Instructions onClose={() => setHelp(false)} />}
      {s.outcome && <EndScreen state={s} onRestart={onRestart} onMenu={onMenu} />}
    </div>
  );
}

function Meter({ label, value, tone, mark, suffix = '' }: { label: string; value: number; tone: string; mark?: number; suffix?: string }) {
  return (
    <div className="meter">
      <div className="meter-head"><span>{label}</span><b>{Math.round(value)}{suffix}</b></div>
      <div className="track">
        <div className={`fill ${tone}`} style={{ width: `${value}%` }} />
        {mark !== undefined && <i className="mark" style={{ left: `${mark}%` }} />}
      </div>
    </div>
  );
}
