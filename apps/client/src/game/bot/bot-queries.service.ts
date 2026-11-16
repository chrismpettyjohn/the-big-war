import { BOT_TUNING } from './bot.constants';
import type { Tile } from '../map/map.types';
import type { Unit } from '../unit/unit.types';
import { UNIT_STATS } from '../unit/unit.constants';
import { seaIndex } from '../ship/sea-route.service';
import type { Empire } from '../empire/empire.types';
import type { GameState } from '../state/state.types';
import type { EmpireId } from '../empire/empire.types';
import { hasUnlock } from '../research/research.service';
import { NEUTRAL_OWNER } from '../empire/empire.constants';
import type { BuildingKind } from '../building/building.types';
import type { Bot, CannonShot, HostileEdge } from './bot.types';
import { cellAtPixel, hostileUnits } from '../unit/unit.service';
import { GATHERED_TERRAIN } from '../building/building.constants';
import { isProductionBuilding } from '../building/building.service';
import { isPortSite, portWaterBody } from '../map/port-site.service';
import { canAttack, getRelation } from '../diplomacy/diplomacy.service';
import { buildingCellsOf, ownedCells } from '../map/world-index.service';
import { isClaimable, isPassable, isWater } from '../map/terrain.service';
import { clamp, clamp01 } from '@the-big-war/game-engine/math/math.service';
import type { TileCoord } from '@the-big-war/game-engine/world-tile/world-tile.types';
import { atWar, boatsFrom, finishedPorts, hasPort, isBlockaded, isCoastal, portBoatLimit } from '../ship/ship.service';
import { area, distance, gridAt, gridCoord, gridIndex, neighbors } from '@the-big-war/game-engine/world-tile/world-tile.service';

const MAX_COAST_SAMPLES = 400;
const GATHERER_SITE_RADIUS = 3;

export function isFreeSite(cell: Tile): boolean {
  return cell.building === null && cell.terrain === 'plain';
}

export function findSite(state: GameState, empireId: EmpireId, kind: BuildingKind): TileCoord | null {
  const spec = state.config.buildings[kind];
  if (!spec) return null;
  if (spec.requiresResearch !== null) {
    const empire = state.empires[empireId];
    if (!empire || !hasUnlock(empire, `building:${kind}`)) return null;
  }
  if (kind === 'trench') return borderTrenchSite(state, empireId);
  const gathered = GATHERED_TERRAIN[kind];
  if (gathered) return gathererSite(state, empireId, gathered);
  if (kind === 'port') {
    const stranded = strandedLandmass(state, empireId);
    return firstSite(
      state,
      empireId,
      cell =>
        isPassable(cell.terrain) &&
        isPortSite(state.grid, state.map, cell) &&
        (stranded === null || state.map.landmass[gridIndex(state.grid, cell.x, cell.y)] === stranded),
    );
  }
  if (kind === 'fishery') return firstSite(state, empireId, cell => isFreeSite(cell) && isCoastal(state, cell));
  const keepCoast = !hasPort(state, empireId);
  return firstSite(state, empireId, cell => isFreeSite(cell) && !(keepCoast && isPortSite(state.grid, state.map, cell)));
}

function firstSite(state: GameState, empireId: EmpireId, accept: (cell: Tile) => boolean): TileCoord | null {
  const site = ownedCells(state, empireId).find(accept);
  return site ? { x: site.x, y: site.y } : null;
}

function gathererSite(state: GameState, empireId: EmpireId, terrain: Tile['terrain']): TileCoord | null {
  for (const cell of ownedCells(state, empireId)) {
    if (cell.terrain !== terrain || cell.building !== null) continue;
    for (const tile of area(cell, GATHERER_SITE_RADIUS)) {
      const site = gridAt(state.grid, tile);
      if (site && site.owner === empireId && isFreeSite(site)) return { x: site.x, y: site.y };
    }
  }
  return null;
}

export function bordersForeignEmpire(state: GameState, empireId: EmpireId, tile: TileCoord): boolean {
  for (const neighbour of neighbors(tile)) {
    const owner = gridAt(state.grid, neighbour)?.owner;
    if (owner !== undefined && owner !== NEUTRAL_OWNER && owner !== empireId) return true;
  }
  return false;
}


