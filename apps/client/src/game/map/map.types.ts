import type { WorldIndex } from './world-index.types';
import type { EmpireId } from '../empire/empire.types';
import type { Building } from '../building/building.types';
import type { TileGrid } from '@the-big-war/game-engine/world-tile/world-tile.types';

export type Terrain = 'plain' | 'forest' | 'mountain' | 'ore' | 'water';

export type Biome = 'temperate' | 'steppe' | 'desert' | 'tundra' | 'taiga' | 'jungle' | 'swamp' | 'volcanic';

export type MapPreset =
  | 'continents'
  | 'pangaea'
  | 'twin_continents'
  | 'archipelago'
  | 'inland_sea'
  | 'atoll_ring'
  | 'river_delta'
  | 'straits'
  | 'skull'
  | 'snake'
  | 'crescent';

export interface WorldLabels {
  readonly landmass: Int32Array;
  readonly waterBody: Int32Array;
  readonly landSizes: readonly number[];
  readonly waterSizes: readonly number[];
}

export interface Tile {
  readonly x: number;
  readonly y: number;
  terrain: Terrain;
  readonly biome: Biome;

  owner: EmpireId;

  harvested?: number;
  road?: boolean;
  building: Building | null;
}

export type MapGrid = TileGrid<Tile>;

export interface WorldSlice {
  grid: MapGrid;
  map: WorldLabels;
  readonly index: WorldIndex;
  landTileCount: number;
}
