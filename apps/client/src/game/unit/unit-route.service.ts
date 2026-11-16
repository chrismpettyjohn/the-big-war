import type { Unit } from './unit.types';
import type { GameState } from '../state/state.types';
import { cellAtPixel, isWalkable } from './unit.service';
import { aStar } from '@the-big-war/game-engine/pathfinding/a-star.service';

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Route {
  readonly goal: number;
  readonly points: readonly Point[];
  next: number;
  steps: number;
}

const ROUTE_REACH = 0.35;
const RECHECK_STEPS = 15;
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const routes = new WeakMap<Unit, Route>();

export function clearWalk(state: GameState, x0: number, y0: number, x1: number, y1: number): boolean {
  const stride = state.config.map.tileSize / 2;
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / stride);
  for (let at = 1; at < steps; at++) {
    const t = at / steps;
    if (!isWalkable(cellAtPixel(state, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))) return false;
  }
  return true;
}

export function routeStep(state: GameState, unit: Unit, goalX: number, goalY: number): Point {
  const goal = tileAt(state, goalX, goalY);
  if (goal < 0) return { x: goalX, y: goalY };
  let route = routes.get(unit);
  if (!route || route.goal !== goal) route = replan(state, unit, goal, goalX, goalY);
  route.steps += 1;
  let point = nextPoint(state, unit, route, goalX, goalY);
  if (route.steps % RECHECK_STEPS === 0 && !clearWalk(state, unit.x, unit.y, point.x, point.y)) {
    route = replan(state, unit, goal, goalX, goalY);
    point = nextPoint(state, unit, route, goalX, goalY);
  }
  return point;
}

function replan(state: GameState, unit: Unit, goal: number, goalX: number, goalY: number): Route {
  const route = { goal, points: plan(state, unit, goal, goalX, goalY), next: 0, steps: 0 };
  routes.set(unit, route);
  return route;
}

function nextPoint(state: GameState, unit: Unit, route: Route, goalX: number, goalY: number): Point {
  const reach = state.config.map.tileSize * ROUTE_REACH;
  while (route.next < route.points.length) {
    const point = route.points[route.next]!;
    if (Math.hypot(point.x - unit.x, point.y - unit.y) > reach) return point;
    route.next += 1;
  }
  return { x: goalX, y: goalY };
}

function tileAt(state: GameState, px: number, py: number): number {
  const size = state.config.map.tileSize;
  const x = Math.floor(px / size);
  const y = Math.floor(py / size);
  if (x < 0 || y < 0 || x >= state.grid.width || y >= state.grid.height) return -1;
  return y * state.grid.width + x;
}

function centre(state: GameState, tile: number): Point {
  const size = state.config.map.tileSize;
  return { x: ((tile % state.grid.width) + 0.5) * size, y: (Math.floor(tile / state.grid.width) + 0.5) * size };
}

function plan(state: GameState, unit: Unit, goal: number, goalX: number, goalY: number): Point[] {
  if (clearWalk(state, unit.x, unit.y, goalX, goalY)) return [];
  const start = tileAt(state, unit.x, unit.y);
  if (start < 0 || !isWalkable(state.grid.cells[goal])) return [];
  const tiles = findPath(state, start, goal);
  return tiles ? smooth(state, unit, tiles, goalX, goalY) : [];
}

function findPath(state: GameState, start: number, goal: number): number[] | null {
  const { width, height, cells } = state.grid;
  const open = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && isWalkable(cells[y * width + x]);
  const gx = goal % width;
  const gy = Math.floor(goal / width);
  return aStar({
    start,
    goal,
    heuristic(node) {
      const dx = Math.abs((node % width) - gx);
      const dy = Math.abs(Math.floor(node / width) - gy);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    },
    neighbors(node, visit) {
      const x = node % width;
      const y = Math.floor(node / width);
      for (const [dx, dy] of DIRECTIONS) {
        if (!open(x + dx, y + dy)) continue;
        if (dx !== 0 && dy !== 0 && (!open(x + dx, y) || !open(x, y + dy))) continue;
        visit((y + dy) * width + x + dx, dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
      }
    },
  });
}

function smooth(state: GameState, unit: Unit, tiles: readonly number[], goalX: number, goalY: number): Point[] {
  const points: Point[] = [];
  let from: Point = { x: unit.x, y: unit.y };
  let at = 0;
  const target = (index: number): Point => (index === tiles.length - 1 ? { x: goalX, y: goalY } : centre(state, tiles[index]!));
  while (at < tiles.length - 1) {
    let reach = at + 1;
    while (reach + 1 < tiles.length) {
      const next = target(reach + 1);
      if (!clearWalk(state, from.x, from.y, next.x, next.y)) break;
      reach += 1;
    }
    if (reach === tiles.length - 1) break;
    from = target(reach);
    points.push(from);
    at = reach;
  }
  return points;
}
