import { describe, expect, test } from 'bun:test';
import { spawnUnits, testEmpire } from '../support/fixture';
import type { Tile } from '@the-big-war/client/game/map/map.types';
import type { Ship } from '@the-big-war/client/game/ship/ship.types';
import { isWater } from '@the-big-war/client/game/map/terrain.service';
import { aStar } from '@the-big-war/game-engine/pathfinding/a-star.service';
import type { GameState } from '@the-big-war/client/game/state/state.types';
import { botTick, createBot } from '@the-big-war/client/game/bot/bot.service';
import { dispatch } from '@the-big-war/client/game/commands/commands.service';
import { step } from '@the-big-war/client/game/simulation/simulation.service';
import { createBaseState } from '@the-big-war/client/game/state/state.service';
import { findSeaRoute } from '@the-big-war/client/game/ship/sea-route.service';
import { NEUTRAL_OWNER } from '@the-big-war/client/game/empire/empire.constants';
import { createInitialState } from '@the-big-war/client/game/state/setup.service';
import { declareWar } from '@the-big-war/client/game/diplomacy/diplomacy.service';
import { createBuilding } from '@the-big-war/client/game/building/building.service';
import { FIXED_DT } from '@the-big-war/game-engine/simulation/simulation.constants';
import { populationOf, unitStats } from '@the-big-war/client/game/unit/unit.service';
import { DEFAULT_GAME_CONFIG } from '@the-big-war/client/game/config/config.constants';
import { setBuilding, setOwner } from '@the-big-war/client/game/map/world-index.service';
import { stepBoarding } from '@the-big-war/client/game/simulation/systems/boarding.system';
import { gridAt, gridIndex, makeGrid } from '@the-big-war/game-engine/world-tile/world-tile.service';
import { damageShip, hasPort, launchTransport, planLanding, isBlockaded, rebuildShipHash, shipsNear } from '@the-big-war/client/game/ship/ship.service';

const WIDTH = 30;
const HEIGHT = 12;
const WEST_COAST = 6;
const EAST_COAST = 23;

function seaState(): GameState {
  const grid = makeGrid<Tile>(WIDTH, HEIGHT, tile => ({
    x: tile.x,
    y: tile.y,
    terrain: tile.x > WEST_COAST && tile.x < EAST_COAST ? 'water' : 'plain',
    biome: 'temperate',
    owner: NEUTRAL_OWNER,
    building: null,
  }));
  const config = {
    ...DEFAULT_GAME_CONFIG,
    map: { ...DEFAULT_GAME_CONFIG.map, width: WIDTH, height: HEIGHT },
    victory: { dominationShare: 2 },
  };
  const state = createBaseState(config, grid, [testEmpire({ id: 0 }), testEmpire({ id: 1 })]);
  for (const cell of grid.cells) if (cell.x <= WEST_COAST) setOwner(state, cell, 0);
  for (const cell of grid.cells) if (cell.x >= EAST_COAST + 4) setOwner(state, cell, 1);
  for (const empire of state.empires) empire.tileCount = grid.cells.filter(cell => cell.owner === empire.id).length;
  return state;
}

function port(state: GameState, x: number, y: number): Tile {
  const cell = gridAt(state.grid, { x, y })!;
  setBuilding(state, cell, createBuilding(state, 'port', 1, 0));
  return cell;
}

function run(state: GameState, seconds: number): void {
  for (let i = 0; i < seconds / FIXED_DT; i++) step(state, FIXED_DT);
}

function battleship(state: GameState, empire: number, x: number, y: number): Ship {
  const ship: Ship = {
    id: state.nextShipId++,
    kind: 'battleship',
    empire,
    homePort: -1,
    hp: state.config.ship.battleship.hp,
    pos: { x, y },
    next: null,
    progress: 0,
    path: [],
    pathAt: 0,
    cooldown: 0,
    cargo: [],
    beach: null,
    focus: null,
    destination: null,
    routeTiles: 0,
  };
  state.ships.push(ship);
  rebuildShipHash(state);
  return ship;
}

const send = (state: GameState) => {
  const size = state.config.map.tileSize;
  return dispatch(state, {
    type: 'OrderUnits',
    empire: 0,
    units: spawnUnits(state, 0, { x: 2, y: 5 }, 2).map(unit => unit.id),
    order: { kind: 'move', mode: 'amove', x: 26.5 * size, y: 5.5 * size, formation: 'wedge' },
  });
};

