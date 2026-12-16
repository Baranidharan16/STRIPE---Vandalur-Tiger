export type Mode = 'standard' | 'demo' | 'crisis';
export type Terrain = 'grass' | 'forest' | 'road' | 'building' | 'water' | 'shelter' | 'exit' | 'crate' | 'fallen';
export type AbilityId = 'drone' | 'light' | 'barricade' | 'bait' | 'megaphone' | 'calm';
export type Outcome = 'rescued' | 'timeout' | 'escaped' | 'meltdown' | 'civilians';

export type Intent =
  | 'resting'
  | 'explore'
  | 'seek_shelter'
  | 'follow_food'
  | 'avoid_threats'
  | 'escape_city'
  | 'accept_rescue'
  | 'eating'
  | 'panic';

export interface Vec { x: number; y: number }

export interface TigerDecision {
  chosen: Intent;
  scores: Partial<Record<Intent, number>>;
  summary: string;
  drivers: string[];
}

export interface Tiger extends Vec {
  stress: number;
  trust: number;
  satiation: number;
  path: Vec[];
  intent: Intent;
  intentHold: number;
  heading: number;
  moving: boolean;
  prowlClock: number;
  repathClock: number;
  eatClock: number;
  escapeHold: number;
  meltdownHold: number;
  printClock: number;
  recentBaitPenalty: number;
  lastBaitTime: number;
  decision: TigerDecision;
}

export interface Civilian extends Vec {
  id: number;
  path: Vec[];
  state: 'wander' | 'flee' | 'evac' | 'safe';
  think: number;
  press: boolean;
}

export interface Zone extends Vec { id: number; radius: number; ttl: number; max: number }
export interface Bait extends Vec { id: number; ttl: number; max: number }
export interface Barricade { id: number; cells: Vec[]; ttl: number; max: number }
export interface Footprint extends Vec { ttl: number; heading: number }
export interface Effect extends Vec { kind: AbilityId | 'event'; t: number; radius: number }
export interface AbilityState { charges: number; cooldown: number }
export interface FeedItem { id: number; t: number; text: string; tone: 'info' | 'good' | 'warn' | 'bad'; radio?: string }
export type SoundCue =
  | AbilityId
  | 'eat'
  | 'alarm'
  | 'phase'
  | 'win'
  | 'lose'
  | 'deny'
  | 'event'
  | 'thunder'
  | 'tick';

export type EmergencyKind =
  | 'monsoon_damage'
  | 'fallen_trees'
  | 'civilian_gathering'
  | 'press_crew'
  | 'drone_interference'
  | 'power_failure'
  | 'false_sighting';

export interface PendingEmergency {
  id: number;
  kind: EmergencyKind;
  title: string;
  warning: string;
  x: number;
  y: number;
  countdown: number;
  maxCountdown: number;
}

export interface ActiveEmergency {
  id: number;
  kind: EmergencyKind;
  title: string;
  detail: string;
  ttl: number;
  max: number;
  x?: number;
  y?: number;
}

export interface AcousticPing extends Vec {
  ttl: number;
  max: number;
  unverified?: boolean;
  label: string;
}

export interface ObservedTiger {
  x: number;
  y: number;
  time: number;
  stress: number;
  trust: number;
  intent: Intent;
  heading: number;
  path: Vec[];
  decision: TigerDecision;
}

export interface TelemetrySample {
  t: number;
  stress: number;
  trust: number;
  safety: number;
  tigerX: number;
  tigerY: number;
  intent: Intent;
  visible: boolean;
}

export interface ActionRecord {
  id: number;
  t: number;
  ability: AbilityId;
  x: number;
  y: number;
  vertical: boolean;
  tigerVisibleAtCast: boolean;
  distToTiger: number;
  stressBefore: number;
  stressAfter: number;
  trustBefore: number;
  trustAfter: number;
  safetyBefore: number;
  safetyAfter: number;
  civsAffected: number;
  scoreImpact: number;
  note: string;
}

export interface EmergencyRecord {
  t: number;
  kind: EmergencyKind;
  title: string;
}

export interface ReplayFrame {
  t: number;
  tigerX: number;
  tigerY: number;
  heading: number;
  intent: Intent;
  stress: number;
  trust: number;
  baits: Vec[];
  lights: Vec[];
  calms: Vec[];
  scans: Vec[];
  barricades: Vec[][];
}

export interface Telemetry {
  samples: TelemetrySample[];
  actions: ActionRecord[];
  emergencies: EmergencyRecord[];
  replay: ReplayFrame[];
  lastSampleTime: number;
  lastReplayTime: number;
}

export interface ForesightAlternative {
  intent: Intent;
  probability: number;
}

export interface ForesightPreview {
  valid: boolean;
  invalidReason: string | null;
  ability: AbilityId;
  x: number;
  y: number;
  predictedPath: Vec[];
  baselinePath: Vec[];
  fearDelta: number;
  trustDelta: number;
  civilianRisk: 'Low' | 'Moderate' | 'High';
  exposedCivilians: number;
  primaryIntent: Intent;
  alternatives: ForesightAlternative[];
  confidence: number;
  confidenceLabel: 'High' | 'Moderate' | 'Low';
  observedSource: 'live' | 'stale' | 'acoustic' | 'none';
  uncertaintyReason: string;
  summary: string;
}

export interface GameState {
  mode: Mode;
  duration: number;
  time: number;
  phase: number;
  outcome: Outcome | null;
  terrain: Terrain[];
  tiger: Tiger;
  civilians: Civilian[];
  safety: number;
  lights: Zone[];
  scans: Zone[];
  calms: Zone[];
  baits: Bait[];
  barricades: Barricade[];
  footprints: Footprint[];
  effects: Effect[];
  abilities: Record<AbilityId, AbilityState>;
  feed: FeedItem[];
  cues: SoundCue[];
  visible: Uint8Array;
  disturbance: Float32Array;
  pendingEmergencies: PendingEmergency[];
  activeEmergencies: ActiveEmergency[];
  pings: AcousticPing[];
  lastKnownTiger: ObservedTiger | null;
  droneInterferenceTtl: number;
  powerFailureTtl: number;
  recentInterventionClock: number;
  stressIntegral: number;
  baitsEaten: number;
  abilitiesUsed: number;
  telemetry: Telemetry;
}

export interface Score {
  total: number;
  rank: string;
  lines: { label: string; points: number; max: number }[];
}
