import type { TileCoord } from './world-tile.types';

export const DIRECTIONS: readonly TileCoord[] = [
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
];
