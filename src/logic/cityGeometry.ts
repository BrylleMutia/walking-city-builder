import { LOT_MAX, LOT_MIN, START_GRID, type Bounds } from '../state/gameLogic';

/**
 * Where a city's lawn sits in the CityMap drawing, from its bounds. Plan
 * coordinates are iso units (TILE per lot); the drawing is their isometric
 * projection `((X − Y)·cos30, (X + Y)/2)`. Everything a 16×16 lawn at 0,0 gets
 * here equals the constants the map used before cities could grow.
 */

/** One lot spans this many iso units (the item drawings use a 4×4 footprint). */
export const TILE = 4;
export const COS30 = 0.8660254;
/** Depth of the soil slab under the lawn. */
export const SLAB = 1.6;
/** Headroom above the lawn for tall buildings, in the zoom-1 fit. */
const HEADROOM = 10;
/** Max zoom on a 16×16 lawn: ≈2.6 × 16/12 keeps the biggest building as large as on the old 12×12 lawn. */
const BASE_MAX_ZOOM = 3.5;

export interface CityView {
  bounds: Bounds;
  /** The lawn's centre in plan units. */
  Xc: number;
  Yc: number;
  /** The lawn's centre in the drawing (the top-down view turns around it). */
  cx: number;
  cy: number;
  /** Top corner of the lawn diamond in the drawing, and the diamond's height. */
  top: number;
  lawnH: number;
  /** The box fitted into the view at zoom 1 (lawn + slab + headroom). */
  worldW: number;
  worldH: number;
  /**
   * Extra scale of the top-down view (≤ 1): it keeps the same share of the
   * world box as on a 16×16 lawn, so a long, narrow lawn still fits on screen.
   */
  topFit: number;
  /** Bigger lawns draw smaller lots at zoom 1, so they may zoom in further. */
  maxZoom: number;
}

function box(w: number, h: number) {
  return { worldW: (w + h) * TILE * COS30, worldH: ((w + h) * TILE) / 2 + SLAB + HEADROOM };
}

const START_BOX = box(START_GRID, START_GRID);

export function cityView(b: Bounds): CityView {
  const Xc = (b.x + b.w / 2) * TILE;
  const Yc = (b.y + b.h / 2) * TILE;
  const { worldW, worldH } = box(b.w, b.h);
  const topFit = Math.min(1, worldW / START_BOX.worldW / (b.w / START_GRID), worldH / START_BOX.worldH / (b.h / START_GRID));
  return {
    bounds: b,
    Xc,
    Yc,
    cx: (Xc - Yc) * COS30,
    cy: (Xc + Yc) / 2,
    top: (b.x + b.y) * TILE / 2,
    lawnH: ((b.w + b.h) * TILE) / 2,
    worldW,
    worldH,
    topFit,
    maxZoom: BASE_MAX_ZOOM * Math.max(1, (b.w + b.h) / (2 * START_GRID)),
  };
}

/**
 * A lot's key that doesn't depend on any city's bounds (every lot the server
 * can hold has one, and all are ≥ 0, so -1 can mean "none"). Buying a strip in
 * the north or west shifts row-major indices, but not these.
 */
const SPAN = LOT_MAX - LOT_MIN + 1;
export function lotKey(x: number, y: number): number {
  'worklet';
  return (y - LOT_MIN) * SPAN + (x - LOT_MIN);
}
export function keyX(key: number): number {
  'worklet';
  return (key % SPAN) + LOT_MIN;
}
export function keyY(key: number): number {
  'worklet';
  return Math.floor(key / SPAN) + LOT_MIN;
}
