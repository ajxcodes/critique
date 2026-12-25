import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

const { runCritiqueEngineMock } = vi.hoisted(() => ({ runCritiqueEngineMock: vi.fn() }));

vi.mock('../../src/application/run-critique', () => ({
  runCritiqueEngine: runCritiqueEngineMock
}));

import { runCritiqueCli } from '../../src/presentation/critique-cli';
import { AiReviewReport } from '../../src/domain/value-objects/ai-review-report';

function makeReport(comments: Array<{ severity: string }>): AiReviewReport {
  return AiReviewReport.parse(
    JSON.stringify({
      summary: 'Threshold fixture',
      confidenceLevel: 'High',
      confidenceExplanation: 'Fixture',
      resolvedThreads: [],
      comments: comments.map((comment, index) => ({
        path: `src/file-${index}.ts`,
        line: index + 1,
        severity: comment.severity,
        body: `${comment.severity} finding`
      }))
    })
  );
}

describe('Critique CLI failure threshold', () => {
  beforeEach(() => {
    runCritiqueEngineMock.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('CLI --fail-on-severity critical fails only when critical findings exist', async () => {
    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'critical' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'critical', '--json'])
    ).toBe(1);

    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'error' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'critical', '--json'])
    ).toBe(0);
  });

  test('CLI --fail-on-severity error fails for critical or error findings', async () => {
    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'critical' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'error', '--json'])
    ).toBe(1);

    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'error' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'error', '--json'])
    ).toBe(1);

    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'warning' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'error', '--json'])
    ).toBe(0);
  });

  test('CLI --fail-on-severity warning fails for error or warning findings', async () => {
    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'warning' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'warning', '--json'])
    ).toBe(1);

    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'error' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'warning', '--json'])
    ).toBe(1);

    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'info' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'warning', '--json'])
    ).toBe(0);
  });

  test('CLI --fail-on-severity none never fails', async () => {
    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'critical' }]));
    expect(
      await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'none', '--json'])
    ).toBe(0);
  });

  test('CLI rejects invalid --fail-on-severity values with exit code 1', async () => {
    const errorSpy = vi.spyOn(console, 'error');

    expect(await runCritiqueCli(['node', 'critique', '--fail-on-severity', 'bogus', '--json'])).toBe(1);
    expect(runCritiqueEngineMock).not.toHaveBeenCalled();
    expect(errorSpy.mock.calls.flat().join(' ')).toContain('failOnSeverity');

    expect(await runCritiqueCli(['node', 'critique', '--fail-on-severity'])).toBe(1);
    expect(runCritiqueEngineMock).not.toHaveBeenCalled();
  });

  test('CLI --strict remains equivalent to --fail-on-severity error', async () => {
    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'error' }]));
    expect(await runCritiqueCli(['node', 'critique', '--strict', '--json'])).toBe(1);

    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'warning' }]));
    expect(await runCritiqueCli(['node', 'critique', '--strict', '--json'])).toBe(0);

    runCritiqueEngineMock.mockResolvedValue(makeReport([{ severity: 'error' }]));
    expect(await runCritiqueCli(['node', 'critique', '--json'])).toBe(0);
  });
});
