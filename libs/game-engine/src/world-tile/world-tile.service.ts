import { DIRECTIONS } from './world-tile.constants';
import type { TileCoord, TileGrid, Pixel } from './world-tile.types';

export function neighbor(tile: TileCoord, direction: number): TileCoord {
  const dir = DIRECTIONS[direction];
  if (!dir) return { x: tile.x, y: tile.y };
  return { x: tile.x + dir.x, y: tile.y + dir.y };
}

export function neighbors(tile: TileCoord): TileCoord[] {
  return DIRECTIONS.map(dir => ({ x: tile.x + dir.x, y: tile.y + dir.y }));
}

export function isTileInt(tile: TileCoord): boolean {
  return Number.isInteger(tile.x) && Number.isInteger(tile.y);
}

export function distance(a: TileCoord, b: TileCoord): number {
  return Math.max(0, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) - 1e-9));
}

export function tileRound(frac: TileCoord): TileCoord {
  return { x: Math.round(frac.x) + 0, y: Math.round(frac.y) + 0 };
}

export function tileToPixel(tile: TileCoord, size: number): Pixel {
  return { x: (tile.x + 0.5) * size, y: (tile.y + 0.5) * size };
}

export function pixelToTileFractional(pixel: Pixel, size: number): TileCoord {
  return { x: pixel.x / size - 0.5, y: pixel.y / size - 0.5 };
}

export function pixelToTile(pixel: Pixel, size: number): TileCoord {
  return { x: Math.floor(pixel.x / size) + 0, y: Math.floor(pixel.y / size) + 0 };
}

export function tileCorners(center: Pixel, size: number): Pixel[] {
  const half = size / 2;
  return [
    { x: center.x - half, y: center.y - half },
    { x: center.x + half, y: center.y - half },
    { x: center.x + half, y: center.y + half },
    { x: center.x - half, y: center.y + half },
  ];
}

export function cornerPoints(center: Pixel, size: number): number[] {
  return tileCorners(center, size).flatMap(corner => [corner.x, corner.y]);
}

export function ring(center: TileCoord, radius: number): TileCoord[] {
  if (radius <= 0) return [{ x: center.x, y: center.y }];
  const results: TileCoord[] = [];
  for (let r = -radius; r <= radius; r++) {
    for (let x = -radius; x <= radius; x++) {
      const tile = { x: center.x + x, y: center.y + r };
      if (distance(center, tile) === radius) results.push(tile);
    }
  }
  return results;
}

export function area(center: TileCoord, radius: number): TileCoord[] {
  if (radius <= 0) return [{ x: center.x, y: center.y }];
  const rings: TileCoord[][] = Array.from({ length: radius + 1 }, () => []);
  for (let r = -radius; r <= radius; r++) {
    for (let x = -radius; x <= radius; x++) {
      const tile = { x: center.x + x, y: center.y + r };
      const gap = distance(center, tile);
      if (gap <= radius) rings[gap]!.push(tile);
    }
  }
  return rings.flat();
}

export function gridInBounds<T>(grid: TileGrid<T>, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

export function gridIndex<T>(grid: TileGrid<T>, x: number, y: number): number {
  return y * grid.width + x;
}

export function gridAt<T>(grid: TileGrid<T>, tile: TileCoord): T | undefined {
  if (!gridInBounds(grid, tile.x, tile.y)) return undefined;
  return grid.cells[gridIndex(grid, tile.x, tile.y)];
}

export function gridCoord<T>(grid: TileGrid<T>, index: number): TileCoord {
  return { x: index % grid.width, y: Math.floor(index / grid.width) };
}

export function makeGrid<T>(width: number, height: number, fill: (tile: TileCoord) => T): TileGrid<T> {
  const cells: T[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) cells.push(fill({ x, y }));
  }
  return { width, height, cells };
}
