import { describe, expect, it } from 'vitest';
import {
  applyBlock,
  evaluateProgram,
  initialMachineState,
  type MachineState,
} from '../../src/core/gcode/modal';
import { parseLine, parseProgram } from '../../src/core/gcode/parser';
import { buildToolpath } from '../../src/core/interpreter/toolpath';
import {
  fanucLatheFlavor,
  fanucLatheProfile,
  fanucLatheUnspecifiedVariant,
  fanucProfile,
  haasLatheProfile,
} from '../../src/core/profiles/builtin';
import { resolveProfile } from '../../src/core/profiles/types';
import { runRules } from '../../src/core/rules/engine';

const latheProfile = fanucLatheProfile();
const millProfile = fanucProfile();

function apply(
  line: string,
  profile = latheProfile,
  state: MachineState = initialMachineState(profile),
): ReturnType<typeof applyBlock> {
  const { block } = parseLine(line, 'lathe.nc', 1, 0);
  return applyBlock(state, block, profile);
}

describe('lathe axis semantics', () => {
  it('stores diameter-programmed X as an internal radius in millimetres', () => {
    const result = apply('G21 G90 G0 X50');
    expect(result.state.position.x).toBe(25);
    expect(result.state.position.y).toBe(0);
  });

  it('converts inch diameter X through millimetres before halving', () => {
    const result = apply('G20 G90 G0 X2');
    expect(result.state.position.x).toBeCloseTo(25.4);
  });

  it('treats U as incremental diameter and W as incremental Z regardless of G90/G91', () => {
    const first = apply('G21 G90 G0 X50 Z-10');
    expect(first.state.position.x).toBe(25);
    expect(first.state.position.z).toBe(-10);

    const second = apply('G90 G1 U10 W-5 F100', latheProfile, first.state);
    expect(second.state.position.x).toBe(30);
    expect(second.state.position.z).toBe(-15);
    expect(second.events.some((event) => event.kind === 'move')).toBe(true);
  });

  it('halves incremental X words in G91 mode', () => {
    const first = apply('G21 G90 G0 X50');
    const second = apply('G91 G0 X10', latheProfile, first.state);
    expect(second.state.position.x).toBe(30);
  });

  it('emits a move for a U/W-only block', () => {
    const result = apply('G21 G90 G1 U20 W-2 F0.2');
    const moves = result.events.filter((event) => event.kind === 'move');
    expect(moves).toHaveLength(1);
    expect(result.state.position.x).toBe(10);
    expect(result.state.position.z).toBe(-2);
  });
});

describe('lathe axes on mill flavors', () => {
  it('warns and ignores U/W', () => {
    const result = apply('G21 G90 G0 U10 W-5', millProfile);
    expect(result.diagnostics.map((entry) => entry.ruleId)).toEqual([
      'unsupported-lathe-axis',
      'unsupported-lathe-axis',
    ]);
    expect(result.state.position.x).toBe(0);
    expect(result.state.position.z).toBe(0);
  });

  it('does not change existing mill axis handling', () => {
    const result = apply('G21 G90 G0 X10 Y20 Z5', millProfile);
    expect(result.state.position.x).toBe(10);
    expect(result.state.position.y).toBe(20);
    expect(result.state.position.z).toBe(5);
  });
});

