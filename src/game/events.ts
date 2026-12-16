import { findPath } from './astar';
import { CONFIG as C } from './config';
import { CRATE, isSolid } from './map';
import type { EmergencyKind, GameState, PendingEmergency, Vec } from './types';

const { cols, rows } = C.grid;
const idx = (x: number, y: number) => y * cols + x;
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

const EVENT_COPY: Record<EmergencyKind, { title: string; warning: string }> = {
  monsoon_damage: {
    title: 'Monsoon Squall Damage',
    warning: 'Squall warning: heavy windfall threatening forest trails.',
  },
  fallen_trees: {
    title: 'Fallen Trees',
    warning: 'Treefall alert: unstable banyan branches near trail.',
  },
  civilian_gathering: {
    title: 'Civilian Gathering',
    warning: 'Alert: residents gathering near the road perimeter.',
  },
  press_crew: {
    title: 'Press Crew Arrival',
    warning: 'Media alert: press crew approaching restricted zone for photos.',
  },
  drone_interference: {
    title: 'Drone Signal Interference',
    warning: 'Comms static: storm front degrading drone telemetry.',
  },
  power_failure: {
    title: 'Temporary Power Failure',
    warning: 'Grid brownout: floodlight perimeter output dropping soon.',
  },
  false_sighting: {
    title: 'Conflicting Sighting',
    warning: 'Unverified report: possible tiger sighting across sector.',
  },
};

export interface EventDirectorHost {
  s: GameState;
  rng: () => number;
  nextId: () => number;
  blocked: Uint8Array;
  exits: Vec[];
  say: (text: string, tone: 'info' | 'good' | 'warn' | 'bad', radio?: string) => void;
  crateReachable: (extra?: Vec[]) => boolean;
  spawnCiviliansNear: (x: number, y: number, count: number, press: boolean) => void;
}

export class EventDirector {
  private nextEventAt: number;
  private simultaneousUsed = false;

  constructor(private host: EventDirectorHost) {
    const d = host.s.duration;
    this.nextEventAt = d * C.events.graceFraction + 6 + host.rng() * 8;
  }

  update(dt: number) {
    const s = this.host.s;
    const timeLeft = s.duration - s.time;

    // Age active emergencies
    s.activeEmergencies = s.activeEmergencies.filter((e) => (e.ttl -= dt) > 0);
    s.droneInterferenceTtl = Math.max(0, s.droneInterferenceTtl - dt);
    s.powerFailureTtl = Math.max(0, s.powerFailureTtl - dt);

    // Tick pending emergencies and trigger when countdown reaches 0
    const remaining: PendingEmergency[] = [];
    for (const p of s.pendingEmergencies) {
      p.countdown -= dt;
      if (p.countdown <= 0) {
        this.executeEmergency(p);
      } else {
        remaining.push(p);
      }
    }
    s.pendingEmergencies = remaining;

    // Schedule next fair emergency if outside grace & cutoff windows
    if (
      s.time >= this.nextEventAt &&
      s.time / s.duration >= C.events.graceFraction &&
      timeLeft > C.events.cutoffRemainingSec &&
      s.pendingEmergencies.length === 0 &&
      s.activeEmergencies.length < 2
    ) {
      const kind = this.pickKind();
      this.queueEmergency(kind);

      // Occasional simultaneous emergency during Monsoon / Last Night (max 2 total)
      const allowPair = !this.simultaneousUsed && s.phase >= 1 && timeLeft > 30 && this.host.rng() < 0.45;
      if (allowPair) {
        this.simultaneousUsed = true;
        const paired = this.pickComplementaryKind(kind);
        this.queueEmergency(paired);
        this.host.say('SIMULTANEOUS ALERT: Dual incidents emerging — prioritize response!', 'warn', 'Range Officer: Multiple alerts incoming across the division.');
      }

      const span = C.events.maxIntervalSec - C.events.minIntervalSec;
      const scale = s.duration < 120 ? 0.65 : 1;
      this.nextEventAt = s.time + (C.events.minIntervalSec + this.host.rng() * span) * scale;
    }
  }

