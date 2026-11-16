import type { Tile } from '../map/map.types';
import type { Unit } from '../unit/unit.types';
import type { GameState } from '../state/state.types';
import type { EmpireId } from '../empire/empire.types';
import type { Building } from '../building/building.types';
import { gridAt } from '@the-big-war/game-engine/world-tile/world-tile.service';
import type { TileCoord } from '@the-big-war/game-engine/world-tile/world-tile.types';

export function ownTrench(state: GameState, empire: EmpireId, tile: TileCoord): Building | null {
  const cell = gridAt(state.grid, tile);
  const building = cell?.building;
  if (!cell || cell.owner !== empire || !building || building.kind !== 'trench') return null;
  if (building.buildRemaining > 0 || building.demolishAt !== null) return null;
  return building;
}

export function trenchOccupants(state: GameState, cell: Tile): Unit[] {
  const size = state.config.map.tileSize;
  return state.units.filter(
    unit => unit.empire === cell.owner && Math.floor(unit.x / size) === cell.x && Math.floor(unit.y / size) === cell.y,
  );
}

export function trenchSlot(state: GameState, tile: TileCoord, index: number): { x: number; y: number } {
  const size = state.config.map.tileSize;
  const capacity = state.config.trench.capacity;
  const angle = (index / capacity) * Math.PI * 2;
  const radius = size * 0.25;
  return { x: (tile.x + 0.5) * size + Math.cos(angle) * radius, y: (tile.y + 0.5) * size + Math.sin(angle) * radius };
}