const LAND_UNIT_COMMANDS: ReadonlySet<string> = new Set(['TrainUnit', 'OrderUnits']);

describe('ports', () => {
  test('port needs a coast and no research', () => {
    const state = seaState();
    expect(dispatch(state, { type: 'PlaceBuilding', empire: 0, tile: { x: 2, y: 2 }, kind: 'port' }).ok).toBe(false);
    expect(dispatch(state, { type: 'PlaceBuilding', empire: 0, tile: { x: WEST_COAST, y: 2 }, kind: 'port' }).ok).toBe(true);
    expect(state.config.buildings.port.requiresResearch).toBeNull();
  });

  test('fishery is coast only and pays', () => {
    const state = seaState();
    expect(dispatch(state, { type: 'PlaceBuilding', empire: 0, tile: { x: 2, y: 2 }, kind: 'fishery' }).ok).toBe(false);
    expect(dispatch(state, { type: 'PlaceBuilding', empire: 0, tile: { x: WEST_COAST, y: 2 }, kind: 'fishery' }).ok).toBe(true);
    const before = state.empires[0]!.gold;
    run(state, state.config.buildings.fishery.buildSeconds + 5);
    expect(state.empires[0]!.gold).toBeGreaterThan(before);
  });
});

describe('sea routes', () => {
  test('A* finds shortest paths in the engine', () => {
    const path = aStar({
      start: 0,
      goal: 3,
      heuristic: node => 3 - node,
      neighbors: (node, visit) => {
        if (node < 3) visit(node + 1, 1);
      },
    });
    expect(path).toEqual([0, 1, 2, 3]);
  });

  test('routes stay on water and refuse other bodies', () => {
    const state = seaState();
    const from = gridIndex(state.grid, 7, 0);
    const to = gridIndex(state.grid, 22, 11);
    const route = findSeaRoute(state.grid, state.map, from, to)!;
    expect(route.at(-1)).toBe(to);
    for (const at of route) expect(isWater(state.grid.cells[at]!.terrain)).toBe(true);
    expect(findSeaRoute(state.grid, state.map, from, gridIndex(state.grid, 0, 0))).toBeNull();
  });
});

describe('transports', () => {
  test('boat limit per port', () => {
    const state = seaState();
    port(state, WEST_COAST, 5);
    for (let boat = 0; boat < state.config.ship.boatsPerPort; boat++) {
      const plan = planLanding(state, 0, { x: 26, y: 5 }, NEUTRAL_OWNER);
      if (typeof plan === 'string') throw new Error(plan);
      launchTransport(state, 0, plan, { x: 26, y: 5 });
    }
    const result = send(state);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('port_busy');
  });

  test('a selection spread over two islands embarks only the units cut off by sea', () => {
    const state = seaState();
    const dock = port(state, WEST_COAST, 5);
    const size = state.config.map.tileSize;
    const west = spawnUnits(state, 0, { x: 2, y: 5 }, 2);
    const east = spawnUnits(state, 0, { x: 25, y: 5 }, 2);
    const result = dispatch(state, {
      type: 'OrderUnits',
      empire: 0,
      units: [...west, ...east].map(unit => unit.id),
      order: { kind: 'move', mode: 'amove', x: 26.5 * size, y: 5.5 * size, formation: 'wedge' },
    });
    expect(result.ok).toBe(true);
    for (const unit of west) {
      expect(unit.boarding?.port).toEqual({ x: dock.x, y: dock.y });
      expect(unit.tx).toBe((dock.x + 0.5) * size);
    }
    for (const unit of east) {
      expect(unit.boarding).toBeNull();
      expect(Math.hypot(unit.tx - 26.5 * size, unit.ty - 5.5 * size)).toBeLessThan(size * 2);
    }
  });

  test('a boarding party launches without a straggler that cannot reach the dock', () => {
    const state = seaState();
    const dock = port(state, WEST_COAST, 5);
    const size = state.config.map.tileSize;
    const party = spawnUnits(state, 0, { x: 2, y: 5 }, 4);
    const result = dispatch(state, {
      type: 'OrderUnits',
      empire: 0,
      units: party.map(unit => unit.id),
      order: { kind: 'move', mode: 'amove', x: 26.5 * size, y: 5.5 * size, formation: 'wedge' },
    });
    expect(result.ok).toBe(true);
    const [straggler, ...rest] = party;
    for (const unit of rest) {
      unit.x = (dock.x + 0.5) * size;
      unit.y = (dock.y + 0.5) * size;
    }
    straggler!.x = 0.5 * size;
    straggler!.y = 0.5 * size;
    stepBoarding(state);
    const transport = state.ships.find(ship => ship.kind === 'transport');
    expect(transport?.cargo.length).toBe(rest.length);
    expect(straggler!.boarding).toBeNull();
  });
});