  private pickKind(): EmergencyKind {
    const s = this.host.s;
    const pool: EmergencyKind[] =
      s.phase === 0
        ? ['civilian_gathering', 'false_sighting', 'fallen_trees']
        : s.phase === 1
          ? ['monsoon_damage', 'fallen_trees', 'civilian_gathering', 'drone_interference', 'power_failure', 'false_sighting']
          : ['press_crew', 'power_failure', 'drone_interference', 'monsoon_damage', 'civilian_gathering', 'false_sighting'];
    return pool[Math.floor(this.host.rng() * pool.length)];
  }

  private pickComplementaryKind(first: EmergencyKind): EmergencyKind {
    const comms: EmergencyKind[] = ['drone_interference', 'power_failure', 'false_sighting'];
    const field: EmergencyKind[] = ['press_crew', 'civilian_gathering', 'fallen_trees'];
    const pool = comms.includes(first) ? field : comms;
    return pool[Math.floor(this.host.rng() * pool.length)];
  }

  private pickLocation(kind: EmergencyKind): Vec {
    const s = this.host.s;
    for (let tries = 0; tries < 120; tries++) {
      const x = 3 + Math.floor(this.host.rng() * (cols - 6));
      const y = 2 + Math.floor(this.host.rng() * (rows - 4));
      const t = s.terrain[idx(x, y)];
      if (isSolid(t) || this.host.blocked[idx(x, y)]) continue;
      if (dist({ x, y }, CRATE) < 3.5) continue;
      if (kind === 'civilian_gathering' || kind === 'press_crew') {
        if (t !== 'road' && t !== 'grass') continue;
      }
      if (kind === 'monsoon_damage' || kind === 'fallen_trees') {
        if (t !== 'forest' && t !== 'grass') continue;
        if (dist({ x, y }, s.tiger) < 3) continue;
      }
      return { x, y };
    }
    return { x: 14, y: 12 };
  }

  private queueEmergency(kind: EmergencyKind) {
    const loc = this.pickLocation(kind);
    const copy = EVENT_COPY[kind];
    const warnTime = C.events.warningSeconds;
    this.host.s.pendingEmergencies.push({
      id: this.host.nextId(),
      kind,
      title: copy.title,
      warning: copy.warning,
      x: loc.x,
      y: loc.y,
      countdown: warnTime,
      maxCountdown: warnTime,
    });
    this.host.say(copy.warning, 'warn');
    this.host.s.cues.push('event');
  }

  private exitsStillReachable(extra: Vec): boolean {
    const s = this.host.s;
    const ex = idx(extra.x, extra.y);
    return findPath(
      { x: Math.round(s.tiger.x), y: Math.round(s.tiger.y) },
      this.host.exits,
      (i) => (isSolid(s.terrain[i]) || this.host.blocked[i] || i === ex ? Infinity : 1),
    ).reached;
  }