describe('constant surface speed', () => {
  it('populates the RPM ceiling from the flavor spindle range', () => {
    expect(initialMachineState(latheProfile).spindle.maxRpm).toBe(4000);
  });

  it('computes clamped RPM from surface speed and current diameter', () => {
    const positioned = apply('G21 G90 G0 X50');
    const css = apply('G96 S100', latheProfile, positioned.state);
    expect(css.state.spindle.css).toBe(100);
    expect(css.state.spindle.rpm).toBeCloseTo(100000 / (Math.PI * 50));
    expect(css.state.modal.spindleMode).toBe('css');
  });

  it('clamps CSS RPM to maxRpm', () => {
    const positioned = apply('G21 G90 G0 X50');
    const css = apply('G96 S1000', latheProfile, positioned.state);
    expect(css.state.spindle.rpm).toBe(4000);
  });

  it('honours a G50 S clamp below the flavor ceiling', () => {
    const clamped = apply('G50 S2200');
    expect(clamped.state.spindle.maxRpm).toBe(2200);
    expect(clamped.state.spindle.rpm).toBeNull();

    // Without G50, S560 at Ø50 would compute ~3565 rpm (flavor max 4000).
    const positioned = apply('G21 G90 G0 X50', latheProfile, clamped.state);
    const css = apply('G96 S560', latheProfile, positioned.state);
    expect(css.state.spindle.rpm).toBe(2200);

    const restored = apply('G50', latheProfile, css.state);
    expect(restored.state.spindle.maxRpm).toBe(4000);
  });

  it('clamps to maxRpm at zero diameter instead of dividing by zero', () => {
    const css = apply('G21 G90 G96 S100');
    expect(css.state.spindle.rpm).toBe(4000);
  });

  it('restores direct RPM on G97', () => {
    const css = apply('G21 G90 G96 S100');
    const rpm = apply('G97 S500', latheProfile, css.state);
    expect(rpm.state.modal.spindleMode).toBe('rpm');
    expect(rpm.state.spindle.css).toBeNull();
    expect(rpm.state.spindle.rpm).toBe(500);
  });

  it('reports CSS without a finite RPM limit as a rules diagnostic', () => {
    const unlimitedProfile = resolveProfile(
      {
        ...fanucLatheFlavor,
        dialect: {
          ...fanucLatheFlavor.dialect,
          spindle: { rpmRange: [0, Infinity], cssSupported: true },
        },
      },
      fanucLatheUnspecifiedVariant,
      { defaultUnits: 'mm', defaultVariantByFlavor: {} },
    );
    const program = parseProgram('G21 G90 G96 S100 M3\nM30', 'lathe.nc');
    const evaluation = evaluateProgram(program, unlimitedProfile);
    const diagnostics = runRules({ profile: unlimitedProfile, program, evaluation });
    expect(diagnostics.map((entry) => entry.ruleId)).toEqual([
      'lathe-css-without-rpm-limit',
    ]);
  });
});

describe('lathe evaluation pipeline', () => {
  it('evaluates a synthetic lathe program without diagnostics', () => {
    const program = parseProgram(
      ['G21 G90 G18', 'T0101', 'G96 S100 M3', 'G0 X50 Z2', 'G1 Z-20 F0.2', 'G0 X60', 'G97 S500', 'M30'].join('\n'),
      'lathe.nc',
    );
    const evaluation = evaluateProgram(program, latheProfile);
    expect(program.diagnostics).toEqual([]);
    expect(evaluation.diagnostics).toEqual([]);
    const last = evaluation.blockStates[evaluation.blockStates.length - 1];
    expect(last?.after.position.x).toBe(30);
    expect(last?.after.position.z).toBe(-20);
  });
});

describe('lathe rule exemptions', () => {
  function ruleIds(text: string) {
    const program = parseProgram(text, 'lathe.nc');
    const evaluation = evaluateProgram(program, latheProfile);
    return runRules({ profile: latheProfile, program, evaluation }).map(
      (diagnostic) => diagnostic.ruleId,
    );
  }

  it('does not require G90/G91 on lathe programs', () => {
    expect(ruleIds('G21 G0 X50\nM30')).not.toContain(
      'missing-absolute-mode',
    );
  });

  it('allows cutter-comp activation on a rapid lathe profile start', () => {
    expect(
      ruleIds('G21 G90 G0 X100 Z0\nG0 G42 X50\nG1 Z-10 F0.1\nM30'),
    ).not.toContain('unsafe-cutter-comp-rapid');
  });
});

