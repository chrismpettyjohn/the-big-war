import type { FxKind } from './fx-layer';
import type { UnitsView } from './units-layer';
import type { OverlayState } from './overlay-layer';
import type { GameState } from '../game/state/state.types';
import type { TileCoord, Pixel } from '@the-big-war/game-engine/world-tile/world-tile.types';

export interface Camera {
  
  x: number;
  
  y: number;
  
  scale: number;
}

export interface CameraController extends Camera {
  
  set(next: Partial<Camera>): void;
  
  zoomBy(factor: number, canvasX: number, canvasY: number): void;
  
  toScreen(worldX: number, worldY: number): Pixel;
  
  toWorld(canvasX: number, canvasY: number): Pixel;
}

export interface WorldOptions {
  
  readonly host: HTMLElement;
  
  readonly initialScale?: number;
  
  readonly background?: number;
  
  readonly autoStart?: boolean;
}

export interface WorldRenderer {
  
  readonly camera: CameraController;
  
  init(): Promise<void>;
  
  render(state: GameState): void;
  
  setOverlay(overlay: Partial<OverlayState>): void;
  
  setUnitsView(view: UnitsView): void;

  pingUnits(x: number, y: number, color: number): void;

  spawnFx(kind: FxKind, tile: TileCoord, color?: number): void;
  
  screenToTile(screenX: number, screenY: number): TileCoord;
  
  screenToWorld(screenX: number, screenY: number): Pixel;
  
  worldToScreen(worldX: number, worldY: number): Pixel;
  
  readonly size: { readonly width: number; readonly height: number };
  
  destroy(): void;
}
