

import type { Tile } from '../game/map/map.types';
import { CHUNK_SHIFT, CHUNK_SIZE, type TileImage, isPaved } from './tile-image';
import { BufferImageSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Pixel } from '@the-big-war/game-engine/world-tile/world-tile.types';
import type { TileGrid } from '@the-big-war/game-engine/world-tile/world-tile.types';
import { DIRECTIONS } from '@the-big-war/game-engine/world-tile/world-tile.constants';
import { tileToPixel, gridAt, pixelToTile } from '@the-big-war/game-engine/world-tile/world-tile.service';
import {
  TILE_BORDER_DARKEN,
  TILE_BORDER_WIDTH,
  PAVE_CURB,
  PAVE_MORTAR,
  PAVE_OWNER_TINT,
  PAVE_STONES,
  PAVE_STREET,
  tileShade,
  mixColor,
  ownerColor,
  shadeColor,
} from './theme';

export interface TileRange {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface ChunkSpan {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export function visibleTileRange(
  grid: Pick<TileGrid<unknown>, 'width' | 'height'>,
  tileSize: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
): TileRange | null {
  const corners: Pixel[] = [
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const corner of corners) {
    const tile = pixelToTile(corner, tileSize);
    if (tile.x < minX) minX = tile.x;
    if (tile.x > maxX) maxX = tile.x;
    if (tile.y < minY) minY = tile.y;
    if (tile.y > maxY) maxY = tile.y;
  }
  
  const clamped: TileRange = {
    minX: Math.max(0, minX - 1),
    maxX: Math.min(grid.width - 1, maxX + 1),
    minY: Math.max(0, minY - 1),
    maxY: Math.min(grid.height - 1, maxY + 1),
  };
  if (clamped.minX > clamped.maxX || clamped.minY > clamped.maxY) return null;
  return clamped;
}

function stoneHash(x: number, y: number, row: number, col: number): number {
  let h = (x * 73856093) ^ (y * 19349663) ^ (row * 83492791) ^ (col * 2654435761);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) % PAVE_STONES.length;
}

function tileBorderColor(cell: Tile): number {
  return shadeColor(ownerColor(cell.owner), TILE_BORDER_DARKEN);
}

const GLYPH_SIZE_RATIO = 0.3;
const UPLOAD_INTERVAL_MS = 66;
const CHUNK_BUILDS_PER_FRAME = 6;

export const DETAIL_TILE_PX = 8;

interface Chunk {
  readonly fills: Graphics;
  readonly lines: Graphics;
  version: number;
}

export class TerrainLayer {
  readonly container: Container;
  private readonly tiles = new Sprite();
  private readonly fillRoot = new Container();
  private readonly lineRoot = new Container();
  private readonly chunks = new Map<number, Chunk>();
  private readonly freeChunks: Chunk[] = [];
  private image: TileImage | null = null;
  private source: BufferImageSource | null = null;
  private uploaded = -1;
  private lastUpload = Number.NEGATIVE_INFINITY;

  constructor() {
    this.container = new Container();
    this.tiles.eventMode = 'none';
    this.fillRoot.eventMode = 'none';
    this.lineRoot.eventMode = 'none';
    this.container.addChild(this.tiles, this.fillRoot, this.lineRoot);
  }

  draw(
    grid: TileGrid<Tile>,
    image: TileImage,
    tileSize: number,
    range: TileRange | null,
    tilePx: number,
    now: number,
  ): void {
    this.syncTexture(image, tileSize, now);
    const detail = range !== null && tilePx >= DETAIL_TILE_PX;
    this.fillRoot.visible = detail;
    this.lineRoot.visible = detail;
    if (!detail) {
      this.releaseChunks(null);
      return;
    }
    this.drawChunks(grid, image, tileSize, range);
  }

  invalidate(): void {
    this.releaseChunks(null);
    this.image = null;
    this.uploaded = -1;
    this.lastUpload = Number.NEGATIVE_INFINITY;
  }

  private syncTexture(image: TileImage, tileSize: number, now: number): void {
    if (this.image !== image) {
      this.releaseChunks(null);
      this.tiles.texture.destroy(false);
      this.source?.destroy();
      this.source = new BufferImageSource({
        resource: image.bytes,
        width: image.width,
        height: image.height,
        format: 'rgba8unorm',
        scaleMode: 'nearest',
      });
      this.tiles.texture = new Texture({ source: this.source });
      this.image = image;
      this.uploaded = image.version;
      this.lastUpload = now;
    }
    this.tiles.scale.set(tileSize);
    if (image.version === this.uploaded || now - this.lastUpload < UPLOAD_INTERVAL_MS) return;
    this.uploaded = image.version;
    this.lastUpload = now;
    this.source?.update();
  }

