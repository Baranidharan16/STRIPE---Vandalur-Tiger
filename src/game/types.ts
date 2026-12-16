export type Mode = 'standard' | 'demo';
export type Terrain = 'grass' | 'forest' | 'road' | 'building' | 'water' | 'shelter' | 'exit' | 'crate' | 'fallen';
export type AbilityId = 'drone' | 'light' | 'barricade' | 'bait' | 'megaphone' | 'calm';
export type Outcome = 'rescued' | 'timeout' | 'escaped' | 'meltdown' | 'civilians';
export type Intent = 'resting' | 'escaping' | 'baited' | 'eating' | 'crate' | 'panic';
export interface Vec { x: number; y: number }

export interface Tiger extends Vec {
  stress: number; trust: number; path: Vec[]; intent: Intent;
  heading: number; moving: boolean; prowlClock: number; repathClock: number;
  eatClock: number; escapeHold: number; meltdownHold: number; printClock: number;
}
export interface Civilian extends Vec {
  id: number; path: Vec[]; state: 'wander' | 'flee' | 'evac' | 'safe'; think: number; press: boolean;
}
export interface Zone extends Vec { id: number; radius: number; ttl: number; max: number }
export interface Bait extends Vec { id: number; ttl: number; max: number }
export interface Barricade { id: number; cells: Vec[]; ttl: number; max: number }
export interface Footprint extends Vec { ttl: number; heading: number }
export interface Effect extends Vec { kind: AbilityId; t: number; radius: number }
export interface AbilityState { charges: number; cooldown: number }
export interface FeedItem { id: number; t: number; text: string; tone: 'info' | 'good' | 'warn' | 'bad' }
export type SoundCue = AbilityId | 'eat' | 'alarm' | 'phase' | 'win' | 'lose' | 'deny';

export interface GameState {
  mode: Mode; duration: number; time: number; phase: number;
  outcome: Outcome | null;
  terrain: Terrain[];
  tiger: Tiger;
  civilians: Civilian[];
  safety: number;
  lights: Zone[]; scans: Zone[]; calms: Zone[];
  baits: Bait[]; barricades: Barricade[];
  footprints: Footprint[]; effects: Effect[];
  abilities: Record<AbilityId, AbilityState>;
  feed: FeedItem[];
  cues: SoundCue[];
  visible: Uint8Array;
  stressIntegral: number;
  baitsEaten: number;
  abilitiesUsed: number;
}
export interface Score {
  total: number; rank: string;
  lines: { label: string; points: number; max: number }[];
}
