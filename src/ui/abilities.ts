import { Construction, Drumstick, Lightbulb, Megaphone, Radar, Syringe, type LucideIcon } from 'lucide-react';
import type { AbilityId } from '../game/types';

export const ABILITY_META: { id: AbilityId; name: string; icon: LucideIcon; does: string; cost: string }[] = [
  { id: 'drone', name: 'Drone', icon: Radar, does: 'Lifts fog & refreshes Tactical Foresight', cost: 'Rotor noise adds +5 Fear if close' },
  { id: 'light', name: 'Floodlight', icon: Lightbulb, does: 'Makes corridor expensive for tiger', cost: '+7 Fear/s & -2 Trust/s if inside; ignored in panic' },
  { id: 'barricade', name: 'Barricade', icon: Construction, does: 'Blocks 3 tiles for 24s (Q rotates)', cost: '+9 Fear if placed within 4 tiles' },
  { id: 'bait', name: 'Bait', icon: Drumstick, does: 'Lures tiger, +26 Trust if spaced out', cost: 'Ignored in panic; diminished trust if satiated' },
  { id: 'megaphone', name: 'Megaphone', icon: Megaphone, does: 'Evacuates residents & press to shelters', cost: '+9 Fear if tiger is within 6 tiles' },
  { id: 'calm', name: 'Vet Calm', icon: Syringe, does: 'Drops Fear fast & restores Trust', cost: 'Only 3 charges (2 in Crisis), 14s recharge' },
];
