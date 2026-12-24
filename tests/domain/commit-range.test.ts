import { describe, test, expect } from 'vitest';
import { validateCommitRange } from '../../src/domain/commit-range';

describe('validateCommitRange', () => {
  test('validates commit ranges and rejects malformed values', () => {
    expect(validateCommitRange('HEAD~1..HEAD')).toBe('HEAD~1..HEAD');
    expect(() => validateCommitRange('')).toThrow(/commitRange/);
    expect(() => validateCommitRange('HEAD..')).toThrow(/commitRange/);
    expect(() => validateCommitRange('HEAD;rm -rf /')).toThrow(/commitRange/);
  });

  test('accepts safe single git revisions', () => {
    expect(validateCommitRange('HEAD')).toBe('HEAD');
    expect(validateCommitRange('phase/1-v0-1-8')).toBe('phase/1-v0-1-8');
    expect(validateCommitRange('0123456789abcdef0123456789abcdef01234567')).toBe(
      '0123456789abcdef0123456789abcdef01234567'
    );
  });

  test('rejects malformed separator and unsafe single-revision forms', () => {
    expect(() => validateCommitRange('..')).toThrow(/commitRange/);
    expect(() => validateCommitRange('...')).toThrow(/commitRange/);
    expect(() => validateCommitRange('HEAD..HEAD..HEAD')).toThrow(/commitRange/);
    expect(() => validateCommitRange('-c')).toThrow(/commitRange/);
    expect(() => validateCommitRange('.hidden')).toThrow(/commitRange/);
    expect(() => validateCommitRange('HEAD~1..HEAD;rm -rf /')).toThrow(/commitRange/);
  });
});
