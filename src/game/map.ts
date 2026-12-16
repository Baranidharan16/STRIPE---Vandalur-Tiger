import { CONFIG } from './config';
import type { Terrain, Vec } from './types';

const ROWS = [
  'BBBBTTT..rTTTTEETTTTr...BBBB',
  'B.BBTTT..rTTTT..TTTTr....B.B',
  'B...TTT..rTTT...TTTTr..S...B',
  '....TT...r......TTT.r......B',
  '.S.......r...TT.....r..BBB.E',
  '.....BBB.r..TTTT....r..BBB.E',
  'rrrrrrrrrrrrTTTTrrrrrrrrrrrr',
  '.........r..TTTTT...r.......',
  '.TTT.....r.TTTTTT...r..TTT..',
  '.TCT.....r.TTTTTT...r..TTTT.',
  '.T.T.....r..TTTTT...r..TTTT.',
  '.........r...TTT....r...TT..',
  'rrrrrrrrrrrrrrrrrrrrrrrrrrrr',
  'E..BBB...r....WWWW..r......E',
  'E..BBB...r...WWWWWW.r.BBB..E',
  '......TT.r...WWWWWW.r.BBB...',
  'BB.S.TTTTr....WWWW..r....S.B',
  'BBB..TTTTr..EE......r...BBBB',
];
const KEY: Record<string, Terrain> = {
  '.': 'grass', T: 'forest', r: 'road', B: 'building', W: 'water', S: 'shelter', E: 'exit', C: 'crate',
};

export function buildTerrain(): Terrain[] {
  const { cols, rows } = CONFIG.grid;
  if (ROWS.length !== rows || ROWS.some((r) => r.length !== cols)) throw new Error('bad map size');
  return ROWS.join('').split('').map((c) => KEY[c]);
}
export const CRATE: Vec = { x: 2, y: 9 };
/** Tiger spawn candidates. Live Demo always uses the first. */
export const SPAWNS: Vec[] = [{ x: 14, y: 8 }, { x: 13, y: 10 }, { x: 15, y: 7 }, { x: 17, y: 3 }, { x: 21, y: 9 }];
export const isSolid = (t: Terrain) => t === 'building' || t === 'water' || t === 'fallen';
