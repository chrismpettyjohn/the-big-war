export interface TileCoord {
  x: number;
  y: number;
}

export interface Pixel {
  x: number;
  y: number;
}

export interface TileGrid<T> {
  readonly width: number;
  readonly height: number;

  readonly cells: T[];
}