function borderTrenchSite(state: GameState, empireId: EmpireId): TileCoord | null {
  for (const cell of ownedCells(state, empireId)) {
    if (cell.building !== null || cell.terrain !== 'plain') continue;
    const tile = { x: cell.x, y: cell.y };
    if (bordersForeignEmpire(state, empireId, tile)) return tile;
  }
  return null;
}


export function findCannonShot(state: GameState, empireId: EmpireId): CannonShot | null {
  const range = state.config.cannon.range;
  for (const cell of buildingCellsOf(state, empireId)) {
    if (cell.building?.kind !== 'cannon') continue;
    if (cell.building.cooldown > 0 || cell.building.buildRemaining > 0) continue;
    const from = { x: cell.x, y: cell.y };
    for (const neighbour of neighbors(from)) {
      for (let step = 1; step <= range; step++) {
        const probe = { x: from.x + (neighbour.x - from.x) * step, y: from.y + (neighbour.y - from.y) * step };
        const target = gridAt(state.grid, probe);
        if (!target) continue;
        if (distance(from, probe) > range) continue;
        if (target.owner !== empireId && target.owner !== NEUTRAL_OWNER) return { from, target: { x: probe.x, y: probe.y } };
      }
    }
  }
  return null;
}

export function effectiveAggression(bot: Bot, state: GameState): number {
  const shifted = bot.personality.aggression + state.config.bot.aggression - 0.5;
  return clamp01(shifted);
}

export function borderingEmpires(state: GameState, empireId: EmpireId): Set<EmpireId> {
  const found = new Set<EmpireId>();
  for (const cell of ownedCells(state, empireId)) {
    for (const neighbour of neighbors({ x: cell.x, y: cell.y })) {
      const owner = gridAt(state.grid, neighbour)?.owner;
      if (owner !== undefined && owner >= 0 && owner !== empireId) found.add(owner);
    }
  }
  return found;
}

function touchedWaters(state: GameState, empireId: EmpireId): Set<number> {
  const waters = new Set<number>();
  for (const cell of ownedCells(state, empireId)) {
    for (const tile of neighbors(cell)) {
      const next = gridAt(state.grid, tile);
      if (next && isWater(next.terrain)) waters.add(state.map.waterBody[gridIndex(state.grid, tile.x, tile.y)]!);
    }
  }
  return waters;
}

function touchesAnyWater(state: GameState, empireId: EmpireId, waters: ReadonlySet<number>): boolean {
  for (const cell of ownedCells(state, empireId)) {
    for (const tile of neighbors(cell)) {
      const next = gridAt(state.grid, tile);
      if (next && isWater(next.terrain) && waters.has(state.map.waterBody[gridIndex(state.grid, tile.x, tile.y)]!)) return true;
    }
  }
  return false;
}

export function reachableEmpires(state: GameState, empireId: EmpireId): Set<EmpireId> {
  const found = borderingEmpires(state, empireId);
  const waters = touchedWaters(state, empireId);
  if (waters.size === 0) return found;
  for (const other of state.empires) {
    if (other.id === empireId || !other.alive || found.has(other.id)) continue;
    if (touchesAnyWater(state, other.id, waters)) found.add(other.id);
  }
  return found;
}

function landmassesOf(state: GameState, empireId: EmpireId): Set<number> {
  const masses = new Set<number>();
  for (const cell of ownedCells(state, empireId)) masses.add(state.map.landmass[gridIndex(state.grid, cell.x, cell.y)]!);
  return masses;
}

function sharesLandWithRival(state: GameState, empireId: EmpireId): boolean {
  const mine = landmassesOf(state, empireId);
  for (const other of state.empires) {
    if (other.id === empireId || !other.alive) continue;
    for (const mass of landmassesOf(state, other.id)) if (mine.has(mass)) return true;
  }
  return false;
}

