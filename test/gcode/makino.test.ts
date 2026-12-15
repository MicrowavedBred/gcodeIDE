import { describe, expect, it } from 'vitest';
import {
  applyBlock,
  initialMachineState,
  type MachineState,
} from '../../src/core/gcode/modal';
import { parseLine } from '../../src/core/gcode/parser';
import {
  fanucLatheProfile,
  fanucProfile,
  makinoMillFlavor,
  makinoProfile,
} from '../../src/core/profiles/builtin';
import type { ResolvedMachineProfile } from '../../src/core/profiles/types';

function apply(
  line: string,
  profile: ResolvedMachineProfile,
  state: MachineState = initialMachineState(profile),
): ReturnType<typeof applyBlock> {
  const { block } = parseLine(line, 'makino.nc', 1, 0);
  return applyBlock(state, block, profile);
}

describe('B axis handling', () => {
  const profile = fanucProfile();

  it('tracks absolute B positions on mill flavors', () => {
    const result = apply('G21 G90 G0 X0 Y0 B180.', profile);
    expect(result.state.position.b).toBe(180);
  });

  it('treats B as incremental in G91 mode', () => {
    const first = apply('G21 G90 G0 B180.', profile);
    const second = apply('G91 G0 B90.', profile, first.state);
    expect(second.state.position.b).toBe(270);
  });

  it('emits a rapid move for a B-only block', () => {
    const first = apply('G21 G90 G0 X10 Y20 Z30 B180.', profile);
    const second = apply('G0 B271.', profile, first.state);
    const moves = second.events.filter((event) => event.kind === 'move');
    expect(moves).toHaveLength(1);
    expect(second.state.position.b).toBe(271);
    expect(second.state.position.x).toBe(10);
  });

  it('honours B in machine-coordinate G53 moves', () => {
    const result = apply('G21 G90 G53 G0 B45.', profile);
    expect(result.state.position.b).toBe(45);
    expect(result.state.machinePosition.b).toBe(45);
  });

  it('returns B to zero on G28 B0 homing', () => {
    const first = apply('G21 G90 G0 B180.', profile);
    const second = apply('G28 B0', profile, first.state);
    expect(second.state.position.b).toBe(0);
    expect(second.events).toContainEqual(
      expect.objectContaining({ kind: 'home', axes: ['B'] }),
    );
  });

  it('applies the B component of a G10 L2 offset to machine coordinates', () => {
    const offset = apply('G21 G90 G10 L2 P1 X10 Y20 Z30 B90.', profile);
    expect(offset.state.offsets['G54']?.b).toBe(90);
    expect(
      offset.events.some(
        (event) => event.kind === 'offset-set' && event.b === 90,
      ),
    ).toBe(true);

    const moved = apply('G0 X0 Y0 Z0', profile, offset.state);
    expect(moved.state.position.b).toBeUndefined();
    expect(moved.state.machinePosition.b).toBe(90);
    expect(moved.state.machinePosition.x).toBe(10);

    const rotated = apply('G0 B10.', profile, moved.state);
    expect(rotated.state.position.b).toBe(10);
    expect(rotated.state.machinePosition.b).toBe(100);
  });

  it('keeps B absent on lathe flavors', () => {
    const result = apply('G21 G90 G0 X50 B180.', fanucLatheProfile());
    expect(result.state.position.x).toBe(25);
    expect(result.state.position.b).toBeUndefined();
  });

  it('keeps B-free programs free of a b field', () => {
    const result = apply('G21 G90 G0 X10 Y20 Z5 A30.', profile);
    expect(result.state.position).toEqual({ x: 10, y: 20, z: 5, a: 30 });
    expect('b' in result.state.position).toBe(false);
  });
});

describe('Makino flavor', () => {
  const profile = makinoProfile();

  it('resolves as a horizontal mill with a B rotary axis', () => {
    expect(profile.flavor.id).toBe('makino-mill');
    expect(profile.flavor.machineType).toBe('mill');
    expect(profile.orientation).toBe('horizontal');
    expect(profile.variant.geometry.rotaryAxes?.b?.axis).toBe('y');
    expect(profile.capabilities.maxAxes).toBe(4);
    expect(profile.capabilities.supportsRigidTapping).toBe(true);
  });

  it('registers the Makino M-codes with descriptions', () => {
    expect(
      Object.values(makinoMillFlavor.customMCodes).map((code) => [
        code.code,
        code.description,
      ]),
    ).toEqual([
      ['M10', 'Clamp rotary (B/4th) axis'],
      ['M11', 'Unclamp rotary (B/4th) axis'],
      ['M26', 'Through-spindle coolant on'],
      ['M135', 'Rigid tapping mode on'],
    ]);
  });

  it('emits custom-mcode events for Makino codes without warnings', () => {
    const result = apply('M11', profile);
    expect(result.diagnostics).toEqual([]);
    expect(result.events).toContainEqual(
      expect.objectContaining({
        kind: 'custom-mcode',
        code: 'M11',
        description: 'Unclamp rotary (B/4th) axis',
      }),
    );
  });

  it('treats M19 spindle orientation as standard', () => {
    const result = apply('M19', profile);
    expect(result.diagnostics).toEqual([]);
    expect(result.events).toEqual([]);
  });

  it('runs a rigid-tapping block as a G84 canned cycle', () => {
    const result = apply('G21 G90 G98 G84 X0 Y0 Z-30.3 R2 F200', profile);
    expect(result.diagnostics).toEqual([]);
    const move = result.events.find(
      (event) => event.kind === 'move' && event.move.kind === 'canned-cycle',
    );
    if (move?.kind === 'move' && move.move.kind === 'canned-cycle') {
      expect(move.move.code).toBe('G84');
      expect(move.move.z).toBeCloseTo(-30.3);
    } else {
      throw new Error('expected a canned-cycle move');
    }
  });
});
