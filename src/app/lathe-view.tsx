import { useMemo } from 'react';
import type { Move } from '../core/gcode/modal';
import { pointsForMove } from '../core/interpreter/geometry';
import type { Toolpath } from '../core/interpreter/toolpath';
import type { Units } from '../core/profiles/types';

/** A point in lathe profile space: axial Z and radial X, both millimetres. */
export interface LathePoint {
  z: number;
  radiusMm: number;
}

export interface LatheSegment {
  kind: Move['kind'];
  points: LathePoint[];
}

export interface LatheBounds {
  minZ: number;
  maxZ: number;
  minRadiusMm: number;
  maxRadiusMm: number;
}

export interface LathePadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface LatheProjection {
  width: number;
  height: number;
  padding: LathePadding;
  minZ: number;
  maxZ: number;
  minRadiusMm: number;
  maxRadiusMm: number;
  scale: number;
}

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 360;
const PADDING: LathePadding = { top: 16, right: 16, bottom: 36, left: 56 };

/** Sample canonical moves into the Z–radius plane used by the lathe view. */
export function latheSegments(moves: readonly Move[]): LatheSegment[] {
  return moves.map((move) => ({
    kind: move.kind,
    points: pointsForMove(move).map((point) => ({
      z: point.z,
      radiusMm: point.x,
    })),
  }));
}

/**
 * Profile bounds. The radius domain always includes 0 so the centreline is
 * inside the view even when every cut is above it.
 */
export function latheBounds(segments: readonly LatheSegment[]): LatheBounds | null {
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minRadius = Infinity;
  let maxRadius = -Infinity;
  for (const segment of segments) {
    for (const point of segment.points) {
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
      minRadius = Math.min(minRadius, point.radiusMm);
      maxRadius = Math.max(maxRadius, point.radiusMm);
    }
  }
  if (!Number.isFinite(minZ)) return null;
  return {
    minZ,
    maxZ,
    minRadiusMm: Math.min(0, minRadius),
    maxRadiusMm: Math.max(0, maxRadius),
  };
}

/** Uniform-scale projection of the profile domain into the SVG viewport. */
export function createLatheProjection(
  bounds: LatheBounds,
  width: number,
  height: number,
  padding: LathePadding = PADDING,
): LatheProjection {
  let { minZ, maxZ, minRadiusMm, maxRadiusMm } = bounds;
  if (maxZ - minZ < 1e-9) {
    minZ -= 0.5;
    maxZ += 0.5;
  }
  if (maxRadiusMm - minRadiusMm < 1e-9) {
    minRadiusMm -= 0.5;
    maxRadiusMm += 0.5;
  }
  const plotWidth = Math.max(1, width - padding.left - padding.right);
  const plotHeight = Math.max(1, height - padding.top - padding.bottom);
  const scale = Math.min(
    plotWidth / (maxZ - minZ),
    plotHeight / (maxRadiusMm - minRadiusMm),
  );
  return {
    width,
    height,
    padding,
    minZ,
    maxZ,
    minRadiusMm,
    maxRadiusMm,
    scale,
  };
}

export function projectLathePoint(
  point: LathePoint,
  projection: LatheProjection,
): { x: number; y: number } {
  const { padding, scale } = projection;
  const plotWidth = projection.width - padding.left - padding.right;
  const plotHeight = projection.height - padding.top - padding.bottom;
  const midZ = (projection.minZ + projection.maxZ) / 2;
  const midRadius = (projection.minRadiusMm + projection.maxRadiusMm) / 2;
  return {
    x: padding.left + plotWidth / 2 + (point.z - midZ) * scale,
    y:
      padding.top +
      plotHeight / 2 -
      (point.radiusMm - midRadius) * scale,
  };
}

/** Format an axis value in display units; diameter values double the radius. */
export function formatLatheValue(
  valueMm: number,
  units: Units,
  diameter = false,
): string {
  const converted = (diameter ? valueMm * 2 : valueMm) * (units === 'inch' ? 1 / 25.4 : 1);
  return String(Number(converted.toFixed(3)));
}

function ticks(min: number, max: number): number[] {
  return [0, 0.25, 0.5, 0.75, 1].map((fraction) => min + fraction * (max - min));
}

