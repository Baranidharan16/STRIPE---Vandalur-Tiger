import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  Eye,
  HelpCircle,
  Home,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { sfx } from '../audio/sfx';
import { CONFIG as C } from '../game/config';
import { ABILITY_IDS, Game } from '../game/engine';
import { CRATE } from '../game/map';
import type { AbilityId, ForesightPreview, Intent, Mode } from '../game/types';
import { Renderer, type Hover } from '../render/renderer';
import { ABILITY_META } from './abilities';
import { EndScreen } from './EndScreen';
import { Instructions } from './Instructions';

interface Props {
  mode: Mode;
  onRestart: () => void;
  onMenu: () => void;
}

const fmt = (s: number) => {
  const n = Math.max(0, Math.ceil(s));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

const INTENT_NAMES: Record<Intent, string> = {
  resting: 'Resting',
  explore: 'Exploring Cover',
  seek_shelter: 'Seeking Shelter',
  follow_food: 'Tracking Bait',
  avoid_threats: 'Avoiding Threat',
  escape_city: 'Heading to City',
  accept_rescue: 'Entering Crate',
  eating: 'Eating Bait',
  panic: 'PANIC BOLT',
};

function coach(game: Game, seenOnce: boolean): string {
  const t = game.s.tiger;
  if (t.escapeHold > 0) return 'Perimeter breach! Floodlight or Barricade ahead of it, or drop Bait inland.';
  if (t.stress >= C.tiger.panicStress) return 'Tiger is panicking — deploy Vet Calm (6) immediately!';
  if (!seenOnce) return 'Deploy Drone (1) over an acoustic ping to confirm the tiger.';
  if (t.trust < C.crate.trustNeeded) {
    return t.satiation > 4
      ? 'Tiger is satiated — steer it safely away from exits until hunger returns.'
      : 'Place Bait (4) toward the Crate to earn full Trust.';
  }
  if (t.stress >= C.crate.stressMax) return 'Trust is ready, but Fear is too high. Use Vet Calm (6).';
  if (Math.hypot(t.x - CRATE.x, t.y - CRATE.y) > C.crate.senseRadius) {
    return 'Crate unlocked! Lure STRIPE inside the green 9-tile ring.';
  }
  return 'STRIPE is accepting rescue — keep its corridor clear.';
}

export function GameScreen({ mode, onRestart, onMenu }: Props) {
  const [game] = useState(() => new Game(mode));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hover = useRef<{ x: number; y: number } | null>(null);
  const foresightRef = useRef<ForesightPreview | null>(null);

  const [selected, setSelected] = useState<AbilityId | null>(null);
  const [vertical, setVertical] = useState(true);
  const [paused, setPaused] = useState(false);
  const [help, setHelp] = useState(false);
  const [muted, setMuted] = useState(sfx.muted);
  const [volume, setVolume] = useState(sfx.volume);
  const [reducedMotion, setReducedMotion] = useState(() => {
    try {
      const saved = localStorage.getItem('stripe-reduced-motion');
      if (saved !== null) return saved === '1';
      return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  });
  const [notice, setNotice] = useState('');
  const [showOpening, setShowOpening] = useState(true);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const seen = useRef(false);

  // Authoritative monotonic wall-clock deadline (never paused, never extended by help/tab switch)
  const matchStartMs = useRef(performance.now());
  const deadlineMs = useRef(matchStartMs.current + game.s.duration * 1000);
  const wallLeftRef = useRef(game.s.duration);

  const frozen = paused || help;
  const live = useRef({ frozen, selected, vertical, reducedMotion });
  live.current = { frozen, selected, vertical, reducedMotion };

  useEffect(() => {
    const id = window.setTimeout(() => setShowOpening(false), 2600);
    return () => window.clearTimeout(id);
  }, []);

  // Single authoritative requestAnimationFrame loop
  useEffect(() => {
    const renderer = new Renderer(canvasRef.current!);
    let raf = 0;
    let last = performance.now();
    let hud = 0;
    let ended = false;
    let foresightClock = 0;
    let lastForesightKey = '';

    const frame = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const L = live.current;

      const wallLeft = Math.max(0, (deadlineMs.current - now) / 1000);
      wallLeftRef.current = wallLeft;

      // Strict deadline enforcement: never let a suspended simulation continue or win after deadline
      if (now >= deadlineMs.current && !game.s.outcome) {
        game.forceTimeout();
      } else if (!L.frozen && !game.s.outcome) {
        const wallElapsed = Math.min(game.s.duration, (now - matchStartMs.current) / 1000);
        const catchup = Math.max(dt, Math.min(0.25, wallElapsed - game.s.time));
        game.advance(catchup);
      }

      if (game.tigerVisible) seen.current = true;

      for (const cue of game.s.cues.splice(0)) sfx.play(cue);
      sfx.updateAmbience(dt, {
        active: !L.frozen && !game.s.outcome,
        phase: game.s.phase,
        panic: game.s.tiger.stress >= C.tiger.panicStress,
        droneActive: game.s.scans.length > 0,
        timeLeft: wallLeft,
      });

      const h: Hover | null =
        hover.current && L.selected && !L.frozen && !game.s.outcome
          ? { ...hover.current, ability: L.selected, vertical: L.vertical }
          : null;

      foresightClock += dt;
      const key = h ? `${h.ability}:${h.x},${h.y}:${h.vertical}` : '';
      if (h && (key !== lastForesightKey || foresightClock >= 0.15)) {
        lastForesightKey = key;
        foresightClock = 0;
        foresightRef.current = game.foresight(h.ability, h.x, h.y, h.vertical);
      } else if (!h && foresightRef.current) {
        lastForesightKey = '';
        foresightRef.current = null;
      }

      renderer.draw(game, L.frozen ? 0 : dt, h, {
        reducedMotion: L.reducedMotion,
        foresight: h ? foresightRef.current : null,
      });

      hud += dt;
      if ((hud > 0.1 && !ended) || (game.s.outcome && !ended)) {
        hud = 0;
        ended = !!game.s.outcome;
        if (ended) sfx.stopAmbience();
        refresh();
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
    return () => {
      cancelAnimationFrame(raf);
      sfx.stopAmbience();
    };
  }, [game]);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden && !game.s.outcome) {
        setPaused(true);
      } else if (!document.hidden) {
        const now = performance.now();
        wallLeftRef.current = Math.max(0, (deadlineMs.current - now) / 1000);
        if (now >= deadlineMs.current && !game.s.outcome) {
          game.forceTimeout();
          sfx.stopAmbience();
          refresh();
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [game]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(''), 2400);
    return () => window.clearTimeout(id);
  }, [notice]);

  const toggleMute = useCallback(() => {
    sfx.setMuted(!sfx.muted);
    setMuted(sfx.muted);
  }, []);

  const changeVolume = useCallback((v: number) => {
    sfx.setVolume(v);
    if (v > 0 && sfx.muted) {
      sfx.setMuted(false);
      setMuted(false);
    }
    setVolume(v);
  }, []);

  const toggleReducedMotion = useCallback(() => {
    setReducedMotion((prev) => {
      const next = !prev;
      try { localStorage.setItem('stripe-reduced-motion', next ? '1' : '0'); } catch { /* optional */ }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const n = Number(k);
      if (n >= 1 && n <= 6 && !game.s.outcome && !help) setSelected(ABILITY_IDS[n - 1]);
      else if (k === 'escape') {
        setSelected(null);
        setHelp(false);
      } else if (k === 'q') setVertical((v) => !v);
      else if (k === ' ') {
        e.preventDefault();
        if (!game.s.outcome && !help) setPaused((p) => !p);
      } else if (k === 'r') onRestart();
      else if (k === 'm') toggleMute();
      else if (k === 'h' && !game.s.outcome) setHelp((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, help, onRestart, toggleMute]);

  const cellAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(C.grid.cols - 1, Math.max(0, Math.floor(((e.clientX - r.left - e.currentTarget.clientLeft) / e.currentTarget.clientWidth) * C.grid.cols))),
      y: Math.min(C.grid.rows - 1, Math.max(0, Math.floor(((e.clientY - r.top - e.currentTarget.clientTop) / e.currentTarget.clientHeight) * C.grid.rows))),
    };
  };

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (frozen || game.s.outcome) return;
    if (performance.now() >= deadlineMs.current) {
      game.forceTimeout();
      refresh();
      return;
    }
    if (!selected) {
      setNotice('Select an ability first (keys 1–6)');
      return;
    }
    const { x, y } = cellAt(e);
    const res = game.use(selected, x, y, vertical);
    setNotice(res.ok ? '' : res.reason);
    if (res.ok && hover.current) {
      foresightRef.current = game.foresight(selected, x, y, vertical);
    }
    refresh();
  };

  const s = game.s;
  const t = s.tiger;
  const displayTimeLeft = s.outcome ? Math.max(0, s.duration - s.time) : Math.min(game.timeLeft, wallLeftRef.current);
  const fearTone = t.stress >= C.tiger.panicStress ? 'red' : t.stress >= C.crate.stressMax ? 'amber' : 'green';
  const fearStatus = t.stress >= C.tiger.panicStress ? 'PANIC' : t.stress >= C.crate.stressMax ? 'HIGH' : 'CALM';
  const day = Math.min(C.days, 1 + Math.floor((s.time / s.duration) * C.days));
  const near = Math.hypot(t.x - CRATE.x, t.y - CRATE.y) <= C.crate.senseRadius;
  const objectives = [
    { done: seen.current, text: 'Locate tiger with Drone' },
    { done: t.trust >= C.crate.trustNeeded, text: `Reach Trust ${C.crate.trustNeeded}+` },
    { done: t.stress < C.crate.stressMax, text: `Keep Fear under ${C.crate.stressMax}` },
    { done: s.outcome === 'rescued' || (game.crateReady && near), text: 'Lure into Rescue Crate' },
  ];
  const meta = ABILITY_META.find((a) => a.id === selected);
  const obs = game.tigerVisible ? t.decision : s.lastKnownTiger?.decision ?? null;
  const obsTime = game.tigerVisible ? 'LIVE' : s.lastKnownTiger ? `${Math.max(0, s.time - s.lastKnownTiger.time).toFixed(0)}s AGO` : 'UNLOCATED';
  const fp = foresightRef.current;
  const latestRadio = s.feed.find((f) => f.radio)?.radio;

  return (
    <div className={`game ${reducedMotion ? 'reduced-motion' : ''}`}>
      <header>
        <div className="brand">
          <b>STRIPE 2.0</b>
          <span>
            {C.modes[mode].label} · {C.phases[s.phase].weather}
          </span>
        </div>

        <div className="clock">
          <span className="day">
            DAY {day}/{C.days}
          </span>
          <span className={`timer ${displayTimeLeft <= 20 ? 'urgent' : ''}`} data-testid="timer">
            {fmt(displayTimeLeft)}
          </span>
          <span className="phase">{C.phases[s.phase].name}</span>
        </div>

        <div className="tools">
          <button
            className={`icon-btn ${reducedMotion ? 'active' : ''}`}
            title="Toggle Reduced Motion"
            aria-label="Toggle reduced motion"
            onClick={(e) => { toggleReducedMotion(); e.currentTarget.blur(); }}
          >
            <Sparkles size={16} />
          </button>
          <div className="volume-wrap" title="Master Audio Volume">
            <button
              className="icon-btn"
              title="Sound (M)"
              aria-label="Mute or unmute"
              onClick={(e) => { toggleMute(); e.currentTarget.blur(); }}
            >
              {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Audio volume"
              onChange={(e) => changeVolume(Number(e.target.value))}
            />
          </div>
          <button
            className="icon-btn"
            title="Pause (Space — deadline keeps ticking)"
            aria-label="Pause"
            disabled={!!s.outcome}
            onClick={(e) => { setPaused(!paused); e.currentTarget.blur(); }}
          >
            {paused ? <Play size={17} /> : <Pause size={17} />}
          </button>
          <button className="icon-btn" title="Restart (R)" aria-label="Restart" onClick={onRestart}>
            <RotateCcw size={17} />
          </button>
          <button
            className="icon-btn"
            title="Field Manual (H)"
            aria-label="Help"
            disabled={!!s.outcome}
            onClick={(e) => { setHelp(true); e.currentTarget.blur(); }}
          >
            <HelpCircle size={17} />
          </button>
          <button className="icon-btn" title="Menu" aria-label="Menu" onClick={onMenu}>
            <Home size={17} />
          </button>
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
              onMouseLeave={() => { hover.current = null; foresightRef.current = null; }}
              onContextMenu={(e) => { e.preventDefault(); setVertical((v) => !v); }}
            />

            {showOpening && !s.outcome && (
              <div className="opening-banner">
                <b>OPERATION SAFE RETURN · {C.modes[mode].label.toUpperCase()}</b>
                <span>Control costs trust. Guide STRIPE home without force.</span>
              </div>
            )}

            {(s.pendingEmergencies.length > 0 || s.activeEmergencies.length > 0) && !s.outcome && (
              <div className="emergency-strip">
                <AlertTriangle size={14} />
                {s.pendingEmergencies.length > 0 ? (
                  <span>
                    INCOMING ({Math.ceil(s.pendingEmergencies[0].countdown)}s): {s.pendingEmergencies[0].title}
                  </span>
                ) : (
                  <span>
                    ACTIVE: {s.activeEmergencies[0].title} — {s.activeEmergencies[0].detail}
                  </span>
                )}
              </div>
            )}

            {notice && <div className="notice">{notice}</div>}

            {paused && !help && !s.outcome && (
              <div className="paused" onClick={() => setPaused(false)}>
                <span>TACTICAL PAUSE</span>
                <small>Wall-clock competition timer remains active · Space or click to resume</small>
              </div>
            )}
          </div>
        </div>

        <aside>
          <section className="card">
            <h5>Tiger Vitals &amp; Public</h5>
            <Meter label="Fear" value={t.stress} tone={fearTone} mark={C.crate.stressMax} tag={fearStatus} />
            <Meter label="Trust" value={t.trust} tone="cyan" mark={C.crate.trustNeeded} tag={game.crateReady ? 'OPEN' : 'LOCK'} />
            <Meter
              label="Civilian Safety"
              value={s.safety}
              tone={s.safety < 35 ? 'red' : s.safety < 65 ? 'amber' : 'green'}
              suffix="%"
            />
            <div className="satiation-row">
              <span>Food Satiation</span>
              <b>{t.satiation > 4 ? `Full (${Math.ceil(t.satiation)}s)` : t.satiation > 0 ? 'Low' : 'Hungry'}</b>
            </div>
          </section>

          <section className="card intel-card">
            <div className="intel-head">
              <h5>
                <Brain size={12} /> Behavioural Intel
              </h5>
              <span className={`obs-badge ${game.tigerVisible ? 'live' : 'stale'}`}>
                <Eye size={11} /> {obsTime}
              </span>
            </div>
            {obs ? (
              <>
                <div className="intent-pill">{INTENT_NAMES[obs.chosen]}</div>
                <p className="intel-summary">{obs.summary}</p>
                {obs.drivers.length > 0 && (
                  <div className="drivers">
                    {obs.drivers.slice(0, 3).map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="intel-summary muted">
                No visual confirmation yet. Sweep forest pings with Drone (1) to analyze tiger state.
              </p>
            )}
          </section>

          <section className="card">
            <h5>Objectives</h5>
            <ul className="objectives">
              {objectives.map((o) => (
                <li key={o.text} className={o.done ? 'done' : ''}>
                  <i>{o.done && <Check size={12} />}</i>
                  {o.text}
                </li>
              ))}
            </ul>
            {!s.outcome && <p className="coach">{coach(game, seen.current)}</p>}
          </section>

          <section className="card feed">
            <h5>Emergency &amp; Radio Feed</h5>
            {latestRadio && (
              <div className="radio-line">
                <Radio size={12} /> <span>{latestRadio}</span>
              </div>
            )}
            <ul>
              {s.feed.map((f) => (
                <li key={f.id} className={f.tone}>
                  <time>{fmt(f.t)}</time>
                  {f.text}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </main>

      <footer>
        {ABILITY_META.map((a, i) => {
          const st = s.abilities[a.id];
          const max = C.abilities[a.id];
          return (
            <button
              key={a.id}
              data-testid={`ability-${a.id}`}
              className={`ability ${a.id} ${selected === a.id ? 'selected' : ''} ${st.charges === 0 ? 'empty' : ''}`}
              disabled={!!s.outcome}
              title={`${a.does}. ${a.cost}.`}
              onClick={(e) => {
                setSelected(selected === a.id ? null : a.id);
                e.currentTarget.blur();
              }}
            >
              <kbd>{i + 1}</kbd>
              <a.icon size={20} />
              <span className="name">{a.name}</span>
              <span className="charges">
                {st.charges}/{max.charges}
              </span>
              {st.cooldown > 0 && st.charges > 0 && (
                <span className="cooldown" style={{ height: `${(st.cooldown / max.cooldown) * 100}%` }}>
                  <em>{Math.ceil(st.cooldown)}</em>
                </span>
              )}
            </button>
          );
        })}

        <div className="foresight-panel">
          {fp && selected ? (
            fp.valid ? (
              <>
                <div className="fs-head">
                  <b>Tactical Foresight · {meta?.name}</b>
                  <span className={`conf ${fp.confidenceLabel.toLowerCase()}`}>
                    {fp.confidence}% {fp.confidenceLabel} Conf
                  </span>
                </div>
                <div className="fs-metrics">
                  <span>
                    Intent: <b>{INTENT_NAMES[fp.primaryIntent]}</b>
                  </span>
                  <span className={fp.fearDelta > 0 ? 'bad' : fp.fearDelta < 0 ? 'good' : ''}>
                    Fear {fp.fearDelta >= 0 ? `+${fp.fearDelta}` : fp.fearDelta}
                  </span>
                  <span className={fp.trustDelta > 0 ? 'good' : fp.trustDelta < 0 ? 'bad' : ''}>
                    Trust {fp.trustDelta >= 0 ? `+${fp.trustDelta}` : fp.trustDelta}
                  </span>
                  <span className={fp.civilianRisk === 'High' ? 'bad' : fp.civilianRisk === 'Moderate' ? 'warn' : 'good'}>
                    Civ Risk: {fp.civilianRisk}
                  </span>
                </div>
                <div className="fs-sub">
                  <span>{fp.summary}</span>
                  {fp.alternatives.length > 1 && (
                    <i>
                      Alts:{' '}
                      {fp.alternatives
                        .slice(0, 2)
                        .map((a) => `${INTENT_NAMES[a.intent]} ${a.probability}%`)
                        .join(' · ')}
                    </i>
                  )}
                  <i className="uncert">{fp.uncertaintyReason}</i>
                </div>
              </>
            ) : (
              <>
                <b>Cannot Deploy Here</b>
                <span className="bad">{fp.invalidReason}</span>
              </>
            )
          ) : meta ? (
            <>
              <b>
                {meta.name} {selected === 'barricade' ? `(${vertical ? 'Vertical' : 'Horizontal'} · Q rotates)` : ''}
              </b>
              <span>{meta.does}</span>
              <i>{meta.cost} · Hover map for Tactical Foresight</i>
            </>
          ) : (
            <span>Select an ability (keys 1–6), then hover over the map to preview Tactical Foresight.</span>
          )}
        </div>
      </footer>

      {help && <Instructions onClose={() => setHelp(false)} deadlineNote />}
      {s.outcome && <EndScreen state={s} onRestart={onRestart} onMenu={onMenu} />}
    </div>
  );
}

function Meter({
  label,
  value,
  tone,
  mark,
  suffix = '',
  tag,
}: {
  label: string;
  value: number;
  tone: string;
  mark?: number;
  suffix?: string;
  tag?: string;
}) {
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <b>
          {Math.round(value)}
          {suffix}
          {tag && <em className={`meter-tag ${tone}`}>{tag}</em>}
        </b>
      </div>
      <div className="track">
        <div className={`fill ${tone}`} style={{ width: `${value}%` }} />
        {mark !== undefined && <i className="mark" style={{ left: `${mark}%` }} />}
      </div>
    </div>
  );
}
