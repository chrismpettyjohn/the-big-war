import type { Unit } from '../unit/unit.types';
import type { EmpireId } from '../empire/empire.types';
import type { BuildingId } from '../building/building.types';
import type { TileCoord } from '@the-big-war/game-engine/world-tile/world-tile.types';

export type ShipId = number;

export type ShipKind = 'transport' | 'battleship' | 'trade';

export interface Ship {
  readonly id: ShipId;
  readonly kind: ShipKind;
  readonly empire: EmpireId;
  readonly homePort: BuildingId;

  hp: number;

  pos: TileCoord;
  next: TileCoord | null;
  progress: number;

  path: number[];
  pathAt: number;

  cooldown: number;

  cargo: Unit[];
  beach: TileCoord | null;
  focus: TileCoord | null;

  destination: TileCoord | null;
  routeTiles: number;
}

export interface CoastTile {
  readonly beach: number;
  readonly water: number;
  readonly body: number;
}

export interface SeaIndex {
  readonly regionOf: Int32Array;
  readonly centres: readonly TileCoord[];
  readonly links: readonly (readonly number[])[];
  readonly coastByBody: ReadonlyMap<number, readonly CoastTile[]>;
  readonly coastByLandmass: ReadonlyMap<number, readonly CoastTile[]>;
}

export interface LandingPlan {
  readonly port: TileCoord;
  readonly coast: CoastTile;
  readonly route: number[];
}

export interface FleetSlice {
  ships: Ship[];
  nextShipId: ShipId;
  shipHash: Map<number, Ship[]>;
  tradeClock: number;
}