describe('units at sea', () => {
  const pixel = (state: GameState, x: number, y: number) => ({
    x: (x + 0.5) * state.config.map.tileSize,
    y: (y + 0.5) * state.config.map.tileSize,
  });
  const sail = (state: GameState, ids: readonly number[], x: number, y: number) =>
    dispatch(state, {
      type: 'OrderUnits',
      empire: 0,
      units: ids,
      order: { kind: 'move', mode: 'amove', ...pixel(state, x, y), formation: 'wedge' },
    });

  test('an overseas order needs a port on their island', () => {
    const state = seaState();
    const units = spawnUnits(state, 0, { x: 2, y: 5 }, 3);
    const result = sail(state, units.map(unit => unit.id), 26, 5);
    expect(!result.ok && result.reason).toBe('no_port');
    expect(units.every(unit => unit.boarding === null)).toBe(true);
  });

  test('units walk to the port, sail over and capture the far shore', () => {
    const state = seaState();
    port(state, WEST_COAST, 5);
    const units = spawnUnits(state, 0, { x: 2, y: 5 }, 3);
    expect(sail(state, units.map(unit => unit.id), 25, 5).ok).toBe(true);
    expect(units.every(unit => unit.boarding !== null)).toBe(true);

    for (let i = 0; i < 6000 && state.ships.length === 0; i++) step(state, FIXED_DT);
    expect(state.ships[0]!.cargo).toHaveLength(3);
    expect(state.units).toHaveLength(0);
    expect(populationOf(state, 0)).toBe(3 * unitStats('infantry').population);

    for (let i = 0; i < 6000 && state.ships.length > 0; i++) step(state, FIXED_DT);
    expect(state.units).toHaveLength(3);
    run(state, 20);
    expect(state.grid.cells.some(cell => cell.x >= EAST_COAST && cell.owner === 0)).toBe(true);
  });

  test('a new order before boarding cancels the voyage', () => {
    const state = seaState();
    port(state, WEST_COAST, 5);
    const units = spawnUnits(state, 0, { x: 2, y: 5 }, 2);
    const ids = units.map(unit => unit.id);
    sail(state, ids, 25, 5);
    dispatch(state, { type: 'OrderUnits', empire: 0, units: ids, order: { kind: 'hold' } });
    expect(units.every(unit => unit.boarding === null)).toBe(true);
    run(state, 30);
    expect(state.ships).toHaveLength(0);
  });

  test('a sunk transport takes its units down with it', () => {
    const state = seaState();
    port(state, WEST_COAST, 5);
    const units = spawnUnits(state, 0, { x: WEST_COAST, y: 5 }, 2);
    sail(state, units.map(unit => unit.id), 25, 5);
    for (let i = 0; i < 600 && state.ships.length === 0; i++) step(state, FIXED_DT);
    damageShip(state.ships[0]!, state.ships[0]!.hp);
    run(state, 1);
    expect(state.ships).toHaveLength(0);
    expect(state.units).toHaveLength(0);
    expect(populationOf(state, 0)).toBe(0);
  });
});

