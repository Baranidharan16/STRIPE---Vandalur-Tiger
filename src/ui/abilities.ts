import { Construction, Drumstick, Lightbulb, Megaphone, Radar, Syringe, type LucideIcon } from 'lucide-react';
import type { AbilityId } from '../game/types';

export const ABILITY_META: { id: AbilityId; name: string; icon: LucideIcon; does: string; cost: string }[] = [
  { id: 'drone', name: 'Drone', icon: Radar, does: 'Lifts the fog to find the tiger', cost: 'Rotor noise adds fear' },
  { id: 'light', name: 'Floodlight', icon: Lightbulb, does: 'Tiger routes around the light', cost: 'Adds fear if it is inside' },
  { id: 'barricade', name: 'Barricade', icon: Construction, does: 'Blocks 3 tiles. Q to rotate', cost: 'Scares it if placed close' },
  { id: 'bait', name: 'Bait', icon: Drumstick, does: 'Lures the tiger, +26 trust', cost: 'Useless while it panics' },
  { id: 'megaphone', name: 'Megaphone', icon: Megaphone, does: 'Sends residents to shelters', cost: 'Loud: +fear if tiger is near' },
  { id: 'calm', name: 'Vet Calm', icon: Syringe, does: 'Zone that drains fear fast', cost: 'Only 3, long recharge' },
];