describe('lathe canned cycle recognition', () => {
  const g71Program = [
    'G21 G90 G18',
    'G0 X100 Z5',
    'G71 U2. R0.5',
    'G71 P10 Q20 U0.4 W0.1 F0.2',
    'N10 G0 X60 Z2',
    'G1 X40 Z-10 F0.2',
    'G1 X20 Z-20',
    'N20 G1 Z-30',
    'G70 P10 Q20',
    'G0 X80',
    'M30',
  ].join('\n');

  it('stores two-line G71 parameters without applying U/W as axes', () => {
    const program = parseProgram(g71Program, 'lathe.nc');
    const evaluation = evaluateProgram(program, latheProfile);
    const diagnostics = runRules({
      profile: latheProfile,
      program,
      evaluation,
    });
    expect(diagnostics).toEqual([]);

    const cycleBlock = evaluation.blockStates.find(
      (state) => state.block.line === 4,
    );
    expect(cycleBlock?.after.position).toEqual(cycleBlock?.before.position);
    expect(cycleBlock?.after.position.x).toBe(50);
    expect(cycleBlock?.after.position.z).toBe(5);
    expect(cycleBlock?.after.modal.latheCycle).toMatchObject({
      code: 'G71',
      u: 0.4,
      w: 0.1,
      r: 0.5,
      p: 10,
      q: 20,
    });
  });

  it('executes the G71/G70 profile blocks once as canonical moves', () => {
    const evaluation = evaluateProgram(
      parseProgram(g71Program, 'lathe.nc'),
      latheProfile,
    );
    const toolpath = buildToolpath(evaluation);
    expect(toolpath.counts).toEqual({
      rapid: 3,
      linear: 3,
      arc: 0,
      cycle: 0,
    });
    expect(evaluation.blockStates.at(-1)?.after.position.x).toBe(40);
    expect(evaluation.blockStates.at(-1)?.after.position.z).toBe(-30);
    const finish = evaluation.blockStates.find(
      (state) => state.block.line === 9,
    );
    expect(finish?.after.modal.latheCycle?.code).toBe('G70');
  });

  it('emits one lathe-cycle move for a G76 threading endpoint', () => {
    const text = [
      'G21 G90',
      'G0 X50 Z5',
      'G76 P010060 Q500 R1.0',
      'G76 X30. Z-20. R0.5 I0.1 K0.3 A60. F0.2',
      'M30',
    ].join('\n');
    const program = parseProgram(text, 'lathe.nc');
    const evaluation = evaluateProgram(program, latheProfile);
    expect(
      runRules({ profile: latheProfile, program, evaluation }),
    ).toEqual([]);

    const moves = evaluation.events.filter((event) => event.kind === 'move');
    const thread = moves.find(
      (event) => event.kind === 'move' && event.move.kind === 'lathe-cycle',
    );
    if (thread?.kind === 'move' && thread.move.kind === 'lathe-cycle') {
      expect(thread.move.code).toBe('G76');
      expect(thread.move.from.x).toBe(25);
      expect(thread.move.at.x).toBe(15);
      expect(thread.move.at.z).toBe(-20);
    } else {
      throw new Error('expected a lathe-cycle move');
    }
    expect(buildToolpath(evaluation).counts.cycle).toBe(1);
    expect(evaluation.blockStates.at(-1)?.after.position.x).toBe(15);
  });

  it('emits lathe-cycle moves for G74/G75 endpoints', () => {
    const positioned = apply('G21 G90 G0 X60 Z5');
    for (const code of ['G74', 'G75'] as const) {
      const result = apply(
        `${code} X40. Z-10. R0.5 F0.1`,
        latheProfile,
        positioned.state,
      );
      expect(result.diagnostics).toEqual([]);
      const move = result.events.find(
        (event) => event.kind === 'move' && event.move.kind === 'lathe-cycle',
      );
      if (move?.kind === 'move' && move.move.kind === 'lathe-cycle') {
        expect(move.move.code).toBe(code);
        expect(move.move.at.x).toBe(20);
        expect(move.move.at.z).toBe(-10);
      } else {
        throw new Error(`expected a lathe-cycle move for ${code}`);
      }
      expect(result.state.position.x).toBe(20);
    }
  });

  it('accepts the Haas one-line G71 form and stores D', () => {
    const profile = haasLatheProfile();
    const result = apply(
      'G20 G90 G0 X4. Z0.2',
      profile,
    );
    const cycle = apply(
      'G71 P10 Q20 D0.1 U0.02 W0.01 I0.05 K0.02 F0.01',
      profile,
      result.state,
    );
    expect(cycle.diagnostics).toEqual([]);
    expect(cycle.state.modal.latheCycle?.code).toBe('G71');
    expect(cycle.state.modal.latheCycle?.d).toBeCloseTo(2.54);
    expect(cycle.state.position).toEqual(result.state.position);
  });

  it('stores G99 feed-rev verbatim and G98 feed-per-minute in millimetres', () => {
    const perRev = apply('G21 G90 G99 G1 X50 Z0 F0.2');
    expect(perRev.diagnostics).toEqual([]);
    expect(perRev.state.modal.feedMode).toBe('G99');
    expect(perRev.state.feed).toBe(0.2);

    const perMin = apply('G20 G90 G98 G1 X2 Z0 F1');
    expect(perMin.diagnostics).toEqual([]);
    expect(perMin.state.modal.feedMode).toBe('G98');
    expect(perMin.state.feed).toBeCloseTo(25.4);
  });

  it('keeps mill G98 as the cycle return-plane code', () => {
    const result = apply('G98 G81 X0 Y0 Z-5 R2 F100', millProfile);
    expect(result.state.modal.cycleReturn).toBe('initial');
    expect(result.state.modal.feedMode).toBe('G94');
  });

  it('executes M97 local subprogram calls on Haas Lathe', () => {
    const profile = haasLatheProfile();
    const program = parseProgram(
      [
        'G90 G0 X100 Z10',
        'M97 P9999',
        'G0 X50',
        'M30',
        'N9999',
        'G0 Z20',
        'M99',
      ].join('\n'),
      'lathe.nc',
    );
    const evaluation = evaluateProgram(program, profile);
    expect(
      runRules({ profile, program, evaluation }),
    ).toEqual([]);
    expect(evaluation.blockStates.map((state) => state.block.line)).toEqual([
      1, 2, 5, 6, 7, 3, 4,
    ]);
    expect(evaluation.blockStates.at(-1)?.after.position.x).toBe(25);
    expect(evaluation.blockStates.at(-1)?.after.position.z).toBe(20);
  });

  it('errors on a missing M97 local subprogram label', () => {
    const program = parseProgram('G90\nM97 P999\nM30', 'lathe.nc');
    const evaluation = evaluateProgram(program, haasLatheProfile());
    expect(
      evaluation.diagnostics.map((diagnostic) => diagnostic.ruleId),
    ).toContain('missing-subprogram');
  });

  it('keeps M97 unsupported on Fanuc Lathe', () => {
    const program = parseProgram('G90\nM97 P9999\nM30', 'lathe.nc');
    const evaluation = evaluateProgram(program, latheProfile);
    expect(
      evaluation.diagnostics.map((diagnostic) => diagnostic.ruleId),
    ).toEqual(['unknown-custom-mcode']);
  });

  it('resolves the Haas Lathe flavor as a lathe profile', () => {
    const profile = haasLatheProfile();
    expect(profile.flavor.id).toBe('haas-lathe');
    expect(profile.flavor.machineType).toBe('lathe');
    expect(profile.flavor.display.machineView).toBe('lathe2d');
    expect(profile.orientation).toBe('horizontal');
    expect(profile.flavor.capabilities.supportsCannedCycles).toBe(true);
  });
});
