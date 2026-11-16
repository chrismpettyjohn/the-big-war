import type { ShipId } from '../game/ship/ship.types';
import type { BuildingKind } from '../game/building/building.types';
import type { TileCoord } from '@the-big-war/game-engine/world-tile/world-tile.types';

export interface PlacementGhost {
  readonly tile: TileCoord;
  readonly kind: BuildingKind;
  readonly valid: boolean;
}

export interface SpawnPlot {
  readonly tile: TileCoord;
  readonly color: number;
  readonly own: boolean;
}

export interface OverlayState {
  
  selected: TileCoord | null;
  
  hovered: TileCoord | null;
  
  cannonFrom: TileCoord | null;
  
  cannonRange: number;
  
  cannonTarget: TileCoord | null;

  ghost: PlacementGhost | null;

  spawnPlots: readonly SpawnPlot[];

  selectedShip: ShipId | null;

}
