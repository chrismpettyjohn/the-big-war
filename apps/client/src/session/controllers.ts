import { audio } from '../audio/audio.service';
import { createUnitControls } from './unit-controls';
import { UNIT_KINDS, UNIT_STATS } from '../game/unit/unit.constants';


import { createSignal } from 'solid-js';
import type { ShipId } from '../game/ship/ship.types';
import { whenSettled } from '../game/store/store.service';
import type { EmpireId } from '../game/empire/empire.types';
import { isNavigable } from '../game/ship/sea-route.service';
import { shipById, shipsNear } from '../game/ship/ship.service';
import type { BuildingKind } from '../game/building/building.types';
import type { Command, CommandError, CommandResult } from '../game/commands/commands.types';
import type { TileCoord, Pixel } from '@the-big-war/game-engine/world-tile/world-tile.types';
import type {
  CommandNotice,
  ControllerDeps,
  Controllers,
  Tool,
} from './controllers.types';
import { distance, gridAt, gridIndex, pixelToTile } from '@the-big-war/game-engine/world-tile/world-tile.service';

export type * from './controllers.types';

let noticeId = 0;

const SHIP_TAP_RADIUS = 1;

const SHIFTED_DIGITS: Readonly<Record<string, string>> = { '!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6' };

export function createControllers(deps: ControllerDeps): Controllers {
  const { store } = deps;
  const [selectedTile, setSelectedTile] = createSignal<TileCoord | null>(null);
  const [hoverTile, setHoverTile] = createSignal<TileCoord | null>(null);
  const [tool, setToolSignal] = createSignal<Tool>({ kind: 'idle' });
  const [selectedShip, setSelectedShip] = createSignal<ShipId | null>(null);
  const [notices, setNotices] = createSignal<readonly CommandNotice[]>([]);

  const state = () => store.state;
  const player = (): EmpireId => state().playerEmpire;

  const noticeTimers = new Map<CommandError, ReturnType<typeof setTimeout>>();
  const notice = (reason: CommandError) => {
    if (reason === 'stale_match') return;
    audio.play('error');
    const pending = noticeTimers.get(reason);
    if (pending) clearTimeout(pending);
    else setNotices(current => [...current, { id: ++noticeId, reason }]);
    noticeTimers.set(
      reason,
      setTimeout(() => {
        noticeTimers.delete(reason);
        setNotices(current => current.filter(item => item.reason !== reason));
      }, 2600),
    );
  };

  const dismissNotice = (id: number) => {
    const dismissed = notices().find(item => item.id === id);
    if (dismissed) {
      clearTimeout(noticeTimers.get(dismissed.reason));
      noticeTimers.delete(dismissed.reason);
    }
    setNotices(current => current.filter(item => item.id !== id));
  };

  const run = (command: Command, onDone?: (result: CommandResult) => void): void => {
    whenSettled(store.dispatch(command), result => {
      if (!result.ok) {
        notice(result.reason);
        return;
      }
      onDone?.(result);
    });
  };

  const tileAtScreen = (at: Pixel): TileCoord | null => deps.screenToTile(at);

  const units = createUnitControls({ store, run, view: deps.view, ping: deps.ping });

  const placeBuilding = (tile: TileCoord, building: BuildingKind) => {
    run({ type: 'PlaceBuilding', empire: player(), tile, kind: building });
  };

  const fireCannon = (from: TileCoord, target: TileCoord) => {
    run({ type: 'FireCannon', empire: player(), from, target }, () => setToolSignal({ kind: 'idle' }));
  };

  const tapShip = (tile: TileCoord): boolean => {
    const onBuilding = !!gridAt(state().grid, tile)?.building;
    const ship = onBuilding
      ? undefined
      : shipsNear(state(), tile, SHIP_TAP_RADIUS).find(item => item.empire === player() && item.kind === 'battleship');
    if (ship) {
      setSelectedShip(ship.id);
      return true;
    }
    const selected = selectedShip();
    if (selected === null) return false;
    setSelectedShip(null);
    if (!shipById(state(), selected)) return false;
    if (!isNavigable(state().map, gridIndex(state().grid, tile.x, tile.y))) return false;
    run({ type: 'OrderShip', empire: player(), ship: selected, target: tile }, () => setSelectedShip(selected));
    return true;
  };

  const selectTile = (tile: TileCoord | null) => {
    setSelectedTile(tile);
  };

  const setTool = (next: Tool) => {
    setToolSignal(next);
    deps.onToolChanged?.(next);
  };

  const cancelTool = () => {
    if (tool().kind !== 'idle') setTool({ kind: 'idle' });
    else if (units.clear()) return;
    else {
      setSelectedTile(null);
      setSelectedShip(null);
    }
  };

  const tap = (at: Pixel, shift = false) => {
    units.closeMenu();
    const tile = tileAtScreen(at);
    if (!tile) {
      setSelectedTile(null);
      return;
    }

    const active = tool();
    if (active.kind === 'place') {
      placeBuilding(tile, active.building);
      return;
    }
    if (active.kind === 'cannon') {
      if (distance(active.from, tile) > state().config.cannon.range) {
        notice('invalid_target');
        return;
      }
      fireCannon(active.from, tile);
      return;
    }
    if (units.tap(deps.screenToWorld(at), shift)) return;

    if (tapShip(tile)) return;

    selectTile(tile);
  };

  const secondary = (at: Pixel) => {
    const tile = tileAtScreen(at);
    if (!tile) return;
    setSelectedTile(tile);
  };

  const key = (pressed: string, shift = false) => {
    if (pressed === 'Escape') {
      cancelTool();
      return;
    }
    if (pressed === ' ') {
      store.setPaused(!store.paused());
      return;
    }
    const digit = SHIFTED_DIGITS[pressed] ?? pressed;
    const kind = UNIT_KINDS.find(item => UNIT_STATS[item].hotkey === digit);
    if (kind) units.selectKind(kind, shift);
  };

  return {
    selectedTile,
    hoverTile,
    tool,
    notices,
    selectedShip,
    units,
    selectTile,
    selectShip: setSelectedShip,
    setHover: setHoverTile,
    setTool,
    cancelTool,
    tileAtScreen,
    tap,
    dragOver: client => setHoverTile(deps.clientToTile(client)),
    dropAt: client => {
      const active = tool();
      const tile = deps.clientToTile(client);
      if (active.kind === 'place' && tile) placeBuilding(tile, active.building);
    },
    secondary,
    key,
    run,
    notice,
    dismissNotice,
  };
}

export { pixelToTile };