describe('battleships', () => {
  test('gated by research, built at a port, moved by order', () => {
    const state = seaState();
    const tile = { x: WEST_COAST, y: 5 };
    port(state, tile.x, tile.y);
    expect(dispatch(state, { type: 'BuildShip', empire: 0, tile }).ok).toBe(false);
    state.empires[0]!.unlocks.push('ship:battleship');
    expect(dispatch(state, { type: 'BuildShip', empire: 0, tile }).ok).toBe(true);
    run(state, state.config.ship.battleshipSeconds + 0.2);
    const ship = state.ships.find(item => item.kind === 'battleship')!;
    expect(dispatch(state, { type: 'OrderShip', empire: 0, ship: ship.id, target: { x: 2, y: 2 } }).ok).toBe(false);
    expect(dispatch(state, { type: 'OrderShip', empire: 0, ship: ship.id, target: { x: 15, y: 9 } }).ok).toBe(true);
    for (let i = 0; i < 2000; i++) {
      step(state, FIXED_DT);
      expect(isWater(gridAt(state.grid, ship.pos)!.terrain)).toBe(true);
    }
    expect(ship.pos).toEqual({ x: 15, y: 9 });
  });

  test('fires at transports before battleships', () => {
    const state = seaState();
    declareWar(state, 0, 1);
    const gunner = battleship(state, 0, 12, 5);
    const big = battleship(state, 1, 11, 5);
    const boat = battleship(state, 1, 15, 5);
    (boat as { kind: string }).kind = 'transport';
    boat.hp = 500;
    boat.path = [gridIndex(state.grid, 15, 6), gridIndex(state.grid, 15, 7)];
    boat.beach = { x: 3, y: 3 };
    boat.focus = { x: 3, y: 3 };
    run(state, FIXED_DT);
    expect(gunner.cooldown).toBeGreaterThan(0);
    expect(boat.hp).toBeLessThan(500);
    expect(big.hp).toBe(state.config.ship.battleship.hp);
  });

  test('coastal fire hurts defenders and destroys buildings', () => {
    const state = seaState();
    declareWar(state, 0, 1);
    const market = gridAt(state.grid, { x: 28, y: 5 })!;
    setBuilding(state, market, createBuilding(state, 'market', 1, 0));
    const [defender] = spawnUnits(state, 1, market, 1, 'tank');
    battleship(state, 0, 22, 5);
    run(state, 12);
    expect(defender!.hp).toBeLessThan(unitStats('tank').hp);
    expect(market.building).toBeNull();
  });

  test('a blockading battleship shells the port it shuts', () => {
    const state = seaState();
    declareWar(state, 0, 1);
    const target = port(state, 27, 5);
    battleship(state, 0, 22, 5);
    rebuildShipHash(state);
    expect(isBlockaded(state, target)).toBe(true);
    run(state, 12);
    expect(target.building).toBeNull();
  });

  test('bots research dreadnoughts, build battleships and sail them at the enemy', () => {
    const state = seaState();
    declareWar(state, 0, 1);
    state.empires[0]!.isHuman = false;
    const home = port(state, 6, 5);
    for (const cell of state.grid.cells) if (cell.x === EAST_COAST) setOwner(state, cell, 1);
    Object.assign(state.empires[0]!, { gold: 5000, science: 500,});
    const bot = createBot({ empire: 0, seed: 1 });
    for (let i = 0; i < 700 && !state.ships.some(ship => ship.kind === 'battleship' && ship.path.length > 0); i++) {
      for (const command of botTick(bot, state, 0.5)) if (!LAND_UNIT_COMMANDS.has(command.type)) dispatch(state, command);
      run(state, 0.5);
    }
    expect(state.empires[0]!.research.completed).toContain('dreadnoughts');
    expect(home.building?.kind).toBe('port');
    expect(state.ships.some(ship => ship.empire === 0 && ship.kind === 'battleship' && ship.path.length > 0)).toBe(true);
  });

  test('cannons and batteries hit ships', () => {
    const state = seaState();
    declareWar(state, 0, 1);
    const site = gridAt(state.grid, { x: WEST_COAST, y: 5 })!;
    const cannon = createBuilding(state, 'cannon', 1, 0);
    setBuilding(state, site, cannon);
    const ship = battleship(state, 1, 9, 5);
    expect(dispatch(state, { type: 'FireCannon', empire: 0, from: site, target: ship.pos }).ok).toBe(true);
    expect(ship.hp).toBeLessThan(state.config.ship.battleship.hp);

    const gun = gridAt(state.grid, { x: WEST_COAST, y: 7 })!;
    setBuilding(state, gun, createBuilding(state, 'battery', 1, 0));
    const before = ship.hp;
    run(state, FIXED_DT);
    expect(ship.hp).toBeLessThan(before);
  });
});