  private drawChunks(grid: TileGrid<Tile>, image: TileImage, tileSize: number, range: TileRange): void {
    const span = { minX: range.minX >> CHUNK_SHIFT, maxX: range.maxX >> CHUNK_SHIFT, minY: range.minY >> CHUNK_SHIFT, maxY: range.maxY >> CHUNK_SHIFT };
    this.releaseChunks(span);
    let budget = CHUNK_BUILDS_PER_FRAME;
    for (let y = span.minY; y <= span.maxY; y++) {
      for (let x = span.minX; x <= span.maxX; x++) {
        const key = image.chunkKey(x, y);
        const version = image.chunkVersions[key] ?? 0;
        let chunk = this.chunks.get(key);
        if (chunk?.version === version || budget === 0) continue;
        chunk ??= this.acquireChunk(key);
        budget--;
        chunk.version = version;
        this.buildChunk(chunk, grid, image, tileSize, x, y);
      }
    }
  }

  private acquireChunk(key: number): Chunk {
    const chunk = this.freeChunks.pop() ?? { fills: new Graphics(), lines: new Graphics(), version: -1 };
    chunk.fills.eventMode = 'none';
    chunk.lines.eventMode = 'none';
    this.fillRoot.addChild(chunk.fills);
    this.lineRoot.addChild(chunk.lines);
    this.chunks.set(key, chunk);
    return chunk;
  }

  private releaseChunks(span: ChunkSpan | null): void {
    const image = this.image;
    for (const [key, chunk] of this.chunks) {
      if (span && image) {
        const x = image.chunkX(key);
        const y = image.chunkY(key);
        if (x >= span.minX && x <= span.maxX && y >= span.minY && y <= span.maxY) continue;
      }
      chunk.fills.clear();
      chunk.lines.clear();
      chunk.version = -1;
      this.fillRoot.removeChild(chunk.fills);
      this.lineRoot.removeChild(chunk.lines);
      this.chunks.delete(key);
      this.freeChunks.push(chunk);
    }
  }

