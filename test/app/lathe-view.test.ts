import { describe, expect, it } from 'vitest';
import type { Move } from '../../src/core/gcode/modal';
import {
  createLatheProjection,
  formatLatheValue,
  latheBounds,
  latheSegments,
  projectLathePoint,
} from '../../src/app/lathe-view';

const rapid: Move = {
  kind: 'rapid',
  from: { x: 25, y: 0, z: 2 },
  to: { x: 25, y: 0, z: -20 },
  feed: null,
  line: 1,
};

const linear: Move = {
  kind: 'linear',
  from: { x: 25, y: 0, z: -20 },
  to: { x: 10, y: 0, z: -20 },
  feed: 100,
  line: 2,
};

const cycle: Move = {
  kind: 'canned-cycle',
  code: 'G81',
  from: { x: 25, y: 0, z: 10 },
  at: { x: 25, y: 0, z: -5 },
  z: -5,
  r: 2,
  feed: 100,
  line: 3,
};

describe('latheSegments', () => {
  it('projects canonical moves into the Z–radius plane', () => {
    expect(latheSegments([rapid, linear])).toEqual([
      {
        kind: 'rapid',
        points: [
          { z: 2, radiusMm: 25 },
          { z: -20, radiusMm: 25 },
        ],
      },
      {
        kind: 'linear',
        points: [
          { z: -20, radiusMm: 25 },
          { z: -20, radiusMm: 10 },
        ],
      },
    ]);
  });

  it('passes lathe-cycle moves through as single segments', () => {
    const thread: Move = {
      kind: 'lathe-cycle',
      code: 'G76',
      from: { x: 25, y: 0, z: 5 },
      at: { x: 15, y: 0, z: -20 },
      feed: 0.2,
      line: 4,
    };
    expect(latheSegments([thread])).toEqual([
      {
        kind: 'lathe-cycle',
        points: [
          { z: 5, radiusMm: 25 },
          { z: -20, radiusMm: 15 },
        ],
      },
    ]);
  });

  it('samples canned cycles through their retract/depth points', () => {
    const [segment] = latheSegments([cycle]);
    expect(segment?.kind).toBe('canned-cycle');
    expect(segment?.points).toEqual([
      { z: 2, radiusMm: 25 },
      { z: -5, radiusMm: 25 },
      { z: 2, radiusMm: 25 },
      { z: 10, radiusMm: 25 },
    ]);
  });
});

describe('latheBounds', () => {
  it('includes radius zero so the centreline is in domain', () => {
    expect(latheBounds(latheSegments([rapid, linear]))).toEqual({
      minZ: -20,
      maxZ: 2,
      minRadiusMm: 0,
      maxRadiusMm: 25,
    });
  });

  it('returns null when there are no points', () => {
    expect(latheBounds([])).toBeNull();
    expect(latheBounds([{ kind: 'rapid', points: [] }])).toBeNull();
  });
});

describe('projection', () => {
  const bounds = { minZ: -20, maxZ: 2, minRadiusMm: 0, maxRadiusMm: 25 };
  const projection = createLatheProjection(bounds, 640, 360);

  it('maps increasing Z to the right and increasing radius upward', () => {
    const left = projectLathePoint({ z: -20, radiusMm: 0 }, projection);
    const right = projectLathePoint({ z: 2, radiusMm: 0 }, projection);
    const top = projectLathePoint({ z: 0, radiusMm: 25 }, projection);
    expect(right.x).toBeGreaterThan(left.x);
    expect(top.y).toBeLessThan(left.y);
  });

  it('centres the domain midpoint in the plot area', () => {
    const centre = projectLathePoint(
      { z: -9, radiusMm: 12.5 },
      projection,
    );
    expect(centre.x).toBeCloseTo(56 + (640 - 56 - 16) / 2);
    expect(centre.y).toBeCloseTo(16 + (360 - 16 - 36) / 2);
  });

  it('uses one uniform scale for both axes', () => {
    expect(projection.scale).toBe(
      Math.min(
        (640 - 56 - 16) / 22,
        (360 - 16 - 36) / 25,
      ),
    );
  });
});

describe('formatLatheValue', () => {
  it('formats millimetre values and doubles radius for diameter', () => {
    expect(formatLatheValue(25, 'mm')).toBe('25');
    expect(formatLatheValue(25, 'mm', true)).toBe('50');
    expect(formatLatheValue(-20, 'mm')).toBe('-20');
  });

  it('converts to inches at the UI boundary', () => {
    expect(formatLatheValue(25.4, 'inch')).toBe('1');
    expect(formatLatheValue(12.7, 'inch', true)).toBe('1');
    expect(formatLatheValue(0, 'inch', true)).toBe('0');
  });
});
