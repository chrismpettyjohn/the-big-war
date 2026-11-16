import { MAP_SHAPE } from './map.constants';
import { isClaimable, isWater } from './terrain.service';
import type { Tile, MapGrid, WorldLabels } from './map.types';
import { gridAt, gridIndex, neighbors } from '@the-big-war/game-engine/world-tile/world-tile.service';

export function portWaterBody(grid: MapGrid, labels: WorldLabels, cell: Tile): number {
  if (!isClaimable(cell.terrain)) return -1;
  let best = -1;
  for (const tile of neighbors(cell)) {
    const next = gridAt(grid, tile);
    if (!next || !isWater(next.terrain)) continue;
    const body = labels.waterBody[gridIndex(grid, tile.x, tile.y)]!;
    if (labels.waterSizes[body]! < MAP_SHAPE.portMinWater) continue;
    if (best === -1 || labels.waterSizes[body]! > labels.waterSizes[best]!) best = body;
  }
  return best;
}

export function isPortSite(grid: MapGrid, labels: WorldLabels, cell: Tile): boolean {
  return cell.building === null && portWaterBody(grid, labels, cell) !== -1;
}
