import { createSignal } from 'solid-js';
import { ownerColor } from '../render/theme';
import { createControllers } from './controllers';
import type { Camera } from '../render/world.types';
import { createUnitAudio } from '../audio/unit-audio';
import { createMatchAudio } from '../audio/match-audio';
import { panBy } from '@the-big-war/frontend/session/camera';
import type { SpawnPlot } from '../render/overlay-layer.types';
import { clamp } from '@the-big-war/game-engine/math/math.service';
import { placementError } from '../game/building/building.service';
import type { MatchRuntime, MatchRuntimeOptions } from './runtime.types';
import { createFrameLoop } from '@the-big-war/frontend/session/frame-loop';
import { attachInput, type InputIntent } from '@the-big-war/frontend/session/input';
import type { TileCoord, Pixel } from '@the-big-war/game-engine/world-tile/world-tile.types';
import { tileToPixel, gridInBounds } from '@the-big-war/game-engine/world-tile/world-tile.service';

export type * from './runtime.types';


const clampAxis = (value: number, mapExtent: number, viewExtent: number): number => {
  const overflow = mapExtent - viewExtent;
  return overflow < 0 ? overflow / 2 : clamp(value, 0, overflow);
};

const HOME_TILE_PX = 12;
const CITY_TILE_PX = 96;
const LEFT_RAIL_PX = 72;
const VIEW_EPSILON = 0.5;
const SCALE_EPSILON = 0.001;
const SCROLL_PX_PER_SECOND = 700;
const EDGE_PX = 14;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function createMatchRuntime(options: MatchRuntimeOptions): MatchRuntime {
  const { store, world, host } = options;
  const [cameraMoved, setCameraMoved] = createSignal(false);
  const [choosingSpawn, setChoosingSpawn] = createSignal(false);
  let homeView: Camera | null = null;

  const viewIsHome = (): boolean => {
    if (!homeView) return true;
    return (
      Math.abs(world.camera.x - homeView.x) <= VIEW_EPSILON &&
      Math.abs(world.camera.y - homeView.y) <= VIEW_EPSILON &&
      Math.abs(world.camera.scale - homeView.scale) <= SCALE_EPSILON
    );
  };

  const syncCameraMoved = (): void => {
    setCameraMoved(!viewIsHome());
  };

  const rememberHomeView = (): void => {
    homeView = { x: world.camera.x, y: world.camera.y, scale: world.camera.scale };
    setCameraMoved(false);
  };

  const localToTile = (at: Pixel): TileCoord | null => {
    const rect = host.getBoundingClientRect();
    const tile = world.screenToTile(at.x + rect.left, at.y + rect.top);
    if (!gridInBounds(store.raw.grid, tile.x, tile.y)) return null;
    return tile;
  };

  const heldKeys = new Set<string>();
  let pointer: Pixel | null = null;

  const localToWorld = (at: Pixel): Pixel => {
    const rect = host.getBoundingClientRect();
    return world.screenToWorld(at.x + rect.left, at.y + rect.top);
  };

  const localToClient = (at: Pixel): Pixel => {
    const rect = host.getBoundingClientRect();
    return { x: at.x + rect.left, y: at.y + rect.top };
  };

  const controllers = createControllers({
    store,
    viewport: () => ({ x: world.size.width, y: world.size.height }),
    screenToTile: localToTile,
    clientToTile: at => {
      const tile = world.screenToTile(at.x, at.y);
      return gridInBounds(store.raw.grid, tile.x, tile.y) ? tile : null;
    },
    screenToWorld: localToWorld,
    view: () => ({
      min: world.camera.toWorld(0, 0),
      max: world.camera.toWorld(world.size.width, world.size.height),
      scale: world.camera.scale,
    }),
    ping: (point, color) => world.pingUnits(point.x, point.y, color),
  });

  const centreOnWorld = (point: Pixel) => {
    const scale = world.camera.scale;
    const viewWidth = world.size.width > 10 ? world.size.width : (typeof window !== 'undefined' ? window.innerWidth : 1200);
    const viewHeight = world.size.height > 10 ? world.size.height : (typeof window !== 'undefined' ? window.innerHeight : 800);
    world.camera.set({
      x: point.x - viewWidth / (2 * scale),
      y: point.y - viewHeight / (2 * scale),
    });
  };

  const empireCentroid = (empire: number): Pixel | null => {
    const grid = store.raw.grid;
    const tileSize = store.raw.config.map.tileSize;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const cell of grid.cells) {
      if (cell.owner !== empire) continue;
      const pixel = tileToPixel({ x: cell.x, y: cell.y }, tileSize);
      sumX += pixel.x;
      sumY += pixel.y;
      count++;
    }
    return count === 0 ? null : { x: sumX / count, y: sumY / count };
  };

  const zoomToCity = () => {
    const point = empireCentroid(store.raw.playerEmpire);
    if (!point) {
      runtime.fillScreenFromLeft();
      return;
    }
    const { grid, config } = store.raw;
    const mapWidth = grid.width * config.map.tileSize;
    const mapHeight = grid.height * config.map.tileSize;
    world.camera.set({ scale: CITY_TILE_PX / config.map.tileSize });
    centreOnWorld(point);
    const zoom = world.camera.scale;
    world.camera.set({
      x: clampAxis(world.camera.x, mapWidth, world.size.width / zoom),
      y: clampAxis(world.camera.y, mapHeight, world.size.height / zoom),
    });
    rememberHomeView();
  };

  const pickSpawn = (at: Pixel) => {
    const target = localToTile(at);
    if (!target) return;
    controllers.run({ type: 'ChooseSpawn', empire: store.raw.playerEmpire, target }, () => {
      world.spawnFx('captureFlash', target, undefined);
      runtime.confirmSpawn();
    });
  };

  const spawnPlots = (): SpawnPlot[] => {
    const plots: SpawnPlot[] = [];
    store.raw.spawnSites.forEach((tile, empire) => {
      if (tile) plots.push({ tile, color: ownerColor(empire), own: empire === store.raw.playerEmpire });
    });
    return plots;
  };

  const showWholeMap = () => {
    const { grid, config } = store.raw;
    const mapWidth = grid.width * config.map.tileSize;
    const mapHeight = grid.height * config.map.tileSize;
    const scale = Math.min(world.size.width / mapWidth, world.size.height / mapHeight);
    world.camera.set({ scale, x: 0, y: 0 });
    const zoom = world.camera.scale;
    world.camera.set({
      x: clampAxis(0, mapWidth, world.size.width / zoom),
      y: clampAxis(0, mapHeight, world.size.height / zoom),
    });
  };

  const handleIntent = (intent: InputIntent) => {
    switch (intent.kind) {
      case 'pan':
        panBy(world.camera, intent.dx, intent.dy);
        syncCameraMoved();
        return;
      case 'zoom':
        
        world.camera.zoomBy(intent.factor, intent.anchor.x, intent.anchor.y);
        syncCameraMoved();
        return;
      case 'tap':
        if (choosingSpawn()) pickSpawn(intent.at);
        else controllers.tap(intent.at, intent.shift);
        return;
      case 'longPress':
        controllers.secondary(intent.at);
        return;
      case 'context':
        if (choosingSpawn()) return;
        if (controllers.tool().kind !== 'idle') controllers.cancelTool();
        else controllers.units.context(localToWorld(intent.at), localToClient(intent.at));
        return;
      case 'boxStart':
        if (!choosingSpawn()) controllers.units.boxStart(localToWorld(intent.at));
        return;
      case 'boxMove':
        pointer = intent.at;
        controllers.units.boxMove(localToWorld(intent.at));
        return;
      case 'boxEnd':
        controllers.units.boxEnd(localToWorld(intent.at), intent.shift);
        return;
      case 'hover':
        pointer = intent.at;
        controllers.setHover(localToTile(intent.at));
        return;
      case 'leave':
        pointer = null;
        controllers.setHover(null);
        return;
      case 'panEnd':
        return;
      case 'key':
        if (ARROWS[intent.key]) heldKeys.add(intent.key);
        if (choosingSpawn()) return;
        if (intent.key === 'f' || intent.key === 'F') {
          const centre = controllers.units.centre();
          if (centre) {
            centreOnWorld(centre);
            syncCameraMoved();
          }
          return;
        }
        controllers.key(intent.key, intent.shift);
        return;
      case 'keyUp':
        heldKeys.delete(intent.key);
        return;
      case 'blur':
        heldKeys.clear();
        pointer = null;
        return;
    }
  };

  let detach: (() => void) | null = null;
  let endedNotified = false;
  const matchAudio = createMatchAudio(store);
  const unitAudio = createUnitAudio(store);

  const scrollCamera = (dt: number): void => {
    let dx = 0;
    let dy = 0;
    for (const key of heldKeys) {
      const [x, y] = ARROWS[key]!;
      dx += x;
      dy += y;
    }
    if (pointer && !controllers.units.box() && !controllers.units.menu()) {
      if (pointer.x < EDGE_PX) dx -= 1;
      if (pointer.x > world.size.width - EDGE_PX) dx += 1;
      if (pointer.y < EDGE_PX) dy -= 1;
      if (pointer.y > world.size.height - EDGE_PX) dy += 1;
    }
    if (dx === 0 && dy === 0) return;
    const step = SCROLL_PX_PER_SECOND * dt;
    panBy(world.camera, -dx * step, -dy * step);
    syncCameraMoved();
  };

  const loop = createFrameLoop(dt => {
    scrollCamera(dt);
    controllers.units.prune();
    world.setUnitsView({
      player: store.raw.playerEmpire,
      selected: controllers.units.selected(),
      box: controllers.units.box(),
    });
    matchAudio.update(dt);
    unitAudio.update({
      min: world.camera.toWorld(0, 0),
      max: world.camera.toWorld(world.size.width, world.size.height),
      scale: world.camera.scale,
      paused: store.paused(),
    });

    const tool = controllers.tool();
    const hover = controllers.hoverTile();
    const placing = tool.kind === 'place';
    world.setOverlay({
      selected: controllers.selectedTile(),
      selectedShip: controllers.selectedShip(),
      hovered: placing ? hover : null,
      ghost:
        placing && hover
          ? {
              tile: hover,
              kind: tool.building,
              valid: placementError(store.raw, store.raw.playerEmpire, hover, tool.building) === null,
            }
          : null,
      spawnPlots: choosingSpawn() ? spawnPlots() : [],
      cannonFrom: tool.kind === 'cannon' ? tool.from : null,
      cannonRange: store.raw.config.cannon.range,
      cannonTarget: tool.kind === 'cannon' ? controllers.hoverTile() : null,
    });
    world.render(store.raw);

    if (!endedNotified && store.status() === 'ended') {
      endedNotified = true;
      options.onEnded?.(store.winner());
    }
  });

  const runtime: MatchRuntime = {
    controllers,
    cameraMoved,
    choosingSpawn,
    beginSpawnChoice(): void {
      store.setPaused(true);
      setChoosingSpawn(true);
      showWholeMap();
    },
    confirmSpawn(): void {
      setChoosingSpawn(false);
      controllers.run({ type: 'ConfirmSpawn' }, () => {
        store.setPaused(false);
        zoomToCity();
      });
    },
    start(): void {
      detach = attachInput({ element: host, viewport: () => ({ x: world.size.width, y: world.size.height }), onIntent: handleIntent });
      endedNotified = false;
      world.render(store.raw);
      loop.start();
    },
    stop(): void {
      loop.stop();
      unitAudio.stop();
      detach?.();
      detach = null;
    },
    resetCamera(): void {
      if (homeView) world.camera.set(homeView);
      setCameraMoved(false);
    },
    centreOnEmpire(empire: number): void {
      const point = empireCentroid(empire);
      if (point) {
        centreOnWorld(point);
        syncCameraMoved();
      }
    },
    fillScreenFromLeft(): void {
      const grid = store.raw.grid;
      const tileSize = store.raw.config.map.tileSize;
      const mapWidth = grid.width * tileSize;
      const mapHeight = grid.height * tileSize;
      const viewWidth = world.size.width > 10 ? world.size.width : (typeof window !== 'undefined' ? window.innerWidth : 1200);
      const viewHeight = world.size.height > 10 ? world.size.height : (typeof window !== 'undefined' ? window.innerHeight : 800);
      const cover = Math.max(viewWidth / mapWidth, viewHeight / mapHeight);
      const scale = Math.max(cover, HOME_TILE_PX / tileSize);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const cell of grid.cells) {
        if (cell.owner !== store.raw.playerEmpire) continue;
        minX = Math.min(minX, cell.x);
        maxX = Math.max(maxX, cell.x);
        minY = Math.min(minY, cell.y);
        maxY = Math.max(maxY, cell.y);
      }
      if (minX === Infinity) {
        world.camera.set({ scale, x: 0, y: Math.max(0, (mapHeight - viewHeight / scale) / 2) });
      } else {
        const centreY = ((minY + maxY + 1) / 2) * tileSize;
        const centreX = ((minX + maxX + 1) / 2) * tileSize;
        const x = scale > cover ? centreX - viewWidth / (2 * scale) : Math.max(0, (minX - 1) * tileSize);
        world.camera.set({ scale, x, y: centreY - viewHeight / (2 * scale) });
      }
      const zoom = world.camera.scale;
      world.camera.set({
        x: clampAxis(world.camera.x, mapWidth, viewWidth / zoom),
        y: clampAxis(world.camera.y, mapHeight, viewHeight / zoom),
      });
      if (minX !== Infinity) {
        world.camera.set({ x: Math.min(world.camera.x, minX * tileSize - LEFT_RAIL_PX / zoom) });
      }
      rememberHomeView();
    },
    centreOnTile(tile: TileCoord): void {
      centreOnWorld(tileToPixel(tile, store.raw.config.map.tileSize));
      syncCameraMoved();
    },
  };

  return runtime;
}
