import type { Tile } from '../map/map.types';
import type { EmpireId } from '../empire/empire.types';
import type { TileCoord } from '@the-big-war/game-engine/world-tile/world-tile.types';

export type BuildingId = number;

export type BuildingKind =
  | 'city'
  | 'market'
  | 'lumberjack'
  | 'miner'
  | 'farm'
  | 'lab'
  | 'port'
  | 'fishery'
  | 'barracks'
  | 'cannon'
  | 'trench'
  | 'battery'
  | 'factory';

export type GathererPhase = 'idle' | 'outbound' | 'working' | 'returning';

export interface Gatherer {
  pos: TileCoord;
  target: TileCoord | null;
  phase: GathererPhase;

  progress: number;
  duration: number;
}

export type WalkerPhase = 'outbound' | 'building' | 'returning';

export interface Walker {
  readonly site: BuildingId;
  readonly empire: EmpireId;
  readonly path: readonly number[];

  pos: TileCoord;
  phase: WalkerPhase;
  leg: number;
  progress: number;
}

export interface Building {
  readonly id: BuildingId;
  readonly kind: BuildingKind;

  level: number;

  cooldown: number;

  growth: number;

  demolishAt: number | null;

  buildRemaining: number;

  gatherers: Gatherer[];

  shipBuild: number;

  shellDamage: number;
}

export interface OwnedBuilding {
  readonly tile: TileCoord;
  readonly cell: Tile;
  readonly building: Building;
}

export interface ConstructionSlice {
  walkers: Walker[];
  nextBuildingId: BuildingId;
}
