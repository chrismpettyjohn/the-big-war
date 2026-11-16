import { describe, expect, test } from 'bun:test';
import type { Tile } from '@the-big-war/client/game/map/map.types';
import { visibleTileRange } from '@the-big-war/client/render/terrain-layer';
import { NEUTRAL_OWNER } from '@the-big-war/client/game/empire/empire.constants';
import type { TileGrid } from '@the-big-war/game-engine/world-tile/world-tile.types';
import { tileToPixel, makeGrid } from '@the-big-war/game-engine/world-tile/world-tile.service';

function makeCellGrid(width: number, height: number): TileGrid<Tile> {
  return makeGrid<Tile>(width, height, tile => ({
    x: tile.x,
    y: tile.y,
    terrain: 'plain',
    biome: 'temperate',
    owner: NEUTRAL_OWNER,
    building: null,
  }));
}

describe('visibleTileRange', () => {
  test('returns null when the rect misses the grid entirely', () => {
    const grid = makeCellGrid(8, 6);
    
    const range = visibleTileRange(grid, 32, -100000, -100000, -99900, -99900);
    expect(range).toBeNull();
  });

  test('clamps the range to grid bounds', () => {
    const grid = makeCellGrid(8, 6);
    const range = visibleTileRange(grid, 32, -10000, -10000, 10000, 10000);
    expect(range).toEqual({ minX: 0, maxX: 7, minY: 0, maxY: 5 });
  });

  test('a rect around one tile centre includes that tile', () => {
    const grid = makeCellGrid(20, 20);
    const center = tileToPixel({ x: 10, y: 8 }, 32);
    const range = visibleTileRange(grid, 32, center.x - 1, center.y - 1, center.x + 1, center.y + 1);
    expect(range).not.toBeNull();
    if (!range) return;
    expect(range.minX).toBeLessThanOrEqual(10);
    expect(range.maxX).toBeGreaterThanOrEqual(10);
    expect(range.minY).toBeLessThanOrEqual(8);
    expect(range.maxY).toBeGreaterThanOrEqual(8);
  });
});

