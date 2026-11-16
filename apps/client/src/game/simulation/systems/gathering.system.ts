import { markTile } from '../../map/world-index.service';
import type { GameState } from '../../state/state.types';
import type { Tile, Terrain } from '../../map/map.types';
import type { EmpireId } from '../../empire/empire.types';
import { refillUnlimited } from '../../empire/empire.service';
import type { Gatherer } from '../../building/building.types';
import { lerp } from '@the-big-war/game-engine/math/math.service';
import { GATHERED_TERRAIN } from '../../building/building.constants';
import { allBuildingCells, ownedCells } from '../../map/world-index.service';
import { resolveModifier } from '@the-big-war/game-engine/modifier/modifier.service';
import type { TileCoord } from '@the-big-war/game-engine/world-tile/world-tile.types';
import { distance, gridAt } from '@the-big-war/game-engine/world-tile/world-tile.service';

type ResourceCache = Map<string, readonly Tile[]>;

export function stepGathering(state: GameState, dt: number): void {
  const gather = state.config.gather;
  const resources: ResourceCache = new Map();
  for (const cell of allBuildingCells(state)) {
    const building = cell.building;
    if (!building || building.buildRemaining > 0) continue;
    const terrain = GATHERED_TERRAIN[building.kind];
    if (!terrain) continue;
    const empire = state.empires[cell.owner];
    if (!empire || !empire.alive) continue;
    const home = { x: cell.x, y: cell.y };
    const goldPerLoad = terrain === 'ore' ? gather.oreGoldPerLoad : gather.goldPerLoad;
    while (building.gatherers.length < gather.workersPerBuilding) {
      building.gatherers.push({ pos: home, target: null, phase: 'idle', progress: 0, duration: 0 });
    }
    for (const gatherer of building.gatherers) {
      const delivered = stepGatherer(state, resources, gatherer, home, cell.owner, terrain, dt);
      if (delivered <= 0) continue;
      empire.gold += resolveModifier(delivered * goldPerLoad, empire.bonuses.goldIncome);
      refillUnlimited(empire);
    }
  }
}

function stepGatherer(
  state: GameState,
  resources: ResourceCache,
  gatherer: Gatherer,
  home: TileCoord,
  owner: EmpireId,
  terrain: Terrain,
  dt: number,
): number {
  const gather = state.config.gather;
  if (gatherer.phase === 'idle') {
    const target = nearestResource(resourcesOf(state, resources, owner, terrain), home, terrain);
    if (!target) {
      gatherer.pos = home;
      return 0;
    }
    gatherer.target = target;
    startLeg(gatherer, 'outbound', distance(home, target) * gather.walkSecondsPerTile);
  }

  gatherer.progress += dt;
  const target = gatherer.target!;
  const t = gatherer.duration > 0 ? Math.min(1, gatherer.progress / gatherer.duration) : 1;
  if (gatherer.phase === 'outbound') gatherer.pos = lerpTile(home, target, t);
  else if (gatherer.phase === 'returning') gatherer.pos = lerpTile(target, home, t);
  if (gatherer.progress < gatherer.duration) return 0;

  switch (gatherer.phase) {
    case 'outbound': {
      const cell = gridAt(state.grid, target);
      if (!cell || cell.terrain !== terrain || cell.owner !== owner) {
        gatherer.phase = 'idle';
        return 0;
      }
      startLeg(gatherer, 'working', gather.workSeconds);
      return 0;
    }
    case 'working': {
      const cell = gridAt(state.grid, target);
      if (!cell || cell.terrain !== terrain) {
        gatherer.phase = 'idle';
        return 0;
      }
      harvest(state, cell);
      startLeg(gatherer, 'returning', distance(home, target) * gather.walkSecondsPerTile);
      return 0;
    }
    case 'returning':
      gatherer.pos = home;
      gatherer.target = null;
      gatherer.phase = 'idle';
      return 1;
    default:
      return 0;
  }
}

function startLeg(gatherer: Gatherer, phase: Gatherer['phase'], duration: number): void {
  gatherer.phase = phase;
  gatherer.progress = 0;
  gatherer.duration = duration;
}

function harvest(state: GameState, cell: Tile): void {
  cell.harvested = (cell.harvested ?? 0) + 1;
  markTile(state, cell);
  const loads = cell.terrain === 'ore' ? state.config.gather.oreLoadsPerTile : state.config.gather.loadsPerTile;
  if (cell.harvested < loads) return;
  cell.terrain = 'plain';
  cell.harvested = 0;
}

function resourcesOf(state: GameState, resources: ResourceCache, owner: EmpireId, terrain: Terrain): readonly Tile[] {
  const key = `${owner}:${terrain}`;
  let cells = resources.get(key);
  if (!cells) {
    cells = ownedCells(state, owner).filter(cell => cell.terrain === terrain && !cell.building);
    resources.set(key, cells);
  }
  return cells;
}

function nearestResource(cells: readonly Tile[], home: TileCoord, terrain: Terrain): TileCoord | null {
  let best: TileCoord | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const cell of cells) {
    if (cell.terrain !== terrain || cell.building) continue;
    const d = distance(home, cell);
    if (d < bestDistance) {
      best = { x: cell.x, y: cell.y };
      bestDistance = d;
    }
  }
  return best;
}

function lerpTile(a: TileCoord, b: TileCoord, t: number): TileCoord {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}
