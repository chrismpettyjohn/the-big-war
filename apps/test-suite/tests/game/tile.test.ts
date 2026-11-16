import { describe, expect, test } from 'bun:test';
import { DIRECTIONS } from '@the-big-war/game-engine/world-tile/world-tile.constants';
import { area, tileToPixel, distance, gridAt, gridCoord, gridInBounds, gridIndex, tileCorners, tileRound, makeGrid, neighbor, neighbors, pixelToTile, ring } from '@the-big-war/game-engine/world-tile/world-tile.service';

describe('square grid math', () => {
  test('distance is 0 for same cell, symmetric, and rounds Euclid up', () => {
    expect(distance({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(0);
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(3);
    expect(distance({ x: 0, y: 0 }, { x: 1, y: 1 })).toBe(2);
    expect(distance({ x: 3, y: 4 }, { x: 0, y: 0 })).toBe(5);
  });

  test('four neighbours are distance 1 and distinct', () => {
    const ns = neighbors({ x: 2, y: -1 });
    expect(ns.length).toBe(4);
    expect(new Set(ns.map(n => `${n.x},${n.y}`)).size).toBe(4);
    for (const n of ns) expect(distance({ x: 2, y: -1 }, n)).toBe(1);
  });

  test('neighbor uses stable DIRECTIONS order', () => {
    expect(neighbor({ x: 0, y: 0 }, 0)).toEqual({ x: 1, y: 0 });
    expect(neighbor({ x: 0, y: 0 }, 2)).toEqual({ x: -1, y: 0 });
    expect(DIRECTIONS.length).toBe(4);
  });

  test('ring returns cells at exactly the given radius', () => {
    expect(ring({ x: 0, y: 0 }, 0)).toEqual([{ x: 0, y: 0 }]);
    for (const radius of [1, 3]) {
      const cells = ring({ x: 4, y: -2 }, radius);
      expect(cells.length).toBeGreaterThan(0);
      for (const cell of cells) expect(distance({ x: 4, y: -2 }, cell)).toBe(radius);
    }
  });

  test('area is an inclusive disc', () => {
    expect(area({ x: 0, y: 0 }, 0).length).toBe(1);
    expect(area({ x: 0, y: 0 }, 1).length).toBe(5);
    for (const radius of [1, 2, 4]) {
      const cells = area({ x: 1, y: -1 }, radius);
      expect(new Set(cells.map(c => `${c.x},${c.y}`)).size).toBe(cells.length);
      for (const cell of cells) expect(distance({ x: 1, y: -1 }, cell)).toBeLessThanOrEqual(radius);
    }
  });

  test('tileRound snaps fractional coords to the nearest cell', () => {
    expect(tileRound({ x: 0.4, y: -0.2 })).toEqual({ x: 0, y: 0 });
    expect(tileRound({ x: 2.6, y: -1.4 })).toEqual({ x: 3, y: -1 });
  });

  test('tileToPixel / pixelToTile round-trip and axes are orthogonal', () => {
    const size = 20;
    for (const cell of area({ x: 3, y: 3 }, 3)) {
      expect(pixelToTile(tileToPixel(cell, size), size)).toEqual(cell);
    }
    expect(tileToPixel({ x: 0, y: 0 }, 10)).toEqual({ x: 5, y: 5 });
    expect(tileToPixel({ x: 1, y: 0 }, 10)).toEqual({ x: 15, y: 5 });
    expect(tileToPixel({ x: 0, y: 1 }, 10)).toEqual({ x: 5, y: 15 });
  });

  test('tileCorners returns 4 corners of a square of the given side', () => {
    const corners = tileCorners({ x: 100, y: 50 }, 8);
    expect(corners).toEqual([
      { x: 96, y: 46 },
      { x: 104, y: 46 },
      { x: 104, y: 54 },
      { x: 96, y: 54 },
    ]);
  });

  test('grid helpers index, bounds-check and round-trip coords', () => {
    const grid = makeGrid(5, 4, tile => ({ x: tile.x, y: tile.y }));
    expect(grid.cells.length).toBe(20);
    expect(gridIndex(grid, 2, 1)).toBe(7);
    expect(gridAt(grid, { x: 2, y: 1 })).toEqual({ x: 2, y: 1 });
    expect(gridAt(grid, { x: 5, y: 0 })).toBeUndefined();
    expect(gridAt(grid, { x: -1, y: 0 })).toBeUndefined();
    expect(gridInBounds(grid, 4, 3)).toBe(true);
    expect(gridInBounds(grid, 4, 4)).toBe(false);
    expect(gridCoord(grid, 7)).toEqual({ x: 2, y: 1 });
    expect(gridCoord(grid, 19)).toEqual({ x: 4, y: 3 });
  });
});
