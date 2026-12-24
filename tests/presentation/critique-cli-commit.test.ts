import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

const { runCritiqueEngineMock } = vi.hoisted(() => ({ runCritiqueEngineMock: vi.fn() }));

vi.mock('../../src/application/run-critique', () => ({
  runCritiqueEngine: runCritiqueEngineMock
}));

import { runCritiqueCli } from '../../src/presentation/critique-cli';

describe('Critique CLI commit range forwarding', () => {
  beforeEach(() => {
    runCritiqueEngineMock.mockReset();
    runCritiqueEngineMock.mockResolvedValue({
      toJSON: () => ({ summary: 'ok' }),
      formatMarkdownReport: () => 'ok',
      hasBlockingIssues: () => false
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('forwards commitRange to runCritiqueEngine for --commit and -c', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const exitLong = await runCritiqueCli(['node', 'critique', '--commit', 'HEAD~1..HEAD', '--json']);
    expect(exitLong).toBe(0);
    expect(runCritiqueEngineMock).toHaveBeenCalledWith(
      expect.objectContaining({ commitRange: 'HEAD~1..HEAD' })
    );

    runCritiqueEngineMock.mockClear();

    const exitShort = await runCritiqueCli(['node', 'critique', '-c', 'HEAD~1..HEAD', '--json']);
    expect(exitShort).toBe(0);
    expect(runCritiqueEngineMock).toHaveBeenCalledWith(
      expect.objectContaining({ commitRange: 'HEAD~1..HEAD' })
    );

    logSpy.mockRestore();
  });

  test('returns non-zero and logs a clear error for missing or empty commit range', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const exitMissing = await runCritiqueCli(['node', 'critique', '--commit']);
    expect(exitMissing).toBe(1);
    expect(errorSpy).toHaveBeenCalledWith('critique error:', expect.stringContaining('commitRange'));

    errorSpy.mockClear();

    const exitEmpty = await runCritiqueCli(['node', 'critique', '-c', '']);
    expect(exitEmpty).toBe(1);
    expect(errorSpy).toHaveBeenCalledWith('critique error:', expect.stringContaining('commitRange'));
    expect(runCritiqueEngineMock).not.toHaveBeenCalled();

    errorSpy.mockRestore();
  });
});