  private executeEmergency(p: PendingEmergency) {
    const s = this.host.s;
    s.telemetry.emergencies.push({ t: s.time, kind: p.kind, title: p.title });

    switch (p.kind) {
      case 'monsoon_damage':
      case 'fallen_trees': {
        const count = p.kind === 'monsoon_damage' ? 2 : 1;
        let placed = 0;
        for (let dy = -1; dy <= 1 && placed < count; dy++) {
          for (let dx = -1; dx <= 1 && placed < count; dx++) {
            const cx = p.x + dx;
            const cy = p.y + dy;
            if (cx < 1 || cy < 1 || cx >= cols - 1 || cy >= rows - 1) continue;
            const i = idx(cx, cy);
            const before = s.terrain[i];
            if (before !== 'grass' && before !== 'forest') continue;
            if (this.host.blocked[i] || dist({ x: cx, y: cy }, s.tiger) < 2.2 || dist({ x: cx, y: cy }, CRATE) < 3) continue;
            if (s.civilians.some((c) => c.state !== 'safe' && dist(c, { x: cx, y: cy }) < 1.5)) continue;
            s.terrain[i] = 'fallen';
            if (!this.host.crateReachable() || !this.exitsStillReachable({ x: cx, y: cy })) {
              s.terrain[i] = before;
              continue;
            }
            placed++;
          }
        }
        s.activeEmergencies.push({
          id: this.host.nextId(),
          kind: p.kind,
          title: p.title,
          detail: placed > 0 ? `${placed} trail block${placed > 1 ? 's' : ''} near (${p.x},${p.y}).` : 'Wind gusts passed without blocking trails.',
          ttl: 6,
          max: 6,
          x: p.x,
          y: p.y,
        });
        s.effects.push({ kind: 'event', x: p.x, y: p.y, t: 0, radius: 2.5 });
        if (p.kind === 'monsoon_damage') s.cues.push('thunder');
        this.host.say(
          placed > 0 ? `${p.title}: ${placed} fallen tree${placed > 1 ? 's' : ''} blocked secondary path.` : `${p.title}: canopy held firm.`,
          'warn',
          'Forest Officer: Windfall reported — check alternate forest corridors.',
        );
        break;
      }

      case 'civilian_gathering': {
        this.host.spawnCiviliansNear(p.x, p.y, 2, false);
        s.activeEmergencies.push({
          id: this.host.nextId(),
          kind: p.kind,
          title: p.title,
          detail: 'Use Megaphone (5) to move crowd to shelter.',
          ttl: 8,
          max: 8,
          x: p.x,
          y: p.y,
        });
        s.effects.push({ kind: 'event', x: p.x, y: p.y, t: 0, radius: 3 });
        this.host.say('Residents gathered on the village road. Megaphone them to safety.', 'warn', 'Chennai Police: Crowd forming near perimeter road — dispatch Megaphone.');
        break;
      }

      case 'press_crew': {
        this.host.spawnCiviliansNear(p.x, p.y, 1, true);
        s.activeEmergencies.push({
          id: this.host.nextId(),
          kind: p.kind,
          title: p.title,
          detail: 'Press crew advancing toward tiger — Megaphone immediately!',
          ttl: 9,
          max: 9,
          x: p.x,
          y: p.y,
        });
        s.effects.push({ kind: 'event', x: p.x, y: p.y, t: 0, radius: 3 });
        this.host.say('Press crew entered the sector chasing photos!', 'bad', 'Police Dispatch: Reporters crossed the cordon — clear them with Megaphone!');
        break;
      }

      case 'drone_interference': {
        s.droneInterferenceTtl = 8;
        s.activeEmergencies.push({
          id: this.host.nextId(),
          kind: p.kind,
          title: p.title,
          detail: 'Drone radius reduced by 35% for 8s; track footprints.',
          ttl: 8,
          max: 8,
        });
        this.host.say('Storm static: Drone scan radius reduced for 8s.', 'warn', 'Drone Operator: Heavy signal scatter — switching to short-range sweep.');
        break;
      }

      case 'power_failure': {
        s.powerFailureTtl = 7;
        s.activeEmergencies.push({
          id: this.host.nextId(),
          kind: p.kind,
          title: p.title,
          detail: 'Floodlights dimmed by 35% for 7s — rely on Barricades & Calm.',
          ttl: 7,
          max: 7,
        });
        this.host.say('Grid brownout: Floodlights at 65% output for 7s.', 'warn', 'Field Control: Backup generators cycling — barricades remain solid.');
        break;
      }

      case 'false_sighting': {
        s.pings.unshift({
          x: p.x,
          y: p.y,
          ttl: 5,
          max: 5,
          unverified: true,
          label: 'unverified call',
        });
        s.pings.length = Math.min(s.pings.length, 4);
        s.activeEmergencies.push({
          id: this.host.nextId(),
          kind: p.kind,
          title: p.title,
          detail: 'Unverified report — confirm with Drone before spending Bait.',
          ttl: 5,
          max: 5,
          x: p.x,
          y: p.y,
        });
        this.host.say('Conflicting sighting called in — verify with Drone before committing.', 'info', 'Range Officer: Multiple phone reports — trust Drone telemetry.');
        break;
      }
    }
  }
}
