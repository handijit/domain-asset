import type { PlanRegion } from "../types/model";
import { LIMITS, PLAN_SCALE } from "./constants";

/**
 * Whether a value is a floor plan region: 3 to 64 corners, each a pair of whole numbers from 0
 * to `PLAN_SCALE`.
 */
const isPlanRegion = (value: unknown): value is PlanRegion => {
  const points = (value as { points?: unknown } | null)?.points;
  return (
    Array.isArray(points) &&
    points.length >= LIMITS.regionPoints.min &&
    points.length <= LIMITS.regionPoints.max &&
    points.every(
      (point: unknown) =>
        Array.isArray(point) &&
        point.length === 2 &&
        point.every(
          (n: unknown) =>
            Number.isSafeInteger(n) &&
            (n as number) >= 0 &&
            (n as number) <= PLAN_SCALE
        )
    )
  );
};

export { isPlanRegion };
