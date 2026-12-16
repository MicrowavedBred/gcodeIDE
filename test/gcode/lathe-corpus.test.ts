import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluateProgram } from '../../src/core/gcode/modal';
import { parseProgram } from '../../src/core/gcode/parser';
import { buildToolpath, type MoveCounts } from '../../src/core/interpreter/toolpath';
import {
  fanucLatheProfile,
  haasLatheProfile,
} from '../../src/core/profiles/builtin';
import type { ResolvedMachineProfile } from '../../src/core/profiles/types';
import { runRules } from '../../src/core/rules/engine';

const corpusDir = fileURLToPath(
  new URL('../../cnc programs/', import.meta.url),
);

interface LatheCorpusCase {
  file: string;
  profile: () => ResolvedMachineProfile;
  executed: number;
  counts: MoveCounts;
  /** Exact [line, ruleId] pairs in runRules order. */
  diagnostics: Array<[number, string]>;
}

/**
 * Golden traces for the private Haas ST-10L / Mori lathe corpus. Remaining
 * diagnostics are deliberate: HRHPIN18 calls a missing N999 label and uses
 * polar-reset codes (G113/G390) whose semantics are not implemented;
 * O06621 uses live-tooling M-codes (M133/M135) with no registry entries yet.
 * Update only with a confirmed semantic change.
 */
const cases: LatheCorpusCase[] = [
  {
    file: 'Haas ST10L/1601JAWS.nc',
    profile: haasLatheProfile,
    executed: 29,
    counts: { rapid: 2, linear: 5, arc: 2, cycle: 0 },
    diagnostics: [],
  },
  {
    file: 'Haas ST10L/HRHPIN18.nc',
    profile: haasLatheProfile,
    executed: 89,
    counts: { rapid: 15, linear: 11, arc: 0, cycle: 0 },
    diagnostics: [
      [15, 'missing-subprogram'],
      [82, 'unsupported-code'],
      [82, 'unsupported-code'],
      [82, 'unsupported-code'],
      [82, 'unsupported-code'],
    ],
  },
  {
    file: 'Haas ST10L/O06621.nc',
    profile: haasLatheProfile,
    executed: 185,
    counts: { rapid: 43, linear: 33, arc: 4, cycle: 4 },
    diagnostics: [
      [171, 'unknown-custom-mcode'],
      [181, 'unknown-custom-mcode'],
    ],
  },
  {
    file: 'Mori Seiki Lathe/DD1601/M150 PR DD1601 5-3-2022.txt',
    profile: fanucLatheProfile,
    executed: 53,
    counts: { rapid: 12, linear: 13, arc: 1, cycle: 0 },
    diagnostics: [],
  },
];

describe('lathe corpus evaluation', () => {
  for (const corpusCase of cases) {
    it(`${corpusCase.file} evaluates to its golden trace`, () => {
      const text = readFileSync(join(corpusDir, corpusCase.file), 'utf8');
      const profile = corpusCase.profile();
      const program = parseProgram(text, corpusCase.file);
      const evaluation = evaluateProgram(program, profile);
      const diagnostics = runRules({ profile, program, evaluation });

      expect(program.diagnostics).toEqual([]);
      expect(evaluation.approximate).toBe(false);
      expect({
        executed: evaluation.blockStates.length,
        counts: buildToolpath(evaluation).counts,
      }).toEqual({
        executed: corpusCase.executed,
        counts: corpusCase.counts,
      });
      expect(
        diagnostics.map((diagnostic) => [
          diagnostic.span.line,
          diagnostic.ruleId,
        ]),
      ).toEqual(corpusCase.diagnostics);
    });
  }
});