  private buildChunk(chunk: Chunk, grid: TileGrid<Tile>, image: TileImage, tileSize: number, chunkX: number, chunkY: number): void {
    const { fills, lines } = chunk;
    fills.clear();
    lines.clear();
    const minX = chunkX << CHUNK_SHIFT;
    const minY = chunkY << CHUNK_SHIFT;
    const maxX = Math.min(grid.width, minX + CHUNK_SIZE);
    const maxY = Math.min(grid.height, minY + CHUNK_SIZE);
    const owners = (x: number, y: number): number | null =>
      x < 0 || y < 0 || x >= grid.width || y >= grid.height ? null : (grid.cells[y * grid.width + x]?.owner ?? null);

    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        const at = y * grid.width + x;
        const cell = grid.cells[at];
        if (!cell) continue;
        if (isPaved(cell)) {
          this.drawPavement(fills, grid, cell, tileSize);
        } else {
          const color = image.fillColor(grid, at);
          if (color !== image.pixelColor(grid, at)) {
            fills.rect(x * tileSize - 1, y * tileSize - 1, tileSize + 2, tileSize + 2);
            fills.fill({ color });
          }
        }
        if (cell.owner >= 0) {
          const px = x * tileSize;
          const py = y * tileSize;
          let edged = false;
          for (const dir of DIRECTIONS) {
            if (owners(x + dir.x, y + dir.y) === cell.owner) continue;
            const x0 = dir.x === 1 ? px + tileSize : px;
            const y0 = dir.y === 1 ? py + tileSize : py;
            const x1 = dir.x === 0 ? px + tileSize : x0;
            const y1 = dir.y === 0 ? py + tileSize : y0;
            lines.moveTo(x0, y0);
            lines.lineTo(x1, y1);
            edged = true;
          }
          if (edged) lines.stroke({ width: TILE_BORDER_WIDTH, color: tileBorderColor(cell), alpha: 1 });
        }
      }
    }
    this.drawGlyphs(lines, grid, tileSize, minX, minY, maxX, maxY);
  }

  private drawPavement(g: Graphics, grid: TileGrid<Tile>, cell: Tile, tileSize: number): void {
    const { x, y } = cell;
    const px = x * tileSize;
    const py = y * tileSize;
    const unit = tileSize / 16;
    const tint = (color: number) => (cell.owner >= 0 ? mixColor(color, ownerColor(cell.owner), PAVE_OWNER_TINT) : color);

    g.rect(px, py, tileSize, tileSize);
    g.fill({ color: tint(PAVE_MORTAR) });
    PAVE_STONES.forEach((stone, shade) => {
      for (let row = 0; row < 4; row++) {
        const offset = row % 2 === 1 ? -2.5 : 0;
        for (let col = 0, left = offset; left < 16; col++, left += 5) {
          if (stoneHash(x, y, row, col) !== shade) continue;
          const from = Math.max(0, left) + 0.5;
          const to = Math.min(16, left + 5) - 0.5;
          if (to <= from) continue;
          g.rect(px + from * unit, py + (row * 4 + 0.5) * unit, (to - from) * unit, 3 * unit);
        }
      }
      g.fill({ color: tint(stone) });
    });

    const links = DIRECTIONS.filter(dir => isPaved(gridAt(grid, { x: x + dir.x, y: y + dir.y })));
    if (links.length === 0) return;
    const cx = px + tileSize / 2;
    const cy = py + tileSize / 2;
    const street = (pad: number) => {
      const half = 2 * unit + pad;
      g.rect(cx - half, cy - half, half * 2, half * 2);
      for (const dir of links) {
        if (dir.x !== 0) g.rect(dir.x > 0 ? cx : px, cy - half, tileSize / 2, half * 2);
        else g.rect(cx - half, dir.y > 0 ? cy : py, half * 2, tileSize / 2);
      }
    };
    street(unit * 0.75);
    g.fill({ color: tint(PAVE_CURB) });
    street(0);
    g.fill({ color: tint(PAVE_STREET) });
  }

  private drawGlyphs(
    g: Graphics,
    grid: TileGrid<Tile>,
    tileSize: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): void {
    const scale = tileSize * GLYPH_SIZE_RATIO;
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        const terrain = grid.cells[y * grid.width + x]?.terrain;
        if (terrain !== 'forest' && terrain !== 'ore' && terrain !== 'mountain') continue;
        const center = tileToPixel({ x, y }, tileSize);
        if (terrain === 'forest') this.drawTrees(g, center, scale, x, y);
        else if (terrain === 'ore') this.drawOre(g, center, scale);
        else this.drawMountain(g, center, scale);
      }
    }
  }

  private drawTrees(g: Graphics, center: Pixel, scale: number, x: number, y: number): void {
    
    const jitter = (tileShade(x, y) - 1) * 2;
    const offsets: readonly [number, number][] = [
      [-scale * 0.55, scale * 0.2],
      [scale * 0.5, scale * 0.35],
      [scale * 0.0, -scale * 0.55],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const offset = offsets[i];
      if (!offset) continue;
      const x = center.x + offset[0] + jitter * (i - 1) * 0.5;
      const y = center.y + offset[1];
      const half = scale * 0.42;
      const height = scale * 0.86;
      g.poly([x, y - height, x - half, y, x + half, y]);
    }
    g.fill({ color: 0x245c33 });
    
    for (let i = 0; i < offsets.length; i++) {
      const offset = offsets[i];
      if (!offset) continue;
      const x = center.x + offset[0] + jitter * (i - 1) * 0.5;
      const y = center.y + offset[1];
      g.rect(x - 1, y, 2, scale * 0.3);
    }
    g.fill({ color: 0x3c2a1c });
  }

  private drawOre(g: Graphics, center: Pixel, scale: number): void {
    const rocks: readonly [number, number, number][] = [
      [-0.5, 0.25, 0.55],
      [0.45, 0.3, 0.5],
      [0.0, -0.35, 0.6],
    ];
    for (const [dx, dy, size] of rocks) {
      const x = center.x + dx * scale;
      const y = center.y + dy * scale;
      const half = size * scale;
      g.poly([x - half, y + half * 0.6, x - half * 0.5, y - half * 0.6, x + half * 0.6, y - half * 0.5, x + half, y + half * 0.6]);
    }
    g.fill({ color: 0x3a3530 });
    for (const [dx, dy, size] of rocks) {
      const x = center.x + dx * scale;
      const y = center.y + dy * scale;
      const fleck = Math.max(1.5, size * scale * 0.35);
      g.rect(x - fleck, y - fleck * 0.5, fleck, fleck);
      g.rect(x + fleck * 0.4, y + fleck * 0.3, fleck * 0.8, fleck * 0.8);
    }
    g.fill({ color: 0xf2c94c });
  }

  private drawMountain(g: Graphics, center: Pixel, scale: number): void {
    const half = scale * 1.05;
    const height = scale * 1.35;
    
    g.poly([
      center.x - half,
      center.y + height * 0.5,
      center.x,
      center.y - height * 0.5,
      center.x + half,
      center.y + height * 0.5,
    ]);
    g.fill({ color: 0x6b665e });
    g.poly([
      center.x,
      center.y - height * 0.5,
      center.x + half,
      center.y + height * 0.5,
      center.x,
      center.y + height * 0.5,
    ]);
    g.fill({ color: 0x524d46 });
    
    g.poly([
      center.x - scale * 0.3,
      center.y - height * 0.14,
      center.x,
      center.y - height * 0.5,
      center.x + scale * 0.3,
      center.y - height * 0.14,
    ]);
    g.fill({ color: 0xdfe3e6 });
  }
}
