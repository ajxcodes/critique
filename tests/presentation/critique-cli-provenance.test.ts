import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

const { runCritiqueEngineMock } = vi.hoisted(() => ({ runCritiqueEngineMock: vi.fn() }));

vi.mock('../../src/application/run-critique', () => ({
  runCritiqueEngine: runCritiqueEngineMock
}));

import { runCritiqueCli } from '../../src/presentation/critique-cli';

describe('Critique CLI JSON provenance output', () => {
  beforeEach(() => {
    runCritiqueEngineMock.mockReset();
    runCritiqueEngineMock.mockResolvedValue({
      toJSON: () => ({
        summary: 'Reviewed base changes',
        confidenceLevel: 'High',
        confidenceExplanation: 'Clear isolated diff',
        resolvedThreads: ['thread-1'],
        comments: [],
        bypassed: false,
        diagnosticMessage: 'none',
        modelUsed: 'gemini-2.5-pro',
        provenance: {
          mode: 'base',
          baseRef: 'origin/main',
          headRef: 'HEAD',
          baseSha: 'a'.repeat(40),
          headSha: 'b'.repeat(40),
          includeUntracked: false,
          commitRange: null,
          prNumber: null
        }
      }),
      formatMarkdownReport: () => 'review report',
      hasBlockingIssues: () => false
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('--json output includes diff provenance alongside existing report fields', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const exitCode = await runCritiqueCli(['node', 'critique', '--base', 'origin/main', '--json']);
    expect(exitCode).toBe(0);
    expect(runCritiqueEngineMock).toHaveBeenCalledWith(
      expect.objectContaining({ baseRef: 'origin/main' })
    );

    const logged = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
    const json = JSON.parse(logged);

    expect(json.summary).toBe('Reviewed base changes');
    expect(json.confidenceLevel).toBe('High');
    expect(json.confidenceExplanation).toBe('Clear isolated diff');
    expect(json.resolvedThreads).toEqual(['thread-1']);
    expect(json.comments).toEqual([]);
    expect(json.bypassed).toBe(false);
    expect(json.diagnosticMessage).toBe('none');
    expect(json.modelUsed).toBe('gemini-2.5-pro');

    expect(json.provenance.mode).toBe('base');
    expect(json.provenance.baseRef).toBe('origin/main');
    expect(json.provenance.headRef).toBe('HEAD');
    expect(json.provenance.baseSha).toBe('a'.repeat(40));
    expect(json.provenance.headSha).toBe('b'.repeat(40));
    expect(json.provenance.includeUntracked).toBe(false);

    logSpy.mockRestore();
  });
});
