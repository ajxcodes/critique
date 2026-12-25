import { describe, test, expect } from 'vitest';
import {
  computeFindingFingerprint,
  extractFingerprintFromBody,
  formatFingerprintMarker
} from '../../src/domain/finding-fingerprint';
import {
  isBotAuthor,
  isCritiqueAuthoredComment,
  parseBotAuthorsInput
} from '../../src/domain/thread-authorship';

describe('PR comment hygiene', () => {
  test('computes stable fingerprints and round-trips comment markers', () => {
    const base = {
      path: 'src/a.ts',
      line: 3,
      severity: 'error',
      body: 'Fix this'
    };
    const fp = computeFindingFingerprint(base);

    expect(fp).toMatch(/^[0-9a-f]{64}$/);
    expect(
      computeFindingFingerprint({
        path: 'src/a.ts',
        line: 3,
        severity: 'error',
        body: '  Fix   this\n'
      })
    ).toBe(fp);
    expect(computeFindingFingerprint({ ...base, path: 'src/b.ts' })).not.toBe(fp);
    expect(computeFindingFingerprint({ ...base, line: 4 })).not.toBe(fp);
    expect(computeFindingFingerprint({ ...base, severity: 'warning' })).not.toBe(fp);
    expect(computeFindingFingerprint({ ...base, body: 'Different body' })).not.toBe(fp);
    expect(extractFingerprintFromBody(formatFingerprintMarker(fp))).toBe(fp);
    expect(extractFingerprintFromBody('no marker')).toBeNull();
  });

  test('classifies bot authors and Critique-authored comments while rejecting human threads', () => {
    expect(isBotAuthor('github-actions[bot]')).toBe(true);
    expect(isBotAuthor('some-reviewer[bot]')).toBe(true);
    expect(isBotAuthor('alice')).toBe(false);
    expect(isBotAuthor('custom-reviewer')).toBe(false);
    expect(isBotAuthor('custom-reviewer', ['custom-reviewer'])).toBe(true);

    expect(
      isCritiqueAuthoredComment({
        body: 'Critique AI Suggestion',
        authorLogin: 'github-actions[bot]'
      })
    ).toBe(true);
    expect(
      isCritiqueAuthoredComment({
        body: 'Critique AI Suggestion',
        authorLogin: 'alice'
      })
    ).toBe(false);
    expect(
      isCritiqueAuthoredComment({
        body: 'Bump dependency',
        authorLogin: 'dependabot[bot]'
      })
    ).toBe(false);

    expect(parseBotAuthorsInput(' Custom-Reviewer, , other ')).toEqual([
      'Custom-Reviewer',
      'other'
    ]);
  });
});