export function strandedLandmass(state: GameState, empireId: EmpireId): number | null {
  if (!hasPort(state, empireId)) return null;
  const ported = new Set(
    buildingCellsOf(state, empireId)
      .filter(cell => cell.building?.kind === 'port')
      .map(cell => state.map.landmass[gridIndex(state.grid, cell.x, cell.y)]!),
  );
  const owned = landmassesOf(state, empireId);
  for (const unit of state.units) {
    if (unit.empire !== empireId) continue;
    const cell = cellAtPixel(state, unit.x, unit.y);
    if (!cell) continue;
    const mass = state.map.landmass[gridIndex(state.grid, cell.x, cell.y)]!;
    if (mass >= 0 && !ported.has(mass) && owned.has(mass) && hasOwnPortSite(state, empireId, mass)) return mass;
  }
  return null;
}

function hasOwnPortSite(state: GameState, empireId: EmpireId, mass: number): boolean {
  return ownedCells(state, empireId).some(
    cell => isPassable(cell.terrain) && isPortSite(state.grid, state.map, cell) && state.map.landmass[gridIndex(state.grid, cell.x, cell.y)] === mass,
  );
}

export function wantsPort(state: GameState, empireId: EmpireId): boolean {
  const empire = state.empires[empireId];
  if (!empire || empire.neutralState) return false;
  if (hasPort(state, empireId)) return strandedLandmass(state, empireId) !== null;
  if (empire.gold >= state.config.buildings.port.cost * BOT_TUNING.navyGoldMultiple) return true;
  return !sharesLandWithRival(state, empireId) || hostileEdges(state, empireId).length === 0;
}

export function hasFreeBoat(state: GameState, empireId: EmpireId): boolean {
  return finishedPorts(state, empireId).some(
    port => !isBlockaded(state, port) && boatsFrom(state, port.building!.id) < portBoatLimit(state, port.building!),
  );
}

export function overseasTarget(state: GameState, empireId: EmpireId, skip: (tile: TileCoord) => boolean = () => false): TileCoord | null {
  const ports = finishedPorts(state, empireId);
  const home = ports[0];
  if (!home) return null;
  const neutralAllowed = !state.empires[empireId]?.neutralState;
  const index = seaIndex(state.grid, state.map);
  let best: TileCoord | null = null;
  let bestScore = Infinity;
  let hostile: TileCoord | null = null;
  let hostileScore = Infinity;
  for (const body of new Set(ports.map(port => portWaterBody(state.grid, state.map, port)))) {
    const coast = index.coastByBody.get(body) ?? [];
    const stride = Math.max(1, Math.floor(coast.length / MAX_COAST_SAMPLES));
    for (let at = 0; at < coast.length; at += stride) {
      const cell = state.grid.cells[coast[at]!.beach]!;
      if (cell.owner === empireId || !isPassable(cell.terrain)) continue;
      if (cell.owner === NEUTRAL_OWNER ? !neutralAllowed : !atWar(state, empireId, cell.owner)) continue;
      if (skip(cell)) continue;
      const score = distance(home, cell);
      if (cell.owner !== NEUTRAL_OWNER) {
        if (score < hostileScore) {
          hostile = { x: cell.x, y: cell.y };
          hostileScore = score;
        }
        continue;
      }
      if (score >= bestScore) continue;
      best = { x: cell.x, y: cell.y };
      bestScore = score;
    }
  }
  return best ?? hostile;
}

export function hostileWaters(state: GameState, empireId: EmpireId, body: number): TileCoord | null {
  const coast = seaIndex(state.grid, state.map).coastByBody.get(body) ?? [];
  const stride = Math.max(1, Math.floor(coast.length / MAX_COAST_SAMPLES));
  for (let at = 0; at < coast.length; at += stride) {
    const tile = coast[at]!;
    const owner = state.grid.cells[tile.beach]!.owner;
    if (owner !== NEUTRAL_OWNER && atWar(state, empireId, owner)) return gridCoord(state.grid, tile.water);
  }
  return null;
}

export function hostileEdges(state: GameState, empireId: EmpireId): HostileEdge[] {
  const edges: HostileEdge[] = [];
  const neutralState = state.empires[empireId]?.neutralState ?? false;
  for (const cell of ownedCells(state, empireId)) {
    for (const neighbour of neighbors({ x: cell.x, y: cell.y })) {
      const other = gridAt(state.grid, neighbour);
      if (!other || other.owner === empireId || !isClaimable(other.terrain)) continue;
      if (neutralState && other.owner < 0) continue;
      if (other.owner >= 0 && getRelation(state, empireId, other.owner).status !== 'war') continue;
      if (!canAttack(state, empireId, other.owner).allowed) continue;
      edges.push({ from: { x: cell.x, y: cell.y }, target: { x: other.x, y: other.y }, defender: other.owner });
    }
  }
  return edges;
}