describe('trade and blockade', () => {
  function tradePorts(): { state: GameState; a: Tile; b: Tile } {
    const state = seaState();
    const b = gridAt(state.grid, { x: EAST_COAST, y: 5 })!;
    setOwner(state, b, 1);
    setBuilding(state, b, createBuilding(state, 'port', 1, 0));
    return { state, a: port(state, WEST_COAST, 5), b };
  }

  test('trade pays both sides more for distance', () => {
    const { state } = tradePorts();
    state.empires[0]!.gold = 0;
    state.empires[1]!.gold = 0;
    run(state, state.config.ship.tradeIntervalSeconds + 0.1);
    expect(state.ships.filter(ship => ship.kind === 'trade').length).toBe(2);
    run(state, 8);
    const expected = state.config.ship.tradeBaseGold + state.config.ship.tradeGoldPerTile * 17;
    expect(state.empires[0]!.gold).toBeGreaterThanOrEqual(expected);
    expect(state.empires[1]!.gold).toBeGreaterThanOrEqual(expected);
  });

  test('no trade at war', () => {
    const { state } = tradePorts();
    declareWar(state, 0, 1);
    run(state, state.config.ship.tradeIntervalSeconds + 0.1);
    expect(state.ships.length).toBe(0);
  });

  test('blockade stops trade and ship output; an escort lifts it', () => {
    const { state, a } = tradePorts();
    state.empires.push(testEmpire({ id: 2 }));
    setOwner(state, gridAt(state.grid, { x: 29, y: 0 })!, 2);
    declareWar(state, 2, 0);
    battleship(state, 2, 8, 5).cooldown = 999;
    expect(isBlockaded(state, a)).toBe(true);
    expect(send(state).ok).toBe(false);
    run(state, state.config.ship.tradeIntervalSeconds + 0.1);
    expect(state.ships.filter(ship => ship.homePort === a.building!.id).length).toBe(0);
    battleship(state, 0, 9, 5);
    expect(isBlockaded(state, a)).toBe(false);
  });

  test('ship spatial hash finds neighbours only', () => {
    const state = seaState();
    battleship(state, 0, 8, 1);
    battleship(state, 0, 20, 10);
    expect(shipsNear(state, { x: 8, y: 2 }, 3).length).toBe(1);
  });
});

describe('bots at sea', () => {
  const config = (seed: number) => ({
    ...DEFAULT_GAME_CONFIG,
    map: { ...DEFAULT_GAME_CONFIG.map, width: 120, height: 72, seed, preset: 'archipelago' as const },
    start: { ...DEFAULT_GAME_CONFIG.start, empireCount: 3 },
  });

  test('bot-only Archipelago match builds ports, lands troops and finds a winner', () => {
    const state = createInitialState(config(3));
    for (const empire of state.empires) empire.isHuman = false;
    const bots = state.empires.map(empire => createBot({ empire: empire.id, seed: 3 }));
    const ports = new Set<number>();
    let landed = false;
    let since = 0;
    const limit = 3600 / FIXED_DT;
    for (let i = 0; i < limit && state.status === 'playing'; i++) {
      step(state, FIXED_DT);
      since += FIXED_DT;
      if (since < state.config.bot.tickSeconds) continue;
      const elapsed = since;
      since = 0;
      for (const bot of bots) {
        for (const command of botTick(bot, state, elapsed)) dispatch(state, command);
        if (hasPort(state, bot.empire)) ports.add(bot.empire);
      }
      landed ||= state.ships.some(ship => ship.kind === 'transport');
    }
    expect(ports.size).toBeGreaterThan(0);
    expect(landed).toBe(true);
    expect(state.status).toBe('ended');
    expect(state.winner).not.toBeNull();
  }, 180_000);

  test('every capital on many seeds has a route to a port site', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const state = createInitialState(config(seed));
      for (const empire of state.empires) {
        const site = state.grid.cells.some(cell => cell.owner === empire.id && dispatchable(state, cell));
        expect(site).toBe(true);
      }
    }
  });
});

function dispatchable(state: GameState, cell: Tile): boolean {
  const empire = state.empires[cell.owner]!;
  const copy = empire.gold;
  empire.gold = 1000;
  const result = dispatch(state, { type: 'PlaceBuilding', empire: cell.owner, tile: cell, kind: 'port' });
  empire.gold = copy;
  return result.ok;
}
