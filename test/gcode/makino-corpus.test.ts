import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluateProgram } from '../../src/core/gcode/modal';
import { parseProgram } from '../../src/core/gcode/parser';
import { makinoProfile } from '../../src/core/profiles/builtin';
import { runRules } from '../../src/core/rules/engine';

const corpusDir = fileURLToPath(
  new URL('../../cnc programs/Makino/A40/', import.meta.url),
);
const file = 'NavistarJ07.nc';

/**
 * Golden trace for the private Makino A40 corpus program. The remaining
 * diagnostics are deliberate: O1002 is not in the supplied file, the first
 * facemill runs before any G43, and `#520`/`#522` start unknown, so their
 * end-of-program increments warn `unknown-system-variable`. Update only
 * with a confirmed semantic change.
 */
describe('Makino A40 corpus evaluation', () => {
  it('evaluates NavistarJ07.nc to its golden trace', () => {
    const text = readFileSync(join(corpusDir, file), 'utf8');
    const profile = makinoProfile();
    const program = parseProgram(text, file);
    const evaluation = evaluateProgram(program, profile);
    const diagnostics = runRules({ profile, program, evaluation });

    expect(program.diagnostics).toEqual([]);
    expect({
      executed: evaluation.blockStates.length,
      moves: evaluation.events.filter((event) => event.kind === 'move').length,
    }).toEqual({ executed: 390, moves: 153 });

    expect(
      evaluation.events
        .filter((event) => event.kind === 'tool-change')
        .map((event) => (event as { tool: number }).tool),
    ).toEqual([31, 32, 33, 34, 35, 6, 7, 30]);

    expect(evaluation.approximate).toBe(true);
    expect(diagnostics.map((diagnostic) => diagnostic.ruleId)).toEqual([
      'missing-subprogram',
      'unknown-system-variable',
      'unknown-system-variable',
      'missing-tool-length-comp',
      'missing-tool-length-comp',
    ]);
    expect(diagnostics.map((diagnostic) => diagnostic.span.line)).toEqual([
      10, 109, 110, 118, 118,
    ]);

    const canned = evaluation.events.filter(
      (event) => event.kind === 'move' && event.move.kind === 'canned-cycle',
    );
    expect(
      canned.map((event) =>
        event.kind === 'move' && event.move.kind === 'canned-cycle'
          ? event.move.code
          : '',
      ),
    ).toEqual(['G84', 'G84']);
  });

  it('tracks B-axis positions through the program', () => {
    const text = readFileSync(join(corpusDir, file), 'utf8');
    const evaluation = evaluateProgram(
      parseProgram(text, file),
      makinoProfile(),
    );
    const atLine = (line: number) =>
      evaluation.blockStates.find((state) => state.block.line === line)?.after
        .position.b;

    expect(atLine(25)).toBe(180);
    expect(atLine(92)).toBe(271);
    expect(evaluation.blockStates.at(-1)?.after.position.b).toBe(0);
  });
});