export interface Workforce {
  readonly jobs: number;
  readonly spare: number;
}

export function workforce(state: GameState, empire: Empire): Workforce {
  let jobs = 0;
  for (const cell of buildingCellsOf(state, empire.id)) {
    if (cell.building && isProductionBuilding(cell.building.kind)) jobs += state.config.economy.workersPerBuilding;
  }
  return { jobs, spare: empire.civilians - jobs };
}

export function incomeEstimate(state: GameState, empire: Empire): number {
  let gathered = 0;
  for (const cell of buildingCellsOf(state, empire.id)) {
    const building = cell.building;
    if (!building || building.buildRemaining > 0) continue;
    if (building.kind === 'lumberjack') gathered += BOT_TUNING.gathererGoldPerSecond;
    else if (building.kind === 'miner') gathered += BOT_TUNING.minerGoldPerSecond;
  }
  return Math.max(0, empire.goldBalance) + gathered;
}

export function armyShare(bot: Bot, state: GameState, empire: Empire): number {
  const boom = clamp(incomeEstimate(state, empire) / BOT_TUNING.boomIncome, BOT_TUNING.boomFloor, 1);
  return bot.skill.armyShare * boom;
}

export function unitPower(unit: Unit): number {
  const stats = UNIT_STATS[unit.kind];
  const weapon = stats.weapon;
  const dps = (weapon.damage * weapon.accuracy) / weapon.cooldown;
  const armour = 1 / Math.max(0.1, 1 - stats.armor);
  return Math.sqrt(unit.hp * armour * dps);
}

export function armyPower(units: readonly Unit[]): number {
  return units.reduce((sum, unit) => sum + unitPower(unit), 0);
}

export function hostileUnitsNear(state: GameState, empireId: EmpireId, x: number, y: number, radius: number): Unit[] {
  return state.units.filter(
    unit => unit.empire !== empireId && hostileUnits(state, empireId, unit.empire) && Math.hypot(unit.x - x, unit.y - y) <= radius,
  );
}

export function intruders(state: GameState, empireId: EmpireId): Unit[] {
  const watched = new Set<number>();
  for (const cell of buildingCellsOf(state, empireId)) {
    for (const tile of area(cell, BOT_TUNING.threatRadiusTiles)) {
      if (gridAt(state.grid, tile)) watched.add(gridIndex(state.grid, tile.x, tile.y));
    }
  }
  return state.units.filter(unit => {
    if (unit.empire === empireId) return false;
    const cell = cellAtPixel(state, unit.x, unit.y);
    if (!cell || (cell.owner !== empireId && !watched.has(gridIndex(state.grid, cell.x, cell.y)))) return false;
    return hostileUnits(state, empireId, unit.empire);
  });
}

export function rivalVehicleShare(state: GameState, empireId: EmpireId): number {
  let vehicles = 0;
  let total = 0;
  for (const unit of state.units) {
    if (unit.empire === empireId || !hostileUnits(state, empireId, unit.empire)) continue;
    const stats = UNIT_STATS[unit.kind];
    total += stats.population;
    if (stats.vehicle) vehicles += stats.population;
  }
  return total === 0 ? 0 : vehicles / total;
}

export function producersBusy(state: GameState, empireId: EmpireId): boolean {
  let producers = 0;
  for (const cell of buildingCellsOf(state, empireId)) {
    const building = cell.building;
    if (!building || building.buildRemaining > 0) continue;
    if (building.kind !== 'barracks' && building.kind !== 'factory') continue;
    producers += 1;
    const at = gridIndex(state.grid, cell.x, cell.y);
    const line = state.production.find(item => item.at === at && item.building === building.id);
    if ((line?.queue.length ?? 0) < BOT_TUNING.queueDepth) return false;
  }
  return producers > 0;
}
