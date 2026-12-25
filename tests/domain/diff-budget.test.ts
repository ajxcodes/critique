import { describe, test, expect } from 'vitest';
import {
  applyDiffBudget,
  resolveDiffBudget,
  parseOptionalCharBudget,
  parsePositiveCharBudget,
  AI_REVIEWER_MAX_DIFF_CHARS,
  AI_REVIEWER_MAX_FILE_DIFF_CHARS,
  DIFF_COVERAGE_STATUS_FULL,
  DIFF_COVERAGE_STATUS_PARTIAL,
  DIFF_OMIT_REASON_FILE_BUDGET,
  DIFF_OMIT_REASON_TOTAL_BUDGET,
  ENV_VAR_MAX_DIFF_CHARS,
  ENV_VAR_MAX_FILE_DIFF_CHARS,
  ValidationError
} from '../../src/domain';

function fileDiff(path: string, body: string): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1 +1 @@',
    body
  ].join('\n');
}

describe('Diff budgeting domain module', () => {
  test('selects whole files deterministically and omits oversized files by reason', () => {
    const a = fileDiff('a.ts', '+const a = 1;');
    const big = fileDiff('big.ts', `+${'x'.repeat(500)}`);
    const c = fileDiff('c.ts', '+const c = 3;');
    const raw = [a, big, c].join('\n');
    const budget = { maxDiffChars: 2000, maxFileDiffChars: 200 };

    const result = applyDiffBudget(raw, budget);

    expect(result.coverage.isPartial()).toBe(true);
    expect(result.coverage.status()).toBe(DIFF_COVERAGE_STATUS_PARTIAL);
    expect(result.coverage.includedFiles).toEqual(['a.ts', 'c.ts']);
    expect(result.coverage.omittedFiles).toEqual([
      { path: 'big.ts', reason: DIFF_OMIT_REASON_FILE_BUDGET, charCount: big.length }
    ]);
    expect(result.coverage.includedFiles.length + result.coverage.omittedFiles.length).toBe(
      result.coverage.totalFiles
    );
    expect(result.diff).toContain(a);
    expect(result.diff).toContain(c);
    expect(result.diff).not.toContain('diff --git a/big.ts b/big.ts');
    expect(result.diff).not.toContain('xxxxxxxxxx');
    expect(result.diff.length).toBeLessThanOrEqual(budget.maxDiffChars);

    const again = applyDiffBudget(raw, budget);
    expect(again.diff).toBe(result.diff);
    expect(again.coverage.toJSON()).toEqual(result.coverage.toJSON());
  });

  test('omits files that exceed remaining total budget while continuing to fit later whole files', () => {
    const first = fileDiff('first.ts', '+const first = 1;');
    const second = fileDiff('second.ts', `+const second = '${'y'.repeat(300)}';`);
    const third = fileDiff('third.ts', '+const third = 3;');
    const raw = [first, second, third].join('\n');
    const maxDiffChars = first.length + 2 + third.length;
    const budget = { maxDiffChars, maxFileDiffChars: 10000 };

    const result = applyDiffBudget(raw, budget);

    expect(result.coverage.isPartial()).toBe(true);
    expect(result.coverage.includedFiles).toEqual(['first.ts', 'third.ts']);
    expect(result.coverage.omittedFiles).toEqual([
      {
        path: 'second.ts',
        reason: DIFF_OMIT_REASON_TOTAL_BUDGET,
        charCount: second.length
      }
    ]);
    expect(result.diff.length).toBeLessThanOrEqual(maxDiffChars);
    expect(result.diff).toBe(`${first}\n\n${third}`);
    expect(result.diff).not.toContain('yyyyyyyyyy');
  });

  test('resolves budgets from named constants, options, and environment overrides', () => {
    expect(resolveDiffBudget()).toEqual({
      maxDiffChars: AI_REVIEWER_MAX_DIFF_CHARS,
      maxFileDiffChars: AI_REVIEWER_MAX_FILE_DIFF_CHARS
    });

    expect(
      resolveDiffBudget(
        {},
        {
          [ENV_VAR_MAX_DIFF_CHARS]: '9999',
          [ENV_VAR_MAX_FILE_DIFF_CHARS]: '1234'
        }
      )
    ).toEqual({ maxDiffChars: 9999, maxFileDiffChars: 1234 });

    expect(
      resolveDiffBudget(
        { maxDiffChars: 555, maxFileDiffChars: 222 },
        {
          [ENV_VAR_MAX_DIFF_CHARS]: '9999',
          [ENV_VAR_MAX_FILE_DIFF_CHARS]: '1234'
        }
      )
    ).toEqual({ maxDiffChars: 555, maxFileDiffChars: 222 });

    for (const bad of [0, -1, 1.5, '0', '-5', 'abc', '']) {
      expect(() =>
        parsePositiveCharBudget(bad as string | number, 'maxDiffChars', 'Invalid max diff chars.')
      ).toThrow(ValidationError);
    }

    for (const bad of ['0', '-1', 'abc', '1.5']) {
      expect(() => resolveDiffBudget({ maxDiffChars: bad as any }, {})).toThrow(/maxDiffChars/);
      expect(() => resolveDiffBudget({ maxFileDiffChars: bad as any }, {})).toThrow(
        /maxFileDiffChars/
      );
    }
    expect(() =>
      resolveDiffBudget({ maxDiffChars: 0 }, {})
    ).toThrow(ValidationError);
    expect(() => resolveDiffBudget({}, { [ENV_VAR_MAX_DIFF_CHARS]: 'nope' })).toThrow(
      /maxDiffChars/
    );
    expect(() => resolveDiffBudget({}, { [ENV_VAR_MAX_FILE_DIFF_CHARS]: '0' })).toThrow(
      /maxFileDiffChars/
    );

    expect(parseOptionalCharBudget(undefined, 'maxDiffChars', 'invalid')).toBeUndefined();
    expect(parseOptionalCharBudget('   ', 'maxDiffChars', 'invalid')).toBeUndefined();
    expect(parseOptionalCharBudget(' 42 ', 'maxDiffChars', 'invalid')).toBe(42);
  });

  test('reports explicit full coverage when every file fits the budget', () => {
    const a = fileDiff('a.ts', '+const a = 1;');
    const b = fileDiff('b.ts', '+const b = 2;');
    const c = fileDiff('c.ts', '+const c = 3;');
    const raw = [a, b, c].join('\n');

    const result = applyDiffBudget(raw, { maxDiffChars: 5000, maxFileDiffChars: 1000 });

    expect(result.coverage.isPartial()).toBe(false);
    expect(result.coverage.status()).toBe(DIFF_COVERAGE_STATUS_FULL);
    expect(result.coverage.omittedFiles).toEqual([]);
    expect(result.coverage.includedFiles).toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(result.coverage.formatSummary()).toBe('Full (3/3 files reviewed)');
    expect(result.coverage.formatOmittedList()).toBe('');
    expect(result.coverage.formatDiagnostic()).toContain('Full diff coverage');
    expect(result.diff).toContain(a);
    expect(result.diff).toContain(b);
    expect(result.diff).toContain(c);
  });
});
