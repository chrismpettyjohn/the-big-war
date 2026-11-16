import { Container, Graphics } from 'pixi.js';
import type { Tile } from '../game/map/map.types';
import type { TileGrid } from '@the-big-war/game-engine/world-tile/world-tile.types';
import { tileToPixel, gridAt, neighbors } from '@the-big-war/game-engine/world-tile/world-tile.service';

const ROAD_COLOR = 0x9a7b4f;
const ROAD_WIDTH = 0.16;
const ROAD_ALPHA = 0.85;

export class RoadsLayer {

  readonly container: Container;
  private readonly lines = new Graphics();
  private drawn = 0;

  constructor() {
    this.container = new Container();
    this.container.eventMode = 'none';
    this.container.addChild(this.lines);
  }

  draw(grid: TileGrid<Tile>, roads: readonly number[], tileSize: number): void {
    if (roads.length === this.drawn) return;
    this.drawn = roads.length;
    this.lines.clear();
    for (const at of roads) {
      const cell = grid.cells[at]!;
      const from = tileToPixel(cell, tileSize);
      for (const tile of neighbors(cell)) {
        const next = gridAt(grid, tile);
        if (!next?.road || next.y < cell.y || (next.y === cell.y && next.x < cell.x)) continue;
        const to = tileToPixel(next, tileSize);
        this.lines.moveTo(from.x, from.y).lineTo(to.x, to.y);
      }
    }
    this.lines.stroke({ color: ROAD_COLOR, width: tileSize * ROAD_WIDTH, alpha: ROAD_ALPHA, cap: 'round' });
  }

  reset(): void {
    this.lines.clear();
    this.drawn = 0;
  }
}