export function LatheView({
  toolpath,
  units,
}: {
  toolpath: Toolpath;
  units: Units;
}) {
  const segments = useMemo(() => latheSegments(toolpath.moves), [toolpath]);
  const bounds = useMemo(() => latheBounds(segments), [segments]);
  const unitLabel = units === 'inch' ? 'in' : 'mm';

  if (!bounds) {
    return (
      <div className="lathe-view-host">
        <svg
          className="lathe-view"
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          role="img"
          aria-label="Lathe profile: no toolpath moves"
        >
          <title>Lathe profile</title>
          <text
            className="lathe-empty"
            x={VIEW_WIDTH / 2}
            y={VIEW_HEIGHT / 2}
            textAnchor="middle"
          >
            No toolpath moves in this program.
          </text>
        </svg>
      </div>
    );
  }

  const projection = createLatheProjection(bounds, VIEW_WIDTH, VIEW_HEIGHT);
  const centerY = projectLathePoint(
    { z: bounds.minZ, radiusMm: 0 },
    projection,
  ).y;
  const plotLeft = PADDING.left;
  const plotRight = VIEW_WIDTH - PADDING.right;
  const plotTop = PADDING.top;
  const plotBottom = VIEW_HEIGHT - PADDING.bottom;

  return (
    <div className="lathe-view-host">
      <svg
        className="lathe-view"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        role="img"
        aria-label="Lathe profile: Z horizontal, X diameter vertical"
      >
        <title>Lathe profile</title>

        {ticks(bounds.minZ, bounds.maxZ).map((z) => {
          const x = projectLathePoint({ z, radiusMm: 0 }, projection).x;
          return (
            <line
              key={`z-${z}`}
              className="lathe-grid"
              x1={x}
              x2={x}
              y1={plotTop}
              y2={plotBottom}
            />
          );
        })}
        {ticks(bounds.minRadiusMm, bounds.maxRadiusMm).map((radiusMm) => {
          const y = projectLathePoint({ z: bounds.minZ, radiusMm }, projection).y;
          return (
            <line
              key={`x-${radiusMm}`}
              className="lathe-grid"
              x1={plotLeft}
              x2={plotRight}
              y1={y}
              y2={y}
            />
          );
        })}

        <line
          className="lathe-centerline"
          x1={plotLeft}
          x2={plotRight}
          y1={centerY}
          y2={centerY}
        />

        {segments.map((segment, index) => (
          <polyline
            key={index}
            className={`lathe-segment lathe-segment--${segment.kind}`}
            points={segment.points
              .map((point) => {
                const projected = projectLathePoint(point, projection);
                return `${projected.x} ${projected.y}`;
              })
              .join(' ')}
          />
        ))}

        {ticks(bounds.minZ, bounds.maxZ).map((z) => {
          const x = projectLathePoint({ z, radiusMm: 0 }, projection).x;
          return (
            <text
              key={`zt-${z}`}
              className="lathe-axis-label"
              x={x}
              y={VIEW_HEIGHT - PADDING.bottom + 16}
              textAnchor="middle"
            >
              {formatLatheValue(z, units)}
            </text>
          );
        })}
        {ticks(bounds.minRadiusMm, bounds.maxRadiusMm).map((radiusMm) => {
          const y = projectLathePoint(
            { z: bounds.minZ, radiusMm },
            projection,
          ).y;
          return (
            <text
              key={`xt-${radiusMm}`}
              className="lathe-axis-label"
              x={PADDING.left - 6}
              y={y + 3}
              textAnchor="end"
            >
              {formatLatheValue(radiusMm, units, true)}
            </text>
          );
        })}

        <text
          className="lathe-axis-label"
          x={VIEW_WIDTH / 2}
          y={VIEW_HEIGHT - 6}
          textAnchor="middle"
        >
          Z ({unitLabel})
        </text>
        <text
          className="lathe-axis-label lathe-axis-title"
          x={14}
          y={VIEW_HEIGHT / 2}
          textAnchor="middle"
          transform={`rotate(-90 14 ${VIEW_HEIGHT / 2})`}
        >
          X Ø ({unitLabel})
        </text>
      </svg>
    </div>
  );
}
